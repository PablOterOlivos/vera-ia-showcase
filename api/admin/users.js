// api/admin/users.js — Vercel Serverless Function
// Endpoint unificado de gestión de usuarios admin/ejecutivos y acciones
// administrativas sobre documentos del cliente.
//
// POST /api/admin/users
// Headers: Authorization: Bearer <jwt-admin-o-superadmin>
// Body:
//   { action: 'create',           nombre, email, inmobiliaria_id, rol }
//   { action: 'send-magic-link',  user_id }
//   { action: 'reset-password',   user_id }   ← legacy, deprecado
//   { action: 'doc-signed-url',   documento_id }
//   { action: 'doc-verificar',    documento_id }
//   { action: 'doc-rechazar',     documento_id, motivo }
//
// Response:
//   create:           { id, email, invite_sent, magic_link, expires_at }
//   send-magic-link:  { user_id, magic_link, expires_at }
//   reset-password:   { user_id, password_temp }   ← legacy
//   doc-signed-url:   { url, expires_at }
//   doc-verificar:    { ok: true, documento_id }
//   doc-rechazar:     { ok: true, documento_id, motivo }
//
// Nota Sprint 15.27: las acciones doc-* corren con service-role para
// evitar pelearse con las RLS de storage.objects y documentos_cliente
// (createSignedUrl con jwt del admin venía fallando con "new row violates
// row-level security policy"). El trigger trg_notify_doc_revisado dispara
// el email al cliente automáticamente en verificar/rechazar.
//
// Cambio B3.4 (G4 onboarding seguro): el flujo "create" antes generaba
// una password temporal en plaintext que el superadmin tenía que
// pasarle al usuario por mailto. Ahora genera un magic link, lo
// manda por email con el dispatcher central (branded por inmobiliaria,
// con notif_log y push), y devuelve la URL como fallback para que el
// admin pueda forwardearla si el email no llegó. Sin password expuesto.

const { createClient } = require('@supabase/supabase-js');
const { sendNotif }    = require('../_lib/notif-send');
const { formatRut }    = require('../_lib/rut');
const crypto = require('crypto');

// ── Helpers de importación de planillas (Sprint 15.27) ──
function sumarAnios(fechaIso, anios) {
  try {
    const d = new Date(fechaIso);
    d.setFullYear(d.getFullYear() + anios);
    return d.toISOString().slice(0, 10);
  } catch { return null; }
}
function parseBoolImp(v) {
  if (typeof v === 'boolean') return v;
  if (!v) return true;
  return ['si', 'sí', 'true', '1', 'yes'].includes(String(v).toLowerCase().trim());
}

const { resolveAppUrl } = require('../_lib/app-url');
const { acortarMagicLink } = require('../_lib/magic-link-shortener');

const SUPABASE_URL     = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const APP_URL          = resolveAppUrl();

const ROL_LABEL = {
  admin:      'Administrador',
  supervisor: 'Supervisor',
  maestro:    'Maestro',
  gerencia:   'Gerencia',
  ejecutivo:  'Ejecutivo',
  superadmin: 'Superadmin',
};

