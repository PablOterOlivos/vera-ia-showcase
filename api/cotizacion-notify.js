// api/cotizacion-notify.js — Vercel Serverless Function
//
// 🔀 ENDPOINT DUAL (B3.3.b — 3 may 2026):
//
// 1) **Modo legacy** (mantiene comportamiento histórico de Sprint 6):
//    Body: { caso_id }
//    Avisa al PROPIETARIO que se generó una cotización para revisión.
//    Usa el HTML cocinado más abajo, no el catálogo de notificaciones.
//
// 2) **Modo dispatcher** (nuevo, B3.3.b):
//    Body: { tipo_key, inmobiliaria_id, destinatario_email, vars,
//            destinatario_id?, caso_id? }
//    Envía una notificación del catálogo NOTIF_TIPOS respetando la
//    config de la inmobiliaria (on/off, canales, plantilla custom,
//    CC extras) y loguea el intento en notif_log.
//
// Mantenemos un solo archivo para no superar el techo de 12 functions
// del plan Vercel Hobby.
//
// Headers (ambos modos): Authorization: Bearer <jwt>

const { createClient } = require('@supabase/supabase-js');
const { sendNotif }    = require('./_lib/notif-send');
const { logError }     = require('./_lib/log-error');

const SUPABASE_URL     = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const RESEND_API_KEY   = process.env.RESEND_API_KEY;
// Fallback al dominio propio. ANTES era 'Vera <onboarding@resend.dev>'
// (sandbox de Resend) — si RESEND_FROM se borraba o no se seteaba, los
// emails caían silenciosamente al sandbox y solo llegaban al email
// registrado en la cuenta Resend, no a los destinatarios reales.
const RESEND_FROM      = process.env.RESEND_FROM || 'Vera.ia <postventa@ia-vera.com>';

function fmtCLP(n) {
  return `$${Math.round(Number(n) || 0).toLocaleString('es-CL')}`;
}

// Tipos del catálogo cuyo destinatario se resuelve dinámicamente desde
// BD (audiencia múltiple, ej: admin + gerencia). El trigger pg_net
// llama sin destinatario_email y el endpoint hace fan-out a cada uno.
const AUDIENCIA_FANOUT = {
  caso_critico_nuevo: ['admin', 'gerencia'],
};

