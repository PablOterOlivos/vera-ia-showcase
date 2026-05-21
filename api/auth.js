// api/auth.js — Endpoint unificado de autenticación biométrica (WebAuthn).
//
// Soporta Face ID (iPhone), Touch ID (Mac), Windows Hello, huella Android,
// llaves de seguridad físicas (YubiKey). En el servidor solo guardamos la
// public key del authenticator — la biometría real (cara/huella) nunca sale
// del dispositivo del usuario. Cumple GDPR / Ley 21.719 chilena.
//
// Operaciones (POST con body { op }):
//
// 1) op='register-options'
//    Headers: Authorization: Bearer <jwt-supabase>
//    Genera el challenge para REGISTRAR un nuevo authenticator. El usuario
//    ya está logeado normalmente (con email+password) y quiere agregar
//    biometría a su cuenta.
//    Returns: { options }  // PublicKeyCredentialCreationOptionsJSON
//
// 2) op='register-verify'
//    Headers: Authorization: Bearer <jwt-supabase>
//    Body: { credential, deviceName }
//    Verifica la respuesta del browser y guarda el credential.
//    Returns: { ok, credential_id, device_name }
//
// 3) op='auth-options'
//    Body: { email }
//    Genera el challenge para LOGIN biométrico. NO requiere sesión previa.
//    Devuelve solo lista de credentials registradas para ese email.
//    Returns: { options, has_credentials }
//
// 4) op='auth-verify'
//    Body: { email, credential }
//    Verifica la firma y devuelve un magic link consumible para crear
//    sesión Supabase.
//    Returns: { ok, action_link }  // frontend hace fetch al action_link
//                                  // y supabase.auth.setSession()
//
// La RP_ID (relying party ID) es el dominio sin protocolo. En desarrollo
// es 'localhost'; en prod 'ia-vera.com'. Se infiere de Origin/Host headers.

const { createClient } = require('@supabase/supabase-js');
const {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} = require('@simplewebauthn/server');

const SUPABASE_URL     = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// El RP_NAME aparece en el prompt del SO ("¿Quieres guardar tu Passkey en
// 'Vera.ia'?") — es solo display name, no afecta la verificación.
const RP_NAME = 'Vera.ia';

// Origins permitidos. En prod permitimos solo ia-vera.com sin www; el
// redirect 301 de www → root vive en vercel.json.
function rpIdFromRequest(req) {
  // Vercel pasa el host real en x-forwarded-host
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0];
  if (!host || host === 'localhost' || host.startsWith('127.')) return 'localhost';
  // Eliminar www. si vino
  return host.replace(/^www\./, '');
}
function expectedOriginFromRequest(req) {
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0];
  if (!host || host === 'localhost' || host.startsWith('127.')) {
    const port = req.headers.host?.split(':')[1];
    return port ? `http://localhost:${port}` : 'http://localhost:3000';
  }
  return `${proto}://${host.replace(/^www\./, '')}`;
}