// Password aleatoria larga y NO recuperable. El usuario se loguea con
// magic link la primera vez; después puede setear su propia contraseña
// desde "Mi cuenta" (sigue funcionando reset-password legacy).
function passwordIniciaImposible() {
  return crypto.randomBytes(24).toString('base64url');
}
function passwordTempLegacy() {
  const rand = crypto.randomBytes(6).toString('base64url').slice(0, 8);
  return `Vera-${rand}`;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!SERVICE_ROLE_KEY) {
    console.error('[admin/users] SUPABASE_SERVICE_ROLE_KEY not set');
    return res.status(500).json({ error: 'Server misconfigured' });
  }

  const bearerToken = (req.headers.authorization || '').replace('Bearer ', '').trim();
  if (!bearerToken) return res.status(401).json({ error: 'Authorization header requerido' });

  const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: { user: callerUser }, error: userError } = await adminClient.auth.getUser(bearerToken);
  if (userError || !callerUser) return res.status(401).json({ error: 'Token inválido o expirado' });

  const { data: callerEj } = await adminClient
    .from('ejecutivos')
    .select('rol, nombre, inmobiliaria_id')
    .eq('id', callerUser.id)
    .single();

  if (!['admin', 'superadmin'].includes(callerEj?.rol)) {
    return res.status(403).json({ error: 'Se requiere rol admin o superadmin' });
  }

  const body = req.body || {};
  const action = body.action;

  // ─────────────────────────────────────────────────────────────────────
  // CREATE — sin password en respuesta. Manda magic link por email.
  // ─────────────────────────────────────────────────────────────────────
  if (action === 'create') {
    const { nombre, email, inmobiliaria_id, rol } = body;
    if (!nombre || !email || !inmobiliaria_id) {
      return res.status(400).json({ error: 'nombre, email e inmobiliaria_id son obligatorios' });
    }
    const rolesValidos = ['ejecutivo', 'admin', 'gerencia', 'supervisor', 'maestro'];
    const rolFinal = rolesValidos.includes(rol) ? rol : 'ejecutivo';

    // ── G10: chequear límite de licencias por plan antes de crear.
    // Excepción: si el caller es superadmin (creando inmobiliarias clientes
    // nuevas), bypass — el superadmin no es contado contra el plan.
    if (callerEj?.rol !== 'superadmin') {
      try {
        const { data: inm } = await adminClient
          .from('inmobiliarias')
          .select('plan')
          .eq('id', inmobiliaria_id)
          .maybeSingle();
        const planNombre = inm?.plan || 'Starter';
        const { data: plan } = await adminClient
          .from('planes_consumo')
          .select('max_ejecutivos')
          .eq('nombre', planNombre)
          .maybeSingle();
        const maxEj = plan?.max_ejecutivos; // null = sin límite
        if (maxEj != null) {
          const { count: actuales } = await adminClient
            .from('ejecutivos')
            .select('id', { count: 'exact', head: true })
            .eq('inmobiliaria_id', inmobiliaria_id)
            .eq('activo', true);
          if ((actuales || 0) >= maxEj) {
            return res.status(409).json({
              error: `Plan ${planNombre} permite hasta ${maxEj} usuarios activos. Tienes ${actuales}. Para sumar más, contacta a Vera para upgrade.`,
              code: 'plan_limit_ejecutivos',
              plan: planNombre,
              limite: maxEj,
              actuales,
            });
          }
        }
      } catch (e) {
        console.warn('[admin/users:create] check plan limit:', e?.message);
      }
    }

    try {
      // 1. Crear user en auth con password aleatorio NO recuperable
      const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
        email,
        password: passwordIniciaImposible(),
        email_confirm: true,
        user_metadata: { nombre },
      });
      if (authError) throw new Error(`Auth: ${authError.message}`);

      const userId = authData.user.id;

      // 2. Crear row en ejecutivos
      const { error: dbError } = await adminClient
        .from('ejecutivos')
        .insert({
          id:              userId,
          nombre,
          email,
          inmobiliaria_id,
          rol:             rolFinal,
          activo:          true,
        });
      if (dbError) {
        await adminClient.auth.admin.deleteUser(userId);
        throw new Error(`DB: ${dbError.message}`);
      }

      // 3. Generar magic link (60 min de vida) y mandarlo por email branded
      const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
        type: 'magiclink',
        email,
        // /app es la SPA React (post-swap-landing.js); / sirve la landing
        // estática que no procesa el hash del callback. Debe ser /app para
        // que el handler de procesarHashMagicLink corra.
        options: { redirectTo: `${APP_URL}/app` },
      });
      if (linkErr) throw new Error(`Link: ${linkErr.message}`);

      const magicLink = linkData?.properties?.action_link;

      // Acortar el magic link a través del dominio propio para evitar que
      // iCloud (y otros filtros) marquen el correo como phishing por URL
      // larga externa. Si la inserción falla, cae al link original.
      const shortLink = await acortarMagicLink(adminClient, magicLink, APP_URL);

      // Resolver nombre de la inmobiliaria para el email
      const { data: inm } = await adminClient
        .from('inmobiliarias')
        .select('nombre_empresa')
        .eq('id', inmobiliaria_id)
        .maybeSingle();

      // Mandar email + push + in-app via dispatcher central
      let notifResult = { ok: false };
      try {
        notifResult = await sendNotif(adminClient, {
          inmobiliaria_id,
          tipo_key:           'invitacion_ejecutivo',
          destinatario_email: email,
          destinatario_id:    userId,
          vars: {
            nombre,
            nombre_admin:        callerEj?.nombre || 'Tu administrador',
            nombre_inmobiliaria: inm?.nombre_empresa || 'tu inmobiliaria',
            rol:                 ROL_LABEL[rolFinal] || rolFinal,
            magic_link:          shortLink,
          },
        });
      } catch (e) {
        console.warn('[admin/users:create] sendNotif error (non-fatal):', e?.message);
      }

      return res.status(201).json({
        id:           userId,
        email,
        invite_sent:  notifResult?.estado === 'enviado',
        magic_link:   shortLink, // fallback para que el admin pueda forwardearlo
        expires_at:   new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      });
    } catch (err) {
      console.error('[admin/users:create]', err);
      return res.status(500).json({ error: err.message });
    }
  }

  // ─────────────────────────────────────────────────────────────────────
  // SEND-MAGIC-LINK — reenvía un magic link al usuario (caso "olvidé mi
  // password" sin tener que generar password temporal). Reemplazo
  // recomendado para reset-password.
  // ─────────────────────────────────────────────────────────────────────
  if (action === 'send-magic-link') {
    const { user_id } = body;
    if (!user_id) return res.status(400).json({ error: 'user_id es obligatorio' });

    try {
      const { data: target } = await adminClient
        .from('ejecutivos')
        .select('email, nombre, inmobiliaria_id')
        .eq('id', user_id)
        .maybeSingle();
      if (!target?.email) return res.status(404).json({ error: 'Usuario no encontrado' });

      const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
        type: 'magiclink',
        email: target.email,
        // /app sirve la SPA React (con el handler de hash); / sirve la landing
        // estática que no procesa el hash y rompe el flow del magic link.
        options: { redirectTo: `${APP_URL}/app` },
      });
      if (linkErr) throw new Error(linkErr.message);

      const magicLink = linkData?.properties?.action_link;

      // Acortar el magic link via dominio propio (anti-spam iCloud).
      const shortLink = await acortarMagicLink(adminClient, magicLink, APP_URL);

      const { data: inm } = await adminClient
        .from('inmobiliarias')
        .select('nombre_empresa')
        .eq('id', target.inmobiliaria_id)
        .maybeSingle();

      // Reuso plantilla 'invitacion_ejecutivo' — dice "te invitamos a Vera"
      // que sirve igual cuando el admin reenvía acceso a alguien existente.
      try {
        await sendNotif(adminClient, {
          inmobiliaria_id:    target.inmobiliaria_id,
          tipo_key:           'invitacion_ejecutivo',
          destinatario_email: target.email,
          destinatario_id:    user_id,
          vars: {
            nombre:              target.nombre,
            nombre_admin:        callerEj?.nombre || 'Tu administrador',
            nombre_inmobiliaria: inm?.nombre_empresa || 'tu inmobiliaria',
            rol:                 'usuario',
            magic_link:          shortLink,
          },
        });
      } catch (e) {
        console.warn('[admin/users:send-magic-link] sendNotif error:', e?.message);
      }

      return res.status(200).json({
        user_id,
        magic_link: shortLink,
        expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      });
    } catch (err) {
      console.error('[admin/users:send-magic-link]', err);
      return res.status(500).json({ error: err.message });
    }
  }

  // ─────────────────────────────────────────────────────────────────────
  // RESET-PASSWORD (legacy) — se mantiene por compatibilidad pero
  // recomendamos migrar al flujo send-magic-link.
  // ─────────────────────────────────────────────────────────────────────
  if (action === 'reset-password') {
    const { user_id } = body;
    if (!user_id) return res.status(400).json({ error: 'user_id es obligatorio' });

    const passwordTemp = passwordTempLegacy();

    try {
      const { error: updErr } = await adminClient.auth.admin.updateUserById(user_id, {
        password: passwordTemp,
      });
      if (updErr) throw new Error(updErr.message);

      return res.status(200).json({ user_id, password_temp: passwordTemp });
    } catch (err) {
      console.error('[admin/users:reset-password]', err);
      return res.status(500).json({ error: err.message });
    }
  }

  // ─────────────────────────────────────────────────────────────────────
  // DOC-SIGNED-URL — devuelve URL firmada del documento del cliente.
  // Corre con service-role para evitar RLS de storage.objects.
  // ─────────────────────────────────────────────────────────────────────
  if (action === 'doc-signed-url') {
    const { documento_id } = body;
    if (!documento_id) return res.status(400).json({ error: 'documento_id es obligatorio' });
    try {
      const { data: doc, error: dErr } = await adminClient
        .from('documentos_cliente')
        .select('id, inmobiliaria_id, storage_path, nombre_archivo')
        .eq('id', documento_id)
        .maybeSingle();
      if (dErr) throw new Error(dErr.message);
      if (!doc) return res.status(404).json({ error: 'Documento no encontrado' });

      // Admin (no superadmin) solo puede ver docs de su propia inmobiliaria.
      if (callerEj?.rol === 'admin' && doc.inmobiliaria_id !== callerEj.inmobiliaria_id) {
        return res.status(403).json({ error: 'No autorizado para este documento' });
      }
      if (!doc.storage_path) {
        return res.status(404).json({ error: 'Documento sin archivo asociado' });
      }

      const { data: url, error: uErr } = await adminClient
        .storage
        .from('cliente-documentos')
        .createSignedUrl(doc.storage_path, 300);
      if (uErr) throw new Error(uErr.message);

      return res.status(200).json({
        url: url.signedUrl,
        expires_at: new Date(Date.now() + 300 * 1000).toISOString(),
        nombre_archivo: doc.nombre_archivo,
      });
    } catch (err) {
      console.error('[admin/users:doc-signed-url]', err);
      return res.status(500).json({ error: err.message });
    }
  }

  // ─────────────────────────────────────────────────────────────────────
  // DOC-VERIFICAR — marca el documento como verificado por Vera/admin.
  // El trigger trg_notify_doc_revisado mandará el email al cliente.
  // ─────────────────────────────────────────────────────────────────────
  if (action === 'doc-verificar') {
    const { documento_id } = body;
    if (!documento_id) return res.status(400).json({ error: 'documento_id es obligatorio' });
    try {
      const { data: doc } = await adminClient
        .from('documentos_cliente')
        .select('id, inmobiliaria_id')
        .eq('id', documento_id)
        .maybeSingle();
      if (!doc) return res.status(404).json({ error: 'Documento no encontrado' });
      if (callerEj?.rol === 'admin' && doc.inmobiliaria_id !== callerEj.inmobiliaria_id) {
        return res.status(403).json({ error: 'No autorizado para este documento' });
      }

      const { error: uErr } = await adminClient
        .from('documentos_cliente')
        .update({
          verificado_vera_at: new Date().toISOString(),
          verificado_vera_por: callerEj?.nombre || 'Vera',
          rechazado_at:        null,
          rechazado_por:       null,
          motivo_rechazo:      null,
        })
        .eq('id', documento_id);
      if (uErr) throw new Error(uErr.message);

      return res.status(200).json({ ok: true, documento_id });
    } catch (err) {
      console.error('[admin/users:doc-verificar]', err);
      return res.status(500).json({ error: err.message });
    }
  }

  // ─────────────────────────────────────────────────────────────────────
  // DOC-RECHAZAR — exige motivo. El trigger manda email al cliente con
  // el motivo y el portal_url para que pueda corregir el documento.
  // ─────────────────────────────────────────────────────────────────────
  if (action === 'doc-rechazar') {
    const { documento_id, motivo } = body;
    if (!documento_id) return res.status(400).json({ error: 'documento_id es obligatorio' });
    const motivoLimpio = (motivo || '').trim();
    if (motivoLimpio.length < 5) {
      return res.status(400).json({ error: 'El motivo es obligatorio (mínimo 5 caracteres).' });
    }
    try {
      const { data: doc } = await adminClient
        .from('documentos_cliente')
        .select('id, inmobiliaria_id')
        .eq('id', documento_id)
        .maybeSingle();
      if (!doc) return res.status(404).json({ error: 'Documento no encontrado' });
      if (callerEj?.rol === 'admin' && doc.inmobiliaria_id !== callerEj.inmobiliaria_id) {
        return res.status(403).json({ error: 'No autorizado para este documento' });
      }

      const { error: uErr } = await adminClient
        .from('documentos_cliente')
        .update({
          rechazado_at:        new Date().toISOString(),
          rechazado_por:       callerEj?.nombre || 'Vera',
          motivo_rechazo:      motivoLimpio,
          verificado_vera_at:  null,
          verificado_vera_por: null,
        })
        .eq('id', documento_id);
      if (uErr) throw new Error(uErr.message);

      return res.status(200).json({ ok: true, documento_id, motivo: motivoLimpio });
    } catch (err) {
      console.error('[admin/users:doc-rechazar]', err);
      return res.status(500).json({ error: err.message });
    }
  }

  // ─────────────────────────────────────────────────────────────────────
  // PLANILLA-IMPORTAR — corre la importación con service-role para
  // bypassear las RLS de proyectos / viviendas / propietarios / ejecutivos
  // (antes el front insertaba con la sesión del superadmin y, según la
  // tabla, alguna policy fallaba con "new row violates RLS").
  //
  // Body: { action, tipo, filas, inmobiliaria_id, documento_id, importado_por }
  // Resp: { creados, detalle }
  // ─────────────────────────────────────────────────────────────────────
  if (action === 'planilla-importar') {
    if (callerEj?.rol !== 'superadmin') {
      return res.status(403).json({ error: 'Solo superadmin puede importar planillas.' });
    }
    const { tipo, filas, inmobiliaria_id, documento_id, importado_por } = body;
    if (!tipo || !Array.isArray(filas) || filas.length === 0 || !inmobiliaria_id) {
      return res.status(400).json({ error: 'tipo, filas (no vacío) e inmobiliaria_id son obligatorios.' });
    }
    // Helper para devolver errores con metadata completa de Postgres.
    // Sprint 15.28 — antes solo enviábamos err.message; necesitamos code +
    // details + hint + tabla para diagnosticar "new row violates RLS" rápido.
    function makeErrorPayload(tabla, pgError, sampleRow) {
      return {
        error: `${tabla}: ${pgError.message}`,
        debug: {
          tabla,
          pg_code:    pgError.code    || null,
          pg_details: pgError.details || null,
          pg_hint:    pgError.hint    || null,
          sample_row_keys: sampleRow ? Object.keys(sampleRow) : null,
          sprint:     'sprint-15.28',
        },
      };
    }

    try {
      let resultado;
      console.info('[planilla-importar] start', { tipo, filas: filas.length, inmobiliaria_id, caller: callerEj?.email });

      if (tipo === 'planilla_proyectos') {
        // Sprint 15.28: tipologia tiene CHECK ('departamentos','casas','mixto','comercial','otro').
        // Si el CSV no trae tipo válido, default a 'otro'.
        const TIPOLOGIAS_VALIDAS = new Set(['departamentos', 'casas', 'mixto', 'comercial', 'otro']);
        const normalizarTipologia = (v) => {
          const limpio = String(v || '').toLowerCase().trim();
          return TIPOLOGIAS_VALIDAS.has(limpio) ? limpio : 'otro';
        };
        const rows = filas.map(f => ({
          nombre:                    f.nombre || f.codigo_proyecto,
          tipologia:                 normalizarTipologia(f.tipo || f.tipologia),
          comuna:                    f.comuna || null,
          region:                    f.region || null,
          fecha_recepcion_municipal: f.fecha_entrega_estimada || null,
          inmobiliaria_id,
        }));
        const { data, error: e } = await adminClient
          .from('proyectos').insert(rows).select('id, nombre');
        if (e) {
          console.error('[planilla-importar] proyectos fail', e);
          return res.status(500).json(makeErrorPayload('proyectos', e, rows[0]));
        }
        resultado = { creados: data?.length || 0, detalle: { proyectos: data?.length || 0 } };
      }

      else if (tipo === 'planilla_propietarios') {
        const proyectosUnicos = [...new Set(filas.map(f => f.codigo_proyecto).filter(Boolean))];
        const mapaProyectos = {};
        if (proyectosUnicos.length > 0) {
          const { data: proys } = await adminClient
            .from('proyectos').select('id, nombre').eq('inmobiliaria_id', inmobiliaria_id);
          (proys || []).forEach(p => { mapaProyectos[p.nombre] = p.id; });
        }
        // viviendas.tipo_vivienda CHECK ('Departamento','Casa','Oficina') case-sensitive
        const TIPOS_VIV_VALIDOS = new Set(['Departamento', 'Casa', 'Oficina']);
        const normalizarTipoViv = (v) => {
          const raw = String(v || '').trim();
          if (TIPOS_VIV_VALIDOS.has(raw)) return raw;
          const cap = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
          return TIPOS_VIV_VALIDOS.has(cap) ? cap : 'Casa';
        };
        // Sprint 15.28: NO pasar vence_garantia_*. Son columnas GENERATED ALWAYS
        // calculadas por la BD desde fecha_entrega. Sprint 15.29 corrige los
        // plazos según LGUC art. 18 literal: estructura +10y, instalaciones +5y,
        // terminaciones +3y. Postgres rechaza con "cannot insert a non-DEFAULT
        // value into column" si intentamos setearlas manualmente.
        const vivRows = filas.map(f => ({
          codigo_vivienda:      f.codigo_vivienda,
          direccion:            f.direccion_vivienda || null,
          tipo_vivienda:        normalizarTipoViv(f.tipologia || f.tipo_vivienda),
          fecha_entrega:        f.fecha_entrega || null,
          fecha_escrituracion:  f.fecha_escritura || null,
          inmobiliaria_id,
          proyecto_id:          mapaProyectos[f.codigo_proyecto] || null,
          proyecto_edificio:    f.codigo_proyecto || null,
        }));
        const { data: vivs, error: eV } = await adminClient
          .from('viviendas').insert(vivRows).select('id, codigo_vivienda');
        if (eV) {
          console.error('[planilla-importar] viviendas fail', eV);
          return res.status(500).json(makeErrorPayload('viviendas', eV, vivRows[0]));
        }

        const mapaVivs = {};
        (vivs || []).forEach(v => { mapaVivs[v.codigo_vivienda] = v.id; });
        // propietarios.canal_ingreso CHECK ('Chat web','App móvil','Teléfono','Presencial').
        // 'Importado planilla' NO está permitido — usamos 'Presencial' por ser el más cercano
        // a un onboarding manual del piloto.
        const propRows = filas.map(f => ({
          nombre_completo: f.nombre_propietario,
          rut:             f.rut_propietario ? formatRut(f.rut_propietario) : null,
          email:           f.email_propietario || null,
          telefono:        f.telefono_propietario || null,
          vivienda_id:     mapaVivs[f.codigo_vivienda] || null,
          canal_ingreso:   'Presencial',
        })).filter(p => p.vivienda_id);
        const { data: props, error: eP } = await adminClient
          .from('propietarios').insert(propRows).select('id');
        if (eP) {
          console.error('[planilla-importar] propietarios fail', eP);
          return res.status(500).json(makeErrorPayload('propietarios', eP, propRows[0]));
        }

        resultado = {
          creados: (vivs?.length || 0) + (props?.length || 0),
          detalle: { viviendas: vivs?.length || 0, propietarios: props?.length || 0 },
        };
      }

      else if (tipo === 'planilla_personal_roles') {
        // Sprint 15.28: ejecutivos.id es FK a auth.users(id), NOT NULL sin default.
        // No podemos INSERT directo — hay que crear primero el auth user con
        // adminClient.auth.admin.createUser y usar ese ID. Para evitar correr
        // 1 endpoint por usuario, usamos createUser en loop con password
        // aleatorio NO recuperable. El cliente puede mandar magic link después
        // desde el módulo de Equipo.
        const ROLES_VALIDOS = new Set(['admin', 'supervisor', 'ejecutivo', 'maestro', 'gerencia', 'superadmin']);
        const normalizarRol = (v) => {
          const limpio = String(v || 'ejecutivo').toLowerCase().trim();
          return ROLES_VALIDOS.has(limpio) ? limpio : 'ejecutivo';
        };

        const creados = [];
        const omitidos = [];

        for (const f of filas) {
          const email = (f.email || '').trim().toLowerCase();
          if (!email) {
            omitidos.push({ fila: f, motivo: 'email vacío' });
            continue;
          }

          try {
            // 1. Crear (o reusar) user en auth con password aleatorio NO recuperable.
            //    Si ya existe el email en auth, capturamos el id existente.
            let userId;
            const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
              email,
              password: crypto.randomBytes(24).toString('base64url'),
              email_confirm: true,
              user_metadata: { nombre: f.nombre_completo },
            });
            if (authError) {
              if ((authError.message || '').toLowerCase().includes('already')) {
                // ya existe — buscar el id
                const { data: ulist } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 200 });
                const found = (ulist?.users || []).find(u => u.email?.toLowerCase() === email);
                if (!found) {
                  omitidos.push({ fila: f, motivo: `auth user existe pero no encontrable: ${authError.message}` });
                  continue;
                }
                userId = found.id;
              } else {
                console.error('[planilla-importar] createUser fail', email, authError);
                omitidos.push({ fila: f, motivo: `auth: ${authError.message}` });
                continue;
              }
            } else {
              userId = authData.user.id;
            }

            // 2. Insertar row en ejecutivos con id = userId
            const row = {
              id:               userId,
              nombre:           f.nombre_completo,
              email,
              rol:              normalizarRol(f.rol),
              especialidad:     f.especialidad || null,
              telefono:         f.telefono || null,
              activo:           parseBoolImp(f.activo),
              inmobiliaria_id,
            };
            const { error: insErr } = await adminClient.from('ejecutivos').insert(row);
            if (insErr) {
              // Si falla el INSERT (ej. duplicate email), borrar el auth user creado
              // para no dejar fantasmas. Solo si lo creamos nosotros (no si era pre-existente).
              if (authData?.user?.id === userId) {
                await adminClient.auth.admin.deleteUser(userId).catch(() => {});
              }
              console.error('[planilla-importar] ejecutivos insert fail', email, insErr);
              omitidos.push({ fila: f, motivo: `ejecutivos: ${insErr.message}` });
              continue;
            }
            creados.push({ id: userId, email });
          } catch (loopErr) {
            console.error('[planilla-importar] ejecutivos loop fail', email, loopErr);
            omitidos.push({ fila: f, motivo: `excepción: ${loopErr.message}` });
          }
        }

        resultado = {
          creados: creados.length,
          detalle: { ejecutivos: creados.length, omitidos: omitidos.length },
          ...(omitidos.length > 0 && { omitidos_detalle: omitidos.slice(0, 5) }),
        };
      }

      else {
        return res.status(400).json({ error: `Tipo de planilla no soportado: ${tipo}` });
      }

      // Log de importación (service-role evita la policy current_user_is_superadmin).
      // El log es best-effort: si falla (ej. documento_id es null y la columna
      // es NOT NULL) no debe tirar la importación entera abajo.
      if (documento_id) {
        try {
          const { error: logErr } = await adminClient.from('import_planillas_log').insert({
            documento_id,
            inmobiliaria_id,
            tipo_planilla:   tipo,
            importado_por:   importado_por || callerEj?.nombre || 'Vera',
            filas_creadas:   resultado.creados,
            filas_omitidas:  filas.length - resultado.creados,
            notas:           JSON.stringify(resultado.detalle),
          });
          if (logErr) console.warn('[planilla-importar] log insert fail:', logErr.message);
        } catch (logE) {
          console.warn('[planilla-importar] log insert threw:', logE?.message);
        }
      }

      return res.status(200).json({ ...resultado, _v: 'sprint-15.28' });
    } catch (err) {
      console.error('[admin/users:planilla-importar]', err);
      return res.status(500).json({ error: err.message, _v: 'sprint-15.28' });
    }
  }

  // ─────────────────────────────────────────────────────────────────────
  // CHANGE-EJECUTIVO-EMAIL — Cambia el email de un ejecutivo en ambos lados
  // (auth.users + ejecutivos). Útil para corregir un email mal escrito o
  // para revertir un cambio temporal (caso real Sprint 15.28: cambié el
  // email de Mónica a Claudio para test de magic link, después restaurar).
  //
  // Body: { action, user_id, new_email }
  // Resp: { ok: true, user_id, old_email, new_email }
  // ─────────────────────────────────────────────────────────────────────
  if (action === 'change-ejecutivo-email') {
    const { user_id, new_email } = body;
    if (!user_id || !new_email) {
      return res.status(400).json({ error: 'user_id y new_email son obligatorios.' });
    }
    const emailLimpio = String(new_email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLimpio)) {
      return res.status(400).json({ error: 'El email no tiene formato válido.' });
    }
    try {
      const { data: target } = await adminClient
        .from('ejecutivos')
        .select('id, email, nombre, inmobiliaria_id')
        .eq('id', user_id)
        .maybeSingle();
      if (!target) return res.status(404).json({ error: 'Ejecutivo no encontrado.' });

      // Admin (no superadmin) solo puede cambiar email de ejecutivos de su inm
      if (callerEj?.rol === 'admin' && target.inmobiliaria_id !== callerEj.inmobiliaria_id) {
        return res.status(403).json({ error: 'No autorizado para este ejecutivo.' });
      }

      const oldEmail = target.email;
      if (oldEmail === emailLimpio) {
        return res.status(200).json({ ok: true, user_id, old_email: oldEmail, new_email: emailLimpio, nochange: true });
      }

      // 1. Cambiar email en auth.users
      const { error: authErr } = await adminClient.auth.admin.updateUserById(user_id, {
        email: emailLimpio,
        email_confirm: true,
      });
      if (authErr) throw new Error(`auth: ${authErr.message}`);

      // 2. Cambiar email en ejecutivos
      const { error: dbErr } = await adminClient
        .from('ejecutivos')
        .update({ email: emailLimpio })
        .eq('id', user_id);
      if (dbErr) {
        // rollback: restaurar email en auth
        await adminClient.auth.admin.updateUserById(user_id, { email: oldEmail }).catch(() => {});
        throw new Error(`db: ${dbErr.message}`);
      }

      return res.status(200).json({ ok: true, user_id, old_email: oldEmail, new_email: emailLimpio });
    } catch (err) {
      console.error('[admin/users:change-ejecutivo-email]', err);
      return res.status(500).json({ error: err.message });
    }
  }

  return res.status(400).json({ error: 'action inválido (create | send-magic-link | reset-password | doc-signed-url | doc-verificar | doc-rechazar | planilla-importar | change-ejecutivo-email)' });
};