module.exports = async function handler(req, res) {
  // GET ?health=1 → health check de servicios externos. Útil para que
  // el superadmin vea rápido si Supabase/Resend/Anthropic responden
  // antes de empezar a investigar un bug del cliente piloto. No requiere
  // auth porque solo devuelve estado, no datos sensibles.
  if (req.method === 'GET' && req.query?.health) {
    return await healthCheck(res);
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!SERVICE_ROLE_KEY) return res.status(500).json({ error: 'Server misconfigured (SRK)' });

  const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // ── Auth: Bearer Supabase OR X-Internal-Secret (server-only) ──
  // X-Internal-Secret se usa cuando el caller es un trigger pg_net en
  // la BD (no hay sesión Supabase disponible ahí). El secret debe
  // matchear con la env var INTERNAL_NOTIF_SECRET del servidor — nunca
  // se expone en el bundle del cliente.
  const bearerToken    = (req.headers.authorization || '').replace('Bearer ', '').trim();
  const internalSecret = req.headers['x-internal-secret'] || '';
  let isInternal = false;
  let bearerUser = null;
  if (internalSecret) {
    const expected = process.env.INTERNAL_NOTIF_SECRET || '';
    // Constant-time compare para no leakear el secret por timing.
    // (Auditoría 15 may — A1.)
    const a = Buffer.from(internalSecret, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    const ok = expected && a.length === b.length &&
               require('crypto').timingSafeEqual(a, b);
    if (!ok) {
      return res.status(401).json({ error: 'X-Internal-Secret inválido' });
    }
    isInternal = true;
  } else if (bearerToken) {
    const { data: { user }, error: userError } = await adminClient.auth.getUser(bearerToken);
    if (userError || !user) return res.status(401).json({ error: 'Token inválido' });
    bearerUser = user;
  } else {
    return res.status(401).json({ error: 'Authorization header o X-Internal-Secret requerido' });
  }

  const body = req.body || {};

  // ── Sprint 14.6: notif al cliente cuando un proveedor envía propuesta ──
  // El proveedor frontend llama acá tras crear/actualizar su propuesta.
  // Solo necesita pasar { tipo_key:'propuesta_nueva_cliente', solicitud_id,
  // propuesta_id } — el server resuelve el cliente desde BD y valida que
  // la propuesta efectivamente pertenezca al proveedor del bearer.
  if (body.tipo_key === 'propuesta_nueva_cliente' && body.solicitud_id && body.propuesta_id) {
    if (!bearerUser) {
      return res.status(401).json({ error: 'Bearer requerido para propuesta_nueva_cliente' });
    }
    // 1. Resolver proveedor del caller
    const { data: provCaller } = await adminClient
      .from('proveedores')
      .select('id, nombre, rating')
      .eq('user_id', bearerUser.id)
      .maybeSingle();
    if (!provCaller) {
      return res.status(403).json({ error: 'No estás registrado como proveedor' });
    }
    // 2. Validar que la propuesta sea del proveedor y pertenezca a la solicitud
    const { data: prop } = await adminClient
      .from('propuestas_cotizacion')
      .select('id, monto_clp, plazo_dias, garantia_meses, proveedor_id, solicitud_id')
      .eq('id', body.propuesta_id)
      .maybeSingle();
    if (!prop || prop.proveedor_id !== provCaller.id || prop.solicitud_id !== body.solicitud_id) {
      return res.status(403).json({ error: 'La propuesta no es tuya o no pertenece a esa solicitud' });
    }
    // 3. Resolver cliente + mantención + inmobiliaria desde la solicitud
    const { data: sol } = await adminClient
      .from('solicitudes_cotizacion')
      .select('inmobiliaria_id, cliente_id, mantencion_tipo:mantencion_tipos(nombre)')
      .eq('id', body.solicitud_id)
      .maybeSingle();
    if (!sol) return res.status(404).json({ error: 'Solicitud no encontrada' });
    const { data: cliente } = await adminClient
      .from('clientes')
      .select('nombre_completo, email')
      .eq('id', sol.cliente_id)
      .maybeSingle();
    if (!cliente?.email) {
      return res.status(200).json({ ok: false, estado: 'skipped', razon: 'cliente sin email' });
    }
    // 4. Disparar email
    function fmtCLP_local(n) {
      return `$${Math.round(Number(n) || 0).toLocaleString('es-CL')} CLP`;
    }
    const result = await sendNotif(adminClient, {
      inmobiliaria_id: sol.inmobiliaria_id,
      tipo_key:        'propuesta_nueva_cliente',
      destinatario_email: cliente.email,
      vars: {
        nombre_cliente:   cliente.nombre_completo || '',
        nombre_proveedor: provCaller.nombre || '',
        mantencion:       sol.mantencion_tipo?.nombre || 'mantención',
        monto:            fmtCLP_local(prop.monto_clp),
        plazo_dias:       prop.plazo_dias,
        garantia_meses:   prop.garantia_meses,
        rating_proveedor: provCaller.rating ? Number(provCaller.rating).toFixed(1) : '—',
      },
    });
    return res.status(200).json(result);
  }

  // ── Modo dispatcher (catálogo NOTIF_TIPOS + notif_config) ──
  // Si llega tipo_key, usamos el helper de B3.3.b. La operación de log
  // ya queda registrada dentro del helper.
  if (body.tipo_key) {
    const { tipo_key, inmobiliaria_id, destinatario_email, destinatario_id, caso_id: cid, vars } = body;
    if (!inmobiliaria_id)      return res.status(400).json({ error: 'inmobiliaria_id obligatorio' });

    // ── Auditoría 15 may — B2: rate limiting ────────────────────────
    // Cap por inmobiliaria + por destinatario para evitar fan-out masivo
    // si un admin queda comprometido (o si un trigger pg_net entra en
    // loop). Los caps son altos a propósito para no romper picos legítimos.
    const RATE_INM_X_HORA = 100;   // por inmobiliaria
    const RATE_EMAIL_X_HORA = 30;  // por destinatario_email a la misma inm
    try {
      const desde = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { count: countInm } = await adminClient
        .from('notif_log')
        .select('id', { count: 'exact', head: true })
        .eq('inmobiliaria_id', inmobiliaria_id)
        .gte('enviado_at', desde);
      if ((countInm || 0) >= RATE_INM_X_HORA) {
        console.warn('[notif rate-limit] inmobiliaria', inmobiliaria_id, 'tipo', tipo_key, 'count', countInm);
        return res.status(429).json({
          ok: false, estado: 'rate_limited',
          error: `Cap horario por inmobiliaria (${RATE_INM_X_HORA}) alcanzado. Intenta más tarde.`,
        });
      }
      if (destinatario_email) {
        const { count: countEmail } = await adminClient
          .from('notif_log')
          .select('id', { count: 'exact', head: true })
          .eq('inmobiliaria_id', inmobiliaria_id)
          .eq('destinatario_email', destinatario_email)
          .gte('enviado_at', desde);
        if ((countEmail || 0) >= RATE_EMAIL_X_HORA) {
          console.warn('[notif rate-limit] email', destinatario_email, 'inm', inmobiliaria_id, 'count', countEmail);
          return res.status(429).json({
            ok: false, estado: 'rate_limited',
            error: `Cap horario para ${destinatario_email} (${RATE_EMAIL_X_HORA}) alcanzado.`,
          });
        }
      }
    } catch (e) {
      // El rate-limit es "best effort". Si el conteo falla por timeout o
      // por permisos, dejamos pasar la notificación (no queremos bloquear
      // un caso crítico por un bug del propio limitador). Lo logueamos.
      console.error('[notif rate-limit] error contando, dejo pasar:', e?.message);
    }

    // ── Fan-out automático para tipos con audiencia múltiple ──
    // Cuando el caller (típicamente trigger pg_net) no especifica
    // destinatario_email, resolvemos los emails desde BD según la
    // audiencia del tipo. Ej: caso_critico_nuevo va a admin+gerencia.
    if (!destinatario_email) {
      const audiencia = AUDIENCIA_FANOUT[tipo_key];
      if (!audiencia) {
        return res.status(400).json({ error: 'destinatario_email obligatorio para este tipo' });
      }
      const { data: ejs } = await adminClient
        .from('ejecutivos')
        .select('id, nombre, email, rol')
        .eq('inmobiliaria_id', inmobiliaria_id)
        .in('rol', audiencia)
        .eq('activo', true)
        .not('email', 'is', null);

      const destinatarios = (ejs || []).filter(e => e.email);
      if (destinatarios.length === 0) {
        return res.status(200).json({
          ok: false, estado: 'skipped',
          razon: `Sin ejecutivos ${audiencia.join('/')} con email en la inmobiliaria`,
        });
      }
      const resultados = [];
      for (const ej of destinatarios) {
        const r = await sendNotif(adminClient, {
          inmobiliaria_id, tipo_key,
          destinatario_email: ej.email,
          destinatario_id:    ej.id,
          caso_id:            cid,
          vars: vars || {},
        });
        resultados.push({ email: ej.email, ok: r.ok, estado: r.estado, razon: r.razon, error: r.error });
      }
      return res.status(200).json({ ok: resultados.some(r => r.ok), fanout: resultados });
    }

    const result = await sendNotif(adminClient, {
      inmobiliaria_id,
      tipo_key,
      destinatario_email,
      destinatario_id,
      caso_id: cid,
      vars: vars || {},
    });
    return res.status(200).json(result);
  }

  // El modo legacy requiere bearer (no internal secret) porque resuelve
  // el caller propio.
  if (isInternal) {
    return res.status(400).json({ error: 'Modo legacy requiere Bearer; con X-Internal-Secret usa tipo_key' });
  }

  // ── Modo legacy (Sprint 6 — propietario sobre cotización generada) ──
  const { caso_id } = body;
  if (!caso_id) return res.status(400).json({ error: 'caso_id obligatorio (o usar tipo_key)' });

  // Cargar caso + propietario + supervisor
  const { data: caso, error: casoErr } = await adminClient
    .from('casos_postventa')
    .select(`
      id, folio, descripcion_problema,
      cotizacion_costo_clp, cotizacion_detalle, cotizacion_fecha,
      propietario:propietarios(nombre_completo, email),
      vivienda:viviendas(direccion, codigo_vivienda),
      supervisor:ejecutivos!casos_postventa_supervisor_id_fkey(nombre)
    `)
    .eq('id', caso_id)
    .single();

  if (casoErr || !caso) return res.status(404).json({ error: 'Caso no encontrado' });
  if (!caso.propietario?.email) {
    return res.status(200).json({ ok: true, skipped: 'propietario sin email' });
  }
  if (!RESEND_API_KEY) {
    return res.status(200).json({ ok: true, skipped: 'RESEND_API_KEY no configurada' });
  }

  // Auditoría 15 may — M1: escape HTML para todos los valores interpolados
  // del email. Un admin malicioso podría editar la dirección de una vivienda
  // o el nombre de un propietario con HTML y llegaría al cliente.
  const safeHtml = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const propietarioEmail = caso.propietario.email;
  const propietarioNombre = safeHtml(caso.propietario.nombre_completo || 'estimado/a propietario/a');
  const supervisorNombre = safeHtml(caso.supervisor?.nombre || 'el equipo técnico');
  const direccion = safeHtml(caso.vivienda?.direccion || '');
  const folio = safeHtml(caso.folio);
  const monto = fmtCLP(caso.cotizacion_costo_clp); // ya numérico

  const subject = `Cotización para tu caso ${caso.folio} — Vera`;
  const html = `
    <div style="font-family: -apple-system, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1a1814;">
      <h2 style="color: #FF6428; margin: 0 0 16px;">Cotización lista para tu caso ${folio}</h2>
      <p>Hola ${propietarioNombre},</p>
      <p>${supervisorNombre} preparó una cotización para tu caso de postventa en ${direccion}.</p>
      <div style="background: #f5ede0; border-radius: 12px; padding: 20px; margin: 20px 0;">
        <div style="font-size: 13px; color: #6b6863; margin-bottom: 4px;">Monto estimado</div>
        <div style="font-size: 28px; font-weight: 700; color: #1a1814;">${monto}</div>
      </div>
      <div style="background: #fafaf7; border-radius: 8px; padding: 16px; margin: 16px 0; border-left: 3px solid #FF6428;">
        <div style="font-size: 12px; color: #6b6863; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.05em;">Detalle de la reparación</div>
        <div style="font-size: 14px; color: #1a1814; white-space: pre-wrap;">${safeHtml(caso.cotizacion_detalle || '')}</div>
      </div>
      <p style="font-size: 13px; color: #6b6863;">
        Esta cotización está siendo revisada por el equipo administrativo. Te avisaremos cuando esté aprobada y se programe la reparación.
      </p>
      <p style="font-size: 13px; color: #6b6863;">
        Si tienes dudas, responde directamente a este correo.
      </p>
      <hr style="border: 0; border-top: 1px solid #e8e6e0; margin: 24px 0;" />
      <p style="font-size: 11px; color: #94928d; text-align: center;">
        Vera — Postventa inmobiliaria con IA · <a href="https://ia-vera.com" style="color: #FF6428;">ia-vera.com</a>
      </p>
    </div>
  `;

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from:    RESEND_FROM,
        to:      [propietarioEmail],
        subject,
        html,
      }),
    });
    if (!r.ok) {
      const detail = await r.text();
      return res.status(502).json({ error: 'Resend error', detail });
    }
    const data = await r.json();
    return res.status(200).json({ ok: true, email_id: data?.id });
  } catch (e) {
    await logError(adminClient, {
      endpoint: 'cotizacion-notify',
      error: e,
      contexto: { caso_id: caso?.id, modo: 'legacy' },
    });
    return res.status(500).json({ error: e?.message || 'Error desconocido' });
  }
};