module.exports = async function handler(req, res) {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: 'Supabase no configurado en el servidor' });
  }

  const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // ─────────────────────────────────────────────────────────────────────
  // GET: magic-redirect (shortener de magic links)
  // ─────────────────────────────────────────────────────────────────────
  // El email de invitación lleva /auth/magic?t=<short-token> (Vercel
  // rewrite manda eso a este endpoint). Buscamos el token, marcamos
  // used_at y hacemos 302 al target_url real (magic link de Supabase).
  // Eso evita exponer la URL larga a *.supabase.co que filtra anti-spam
  // de iCloud como phishing.
  if (req.method === 'GET' && req.query?.op === 'magic-redirect') {
    const shortToken = String(req.query.t || '').trim();
    if (!shortToken || shortToken.length < 6 || shortToken.length > 64) {
      return res.status(400).send('Link inválido.');
    }
    try {
      const { data: row } = await adminClient
        .from('magic_link_proxy')
        .select('target_url, expires_at, used_at')
        .eq('short_token', shortToken)
        .maybeSingle();
      if (!row) {
        return res.status(404).send('Link no encontrado o ya consumido.');
      }
      if (row.expires_at && new Date(row.expires_at) < new Date()) {
        return res.status(410).send('Este link expiró. Solicita uno nuevo.');
      }
      // Marker de uso. NO bloqueamos el redirect si la actualización falla,
      // porque queremos que el link funcione aunque el log falle. Por la
      // misma razón no exigimos que used_at sea null (single-use): el magic
      // link de Supabase ya es de un solo uso real — nuestro shortener es
      // best-effort para tracking.
      adminClient
        .from('magic_link_proxy')
        .update({ used_at: new Date().toISOString() })
        .eq('short_token', shortToken)
        .then(() => {}, () => {});

      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.setHeader('Location', row.target_url);
      return res.status(302).end();
    } catch (e) {
      console.error('[magic-redirect] error:', e?.message || e);
      return res.status(500).send('Error al procesar el link.');
    }
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body = typeof req.body === 'string'
    ? (() => { try { return JSON.parse(req.body); } catch (_) { return {}; } })()
    : (req.body || {});
  const op = body.op;
  const rpID = rpIdFromRequest(req);
  const expectedOrigin = expectedOriginFromRequest(req);

  // ── 1. Resolver auth user (si vino con bearer) ───────────────────────
  // Reusable: solo necesario para op='register-*'.
  async function getAuthUser() {
    const auth = req.headers['authorization'] || '';
    if (!auth.startsWith('Bearer ')) return null;
    const token = auth.slice(7);
    const { data: { user } } = await adminClient.auth.getUser(token);
    return user || null;
  }

  // ─────────────────────────────────────────────────────────────────────
  // OP: register-options
  // ─────────────────────────────────────────────────────────────────────
  if (op === 'register-options') {
    const user = await getAuthUser();
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    // Excluir credentials ya registrados (no permitir duplicados por device).
    const { data: existing = [] } = await adminClient
      .from('webauthn_credentials')
      .select('credential_id, transports')
      .eq('user_id', user.id);

    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID,
      userID: new TextEncoder().encode(user.id),
      userName: user.email || user.id,
      userDisplayName: user.email || 'Usuario Vera',
      attestationType: 'none', // privacy-first, no nos importa attestation
      excludeCredentials: (existing || []).map(c => ({
        id: c.credential_id,
        type: 'public-key',
        transports: c.transports || undefined,
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'preferred',
      },
      // soportar tanto plataforma (Face ID, Touch ID) como roaming (YubiKey)
      // sin restringir.
    });

    // Guardar challenge ligado al user_id, expira en 5 min (default de la
    // tabla). Si ya hay uno previo lo borramos para no acumular.
    await adminClient.from('webauthn_challenges').delete().eq('key', `register:${user.id}`);
    await adminClient.from('webauthn_challenges').insert({
      key: `register:${user.id}`,
      challenge: options.challenge,
    });

    return res.status(200).json({ options });
  }

  // ─────────────────────────────────────────────────────────────────────
  // OP: register-verify
  // ─────────────────────────────────────────────────────────────────────
  if (op === 'register-verify') {
    const user = await getAuthUser();
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    const { credential, deviceName } = body;
    if (!credential) return res.status(400).json({ error: 'credential obligatorio' });

    // Recuperar challenge guardado.
    const { data: chRow } = await adminClient
      .from('webauthn_challenges')
      .select('challenge, expires_at')
      .eq('key', `register:${user.id}`)
      .maybeSingle();
    if (!chRow) return res.status(400).json({ error: 'Sin challenge activo. Reintenta.' });
    if (new Date(chRow.expires_at) < new Date()) {
      return res.status(400).json({ error: 'Challenge expirado. Reintenta.' });
    }

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: credential,
        expectedChallenge: chRow.challenge,
        expectedOrigin,
        expectedRPID: rpID,
        requireUserVerification: false,
      });
    } catch (e) {
      // Loguear con contexto para diagnosticar mismatches de origin/rpID
      // (causa más común de fallo silencioso en producción).
      console.error('[webauthn:register-verify] verifyRegistrationResponse error:', e?.message, {
        expectedOrigin,
        expectedRPID: rpID,
        challengeLen: chRow.challenge?.length,
      });
      return res.status(400).json({
        error: 'Verificación falló',
        detail: e?.message || String(e),
        debug: { expectedOrigin, expectedRPID: rpID },
      });
    }

    if (!verification.verified || !verification.registrationInfo) {
      console.error('[webauthn:register-verify] verified=false', { expectedOrigin, expectedRPID: rpID });
      return res.status(400).json({
        error: 'No se pudo verificar el registro',
        detail: 'verified=false',
        debug: { expectedOrigin, expectedRPID: rpID },
      });
    }

    // simplewebauthn server v10.0.1 (versión instalada) — el shape de
    // registrationInfo es flat: credentialID + credentialPublicKey + counter.
    // En v11+ se anida en `credential = { id, publicKey, counter }`. Antes
    // estaba leyendo el shape v11 → undefined → "registrationInfo.credential
    // incompleto".
    const regInfo = verification.registrationInfo;
    const credentialDeviceType = regInfo.credentialDeviceType;
    const credentialId = regInfo.credentialID;
    const credentialPublicKey = regInfo.credentialPublicKey;
    if (!credentialId || !credentialPublicKey) {
      console.error('[webauthn:register-verify] registrationInfo sin credentialID o publicKey', {
        keys: Object.keys(regInfo || {}),
      });
      return res.status(500).json({
        error: 'Estructura de respuesta inesperada del verificador',
        detail: 'falta credentialID o credentialPublicKey',
      });
    }
    const publicKey = Buffer.from(credentialPublicKey).toString('base64url');
    const counter = regInfo.counter ?? 0;

    // Auto-generar nombre del dispositivo si el usuario no lo pasó.
    const finalDeviceName = (deviceName || guessDeviceName(req.headers['user-agent']) || 'Dispositivo').slice(0, 80);

    // Guardar credential
    const { error: insertErr } = await adminClient.from('webauthn_credentials').insert({
      user_id: user.id,
      credential_id: credentialId,
      public_key: publicKey,
      counter,
      transports: credential?.response?.transports || null,
      device_name: finalDeviceName,
    });
    if (insertErr) {
      return res.status(500).json({ error: 'No se pudo guardar credential', detail: insertErr.message });
    }

    // Limpiar challenge usado.
    await adminClient.from('webauthn_challenges').delete().eq('key', `register:${user.id}`);

    return res.status(200).json({
      ok: true,
      credential_id: credentialId,
      device_name: finalDeviceName,
      device_type: credentialDeviceType,
    });
  }

  // ─────────────────────────────────────────────────────────────────────
  // OP: auth-options
  // ─────────────────────────────────────────────────────────────────────
  if (op === 'auth-options') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ error: 'email obligatorio' });

    // Resolver user_id a partir del email. Si no existe, devolvemos
    // has_credentials=false sin filtrar (anti-enumeración: damos un
    // challenge igual aunque sea inutilizable, así no puedes saber qué
    // emails existen tirando opciones).
    const { data: { users: lookup } } = await adminClient.auth.admin.listUsers({
      page: 1, perPage: 1,
    });
    // listUsers no filtra por email — usamos un approach distinto:
    let userId = null;
    try {
      // Filtro directo via SQL: leemos auth.users por email.
      const { data } = await adminClient
        .from('ejecutivos')
        .select('id, email')
        .ilike('email', email)
        .maybeSingle();
      if (data?.id) userId = data.id; // ejecutivos.id == auth.users.id en este schema
    } catch (_) {}

    let credentials = [];
    if (userId) {
      const { data } = await adminClient
        .from('webauthn_credentials')
        .select('credential_id, transports')
        .eq('user_id', userId);
      credentials = data || [];
    }

    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: credentials.map(c => ({
        id: c.credential_id,
        type: 'public-key',
        transports: c.transports || undefined,
      })),
      userVerification: 'preferred',
    });

    // Guardar challenge ligado al email.
    await adminClient.from('webauthn_challenges').delete().eq('key', `auth:${email}`);
    await adminClient.from('webauthn_challenges').insert({
      key: `auth:${email}`,
      challenge: options.challenge,
    });

    return res.status(200).json({
      options,
      has_credentials: credentials.length > 0,
    });
  }

  // ─────────────────────────────────────────────────────────────────────
  // OP: auth-verify
  // ─────────────────────────────────────────────────────────────────────
  if (op === 'auth-verify') {
    const email = String(body.email || '').trim().toLowerCase();
    const { credential } = body;
    if (!email || !credential) {
      return res.status(400).json({ error: 'email y credential obligatorios' });
    }

    const { data: chRow } = await adminClient
      .from('webauthn_challenges')
      .select('challenge, expires_at')
      .eq('key', `auth:${email}`)
      .maybeSingle();
    if (!chRow) return res.status(400).json({ error: 'Sin challenge activo. Reintenta.' });
    if (new Date(chRow.expires_at) < new Date()) {
      return res.status(400).json({ error: 'Challenge expirado. Reintenta.' });
    }

    // Buscar credential por id (lo manda el browser en credential.id).
    const credentialId = credential.id;
    const { data: stored } = await adminClient
      .from('webauthn_credentials')
      .select('id, user_id, credential_id, public_key, counter, transports')
      .eq('credential_id', credentialId)
      .maybeSingle();
    if (!stored) {
      return res.status(401).json({ error: 'Credential no reconocido' });
    }

    let verification;
    try {
      // simplewebauthn server v10.0.1 espera el parámetro `authenticator`
      // con shape AuthenticatorDevice { credentialID, credentialPublicKey,
      // counter, transports? }. En v11+ pasa a `credential: { id, publicKey,
      // counter }`. Antes estaba pasando el shape v11 → la lib ignoraba el
      // campo y fallaba con "Authenticator missing".
      verification = await verifyAuthenticationResponse({
        response: credential,
        expectedChallenge: chRow.challenge,
        expectedOrigin,
        expectedRPID: rpID,
        authenticator: {
          credentialID: stored.credential_id,
          credentialPublicKey: Buffer.from(stored.public_key, 'base64url'),
          counter: Number(stored.counter || 0),
          transports: stored.transports || undefined,
        },
        requireUserVerification: false,
      });
    } catch (e) {
      return res.status(400).json({ error: e.message || 'Verificación falló' });
    }

    if (!verification.verified) {
      return res.status(401).json({ error: 'Firma inválida' });
    }

    // Confirmar que el credential pertenece al email solicitado (anti-cross
    // user attack: alguien podría usar SU credential pidiendo el email de
    // OTRO usuario para suplantar).
    const { data: ejecMatch } = await adminClient
      .from('ejecutivos')
      .select('id, email')
      .ilike('email', email)
      .maybeSingle();
    if (!ejecMatch || ejecMatch.id !== stored.user_id) {
      return res.status(401).json({ error: 'Credential no pertenece a este email' });
    }

    // Actualizar contador anti-replay y last_used_at.
    await adminClient
      .from('webauthn_credentials')
      .update({
        counter: verification.authenticationInfo?.newCounter || 0,
        last_used_at: new Date().toISOString(),
      })
      .eq('id', stored.id);
    await adminClient.from('webauthn_challenges').delete().eq('key', `auth:${email}`);

    // Generar magic link y devolver el token_hash. El frontend lo consume
    // con supabase.auth.verifyOtp({ token_hash, type: 'magiclink' }) y
    // queda con sesión Supabase legítima — sin redirección visible al
    // usuario y sin necesidad de password.
    const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
      type: 'magiclink',
      email,
    });
    if (linkErr || !linkData?.properties?.hashed_token) {
      return res.status(500).json({ error: 'No se pudo generar sesión', detail: linkErr?.message });
    }

    return res.status(200).json({
      ok: true,
      token_hash: linkData.properties.hashed_token,
    });
  }

  // ─────────────────────────────────────────────────────────────────────
  // OP: track-first-login
  // Marca el primer login de un ejecutivo y avisa a Pablo por email.
  // Idempotente: revisa notif_log antes de mandar. Llamada fire-and-forget
  // desde el frontend cada vez que se resuelve la sesión — solo envía si
  // es la primera vez para ese auth user id.
  // ─────────────────────────────────────────────────────────────────────
  if (op === 'track-first-login') {
    const user = await getAuthUser();
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    // 1. Atomicidad via UPDATE ... WHERE primer_login_at IS NULL RETURNING.
    //    Solo la PRIMERA llamada concurrente gana el row lock y ve fila
    //    retornada. Las otras (race de React StrictMode + onAuthStateChange)
    //    reciben 0 filas y salen temprano. Reemplaza el check-then-insert
    //    sobre notif_log que tenía race con triplicación de emails.
    let ej;
    try {
      const { data, error } = await adminClient
        .from('ejecutivos')
        .update({ primer_login_at: new Date().toISOString() })
        .eq('id', user.id)
        .is('primer_login_at', null)
        .select('nombre, rol, inmobiliaria_id, inmobiliaria:inmobiliarias(nombre_empresa)')
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        // Ya tenía primer_login_at seteado → otro request ganó la race,
        // o ya logueó antes. No reenviar email.
        return res.status(200).json({ tracked: false, reason: 'already_marked' });
      }
      ej = data;
    } catch (e) {
      console.warn('[track-first-login] UPDATE atómico falló, sigo sin marker:', e?.message || e);
      // Si falla el UPDATE, todavía podemos resolver contexto y mandar email
      // (degradación: peor que llegue 1-2 mensajes que ninguno).
      try {
        const { data } = await adminClient
          .from('ejecutivos')
          .select('nombre, rol, inmobiliaria_id, inmobiliaria:inmobiliarias(nombre_empresa)')
          .eq('id', user.id)
          .maybeSingle();
        ej = data;
      } catch (_) { /* sin contexto → email con lo que hay */ }
    }

    const ctx = {
      nombre:              ej?.nombre || null,
      rol:                 ej?.rol || null,
      inmobiliaria_id:     ej?.inmobiliaria_id || null,
      inmobiliaria_nombre: ej?.inmobiliaria?.nombre_empresa || null,
    };

    // 3. Mandar email a Pablo vía Resend (directo, sin pasar por sendNotif
    //    porque es un aviso interno sin templating ni notif_config).
    const RESEND_API_KEY = process.env.RESEND_API_KEY;
    const ADMIN_EMAIL    = process.env.SUPERADMIN_NOTIF_EMAIL || 'potero@uc.cl';
    const FROM_ADDR      = 'Vera <hola@ia-vera.com>';

    let emailEstado = 'skipped';
    let emailError  = null;
    if (!RESEND_API_KEY) {
      emailEstado = 'pendiente';
      emailError  = 'RESEND_API_KEY no configurada';
    } else {
      const asunto = `🎉 Primer login: ${ctx.nombre || user.email} (${ctx.inmobiliaria_nombre || 'sin inmobiliaria'})`;
      const lineas = [
        `Un usuario entró por primera vez a Vera.ia.`,
        ``,
        `Nombre: ${ctx.nombre || '(sin nombre)'}`,
        `Email: ${user.email || '(sin email)'}`,
        `Rol: ${ctx.rol || '(desconocido)'}`,
        `Inmobiliaria: ${ctx.inmobiliaria_nombre || '(sin inmobiliaria)'}`,
        `Hora: ${new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'full', timeStyle: 'short' })}`,
        ``,
        `— Vera`,
      ];
      const texto = lineas.join('\n');
      const html  = `<pre style="font-family:system-ui,-apple-system,sans-serif;font-size:14px;line-height:1.6;color:#1f2937;">${lineas.join('\n')}</pre>`;

      try {
        const r = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${RESEND_API_KEY}`,
            'Content-Type':  'application/json',
          },
          body: JSON.stringify({
            from:    FROM_ADDR,
            to:      [ADMIN_EMAIL],
            subject: asunto,
            html,
            text:    texto,
          }),
        });
        if (r.ok) {
          emailEstado = 'enviado';
        } else {
          emailEstado = 'fallo';
          const detail = await r.text().catch(() => '');
          emailError  = (detail || `HTTP ${r.status}`).slice(0, 500);
        }
      } catch (e) {
        emailEstado = 'fallo';
        emailError  = (e?.message || 'Error desconocido').slice(0, 500);
      }
    }

    // 4. Insertar marker en notif_log (idempotencia + auditoría).
    try {
      await adminClient.from('notif_log').insert({
        inmobiliaria_id:     ctx.inmobiliaria_id,
        tipo_key:            'primer_login_admin',
        destinatario_email:  ADMIN_EMAIL,
        destinatario_id:     user.id, // el ID del que hizo login, no de Pablo
        canal:               'email',
        asunto:              `Primer login: ${ctx.nombre || user.email}`,
        cuerpo:              `${ctx.nombre || ''} (${user.email}) entró por primera vez como ${ctx.rol || '?'} de ${ctx.inmobiliaria_nombre || '?'}`,
        estado:              emailEstado,
        error:               emailError,
      });
    } catch (e) {
      console.error('[track-first-login] log insert error:', e?.message || e);
    }

    return res.status(200).json({ tracked: true, estado: emailEstado });
  }

  return res.status(400).json({ error: `op desconocida: ${op}` });
};

// Heurística simple para autonombrar el device a partir del UA. Mantiene
// la lista corta — el usuario puede editar el nombre después.
function guessDeviceName(ua) {
  if (!ua) return null;
  if (/iPhone/.test(ua)) return 'iPhone · Face ID';
  if (/iPad/.test(ua)) return 'iPad · Face ID';
  if (/Macintosh/.test(ua)) return 'Mac · Touch ID';
  if (/Android/.test(ua)) return 'Android · huella';
  if (/Windows/.test(ua)) return 'Windows · Hello';
  return 'Dispositivo';
}