// ── Health check de servicios externos ────────────────────────────────
// Verifica que Supabase, Resend y Anthropic respondan. Devuelve un
// objeto con el estado de cada uno. No expone keys ni detalles
// sensibles — solo "ok" / "fail" + latencia + mensaje de error truncado.
async function healthCheck(res) {
  const results = {
    timestamp: new Date().toISOString(),
    supabase:  { status: 'unknown' },
    resend:    { status: 'unknown' },
    anthropic: { status: 'unknown' },
  };

  // 1. Supabase: ping a auth.users con HEAD
  try {
    const t0 = Date.now();
    const r = await fetch(`${SUPABASE_URL}/rest/v1/inmobiliarias?limit=1`, {
      method: 'HEAD',
      headers: {
        apikey: SERVICE_ROLE_KEY || '',
        Authorization: `Bearer ${SERVICE_ROLE_KEY || ''}`,
      },
    });
    results.supabase = {
      status: r.ok ? 'ok' : 'fail',
      latency_ms: Date.now() - t0,
      http: r.status,
    };
  } catch (e) {
    results.supabase = { status: 'fail', error: String(e?.message || e).slice(0, 200) };
  }

  // 2. Resend: POST /emails con payload inválido — si la API key es válida
  // devuelve 422 (validation_error). Si la key está mal devuelve 401.
  // Usamos este truco porque las API keys con permiso "Sending access"
  // (las nuestras) no tienen acceso a /domains, pero sí pueden tocar
  // /emails (aunque sea para validar el payload).
  if (RESEND_API_KEY) {
    try {
      const t0 = Date.now();
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        // Payload incompleto a propósito: falta `to`. Resend devuelve 422
        // si la auth pasa, 401 si la key es inválida.
        body: JSON.stringify({ from: 'health@check.test' }),
      });
      // 422 = validation error (key OK). 200 = enviado (no debería pasar).
      // 401/403 = key inválida.
      const ok = r.status === 422 || r.ok;
      results.resend = {
        status: ok ? 'ok' : 'fail',
        latency_ms: Date.now() - t0,
        http: r.status,
      };
    } catch (e) {
      results.resend = { status: 'fail', error: String(e?.message || e).slice(0, 200) };
    }
  } else {
    results.resend = { status: 'fail', error: 'RESEND_API_KEY no configurada' };
  }

  // 3. Anthropic: ping a /v1/messages con un mensaje vacío (devuelve 400
  // con mensaje "messages: at least one message is required" — eso ya
  // indica que la API key responde). Si tira 401, es key inválida.
  const anthKey = process.env.ANTHROPIC_API_KEY;
  if (anthKey) {
    try {
      const t0 = Date.now();
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': anthKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        // Health check — usamos haiku-4-5 en vez de sonnet porque el ping
        // solo valida la API key (400 esperado). Haiku es ~75% más barato
        // en input price ($0.80/MTok vs $3/MTok) si por algún motivo el
        // request llega a consumir tokens.
        body: JSON.stringify({ model: 'claude-haiku-4-5', max_tokens: 1, messages: [] }),
      });
      // 400 = API key OK pero request mal armado (esperado).
      // 401/403 = API key inválida.
      results.anthropic = {
        status: r.status === 400 || r.ok ? 'ok' : 'fail',
        latency_ms: Date.now() - t0,
        http: r.status,
      };
    } catch (e) {
      results.anthropic = { status: 'fail', error: String(e?.message || e).slice(0, 200) };
    }
  } else {
    results.anthropic = { status: 'fail', error: 'ANTHROPIC_API_KEY no configurada' };
  }

  const allOk = ['supabase', 'resend', 'anthropic'].every(s => results[s].status === 'ok');
  return res.status(allOk ? 200 : 503).json(results);
}
