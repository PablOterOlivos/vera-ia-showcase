// api/recordatorio-cron.js
// Vercel Cron — corre una vez al día (configura en vercel.json).
//
// Hace DOS cosas independientes:
// 1) Recordatorios de visita técnica programada en las próximas ~24h
//    → email al propietario con template propio (NO está en el catálogo
//    notif_config; quedó así desde Sprint 9).
// 2) Notificaciones de mantención CCHC al cliente (Sprint 9):
//    preview 7 días antes + alarma el día. **Desde B3.3.c usa el
//    dispatcher** (`api/_lib/notif-send.js`) — respeta on/off por
//    inmobiliaria, plantilla custom y CC extras configurados en
//    notif_config, y loguea cada intento en notif_log.
//
// Variables de entorno necesarias:
//   SUPABASE_URL              → https://<project>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY → service-role JWT (bypassa RLS)
//   RESEND_API_KEY            → clave de la API de Resend
//   RESEND_FROM               → opcional, default "Vera.ia <postventa@ia-vera.com>"
//   CRON_SECRET               → secreto para proteger el endpoint (Bearer token)
//
// Ventana de búsqueda visitas: fecha_visita entre (ahora + 23h) y (ahora + 25h).
// Esto da margen de ±1 h frente al horario exacto del cron.

const { createClient } = require('@supabase/supabase-js');
const { sendNotif }    = require('./_lib/notif-send');

const WINDOW_MIN_HRS = 23;
const WINDOW_MAX_HRS = 25;

export default async function handler(req, res) {
  // ── Autenticación ────────────────────────────────────────────────────────────
  // Vercel Cron añade Authorization: Bearer <CRON_SECRET> automáticamente.
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const auth = req.headers['authorization'] ?? '';
    if (auth !== `Bearer ${cronSecret}`) {
      return res.status(401).json({ error: 'No autorizado' });
    }
  }

  // ── Dependencias de entorno ───────────────────────────────────────────────────
  // Aceptar ambos nombres: el frontend de CRA setea REACT_APP_SUPABASE_URL,
  // los serverless tradicionalmente leen SUPABASE_URL. Sin este OR, el cron
  // fallaba con 500 silencioso todos los días (los recordatorios no salían).
  const supabaseUrl    = process.env.SUPABASE_URL || process.env.REACT_APP_SUPABASE_URL;
  const serviceKey     = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const resendKey      = process.env.RESEND_API_KEY;
  const from           = process.env.RESEND_FROM || 'Vera.ia <postventa@ia-vera.com>';

  if (!supabaseUrl || !serviceKey) {
    return res.status(500).json({ error: 'SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY no configuradas' });
  }
  if (!resendKey) {
    return res.status(500).json({ error: 'RESEND_API_KEY no configurada' });
  }

  // ── Calcular ventana de tiempo ────────────────────────────────────────────────
  const now     = new Date();
  const desde   = new Date(now.getTime() + WINDOW_MIN_HRS * 60 * 60 * 1000).toISOString();
  const hasta   = new Date(now.getTime() + WINDOW_MAX_HRS * 60 * 60 * 1000).toISOString();

  // ── Consultar visitas en la ventana ──────────────────────────────────────────
  const baseUrl = supabaseUrl.replace(/\/$/, '');
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  };

  // Traer agenda con propietario anidado para obtener email
  const agendaUrl =
    `${baseUrl}/rest/v1/agenda_supervisores` +
    `?select=id,titulo,supervisor,fecha_visita,direccion,estado,` +
    `propietario_id,recordatorio_enviado,` +
    `propietarios!propietario_id(nombre_completo,email)` +
    `&fecha_visita=gte.${encodeURIComponent(desde)}` +
    `&fecha_visita=lte.${encodeURIComponent(hasta)}` +
    `&estado=neq.Cancelado` +
    `&recordatorio_enviado=is.false`;   // evitar duplicados

  let visitas = [];
  try {
    const r = await fetch(agendaUrl, { headers });
    if (!r.ok) {
      const err = await r.text();
      // Si la columna recordatorio_enviado no existe aún, reintenta sin ese filtro
      if (err.includes('recordatorio_enviado')) {
        const fallbackUrl = agendaUrl.replace('&recordatorio_enviado=is.false', '');
        const r2 = await fetch(fallbackUrl, { headers });
        visitas = r2.ok ? await r2.json() : [];
      } else {
        return res.status(502).json({ error: 'Error al consultar Supabase', detail: err });
      }
    } else {
      visitas = await r.json();
    }
  } catch (e) {
    return res.status(502).json({ error: 'fallo de red al consultar Supabase', detail: String(e) });
  }

  // ── Enviar recordatorios de visitas ───────────────────────────────────────────
  // Antes había un return prematuro aquí si visitas era 0 — dejaba al path de
  // mantenciones (más abajo) sin ejecutarse. Por eso producción tenía 345
  // recordatorios pendientes y 0 logs en notif_log durante semanas: el path
  // nunca se alcanzaba si el día no tenía visitas técnicas. Bug fix B3.3.d.
  const resultados = [];
  if (!Array.isArray(visitas)) visitas = [];

  for (const visita of visitas) {
    const propietario = visita.propietarios;   // objeto anidado
    const propEmail   = propietario?.email ?? null;
    const propNombre  = propietario?.nombre_completo ?? 'Propietario';

    const fechaVisita = visita.fecha_visita;
    const horaVisita  = fechaVisita
      ? new Date(fechaVisita).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })
      : null;

    // ── Email al propietario ──
    if (propEmail) {
      const emailResult = await enviarEmail({
        from,
        apiKey: resendKey,
        to: propEmail,
        subject: 'Recordatorio de visita mañana · Vera.ia',
        html: templateRecordatorioVisita({
          nombre:     propNombre,
          supervisor: visita.supervisor,
          direccion:  visita.direccion,
          fechaVisita,
          horaVisita,
        }),
      });
      resultados.push({ tipo: 'propietario', visitaId: visita.id, ...emailResult });
    }

    // ── Marcar recordatorio enviado (best-effort) ─────────────────────────────
    try {
      await fetch(
        `${baseUrl}/rest/v1/agenda_supervisores?id=eq.${visita.id}`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ recordatorio_enviado: true }),
        },
      );
    } catch { /* no bloquear */ }
  }

  // ── Sprint 9 + B3.3.c: notificaciones de mantención al cliente ─────────
  // Construimos el adminClient aquí (una sola vez) para que el dispatcher
  // pueda leer notif_config y escribir notif_log respetando RLS por
  // inmobiliaria.
  const { resolveAppUrl } = require('./_lib/app-url');
  const APP_URL = resolveAppUrl();
  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const mantencionResultados = await procesarNotificacionesMantencion({
    baseUrl, headers, appUrl: APP_URL, adminClient,
  });

  const enviadosVisitas     = resultados.filter((r) => r.ok).length;
  const enviadosMantencion  = mantencionResultados.filter((r) => r.ok).length;

  // Sprint 14.7 / Art. 17 GDPR: purgar (anonimizar) clientes con borrado
  // solicitado hace >30 días. Best-effort: si falla no rompe el cron.
  let purgaResultado = { ok: true, anonimizados: 0 };
  try {
    purgaResultado = await purgarClientesBorrado({ adminClient });
  } catch (e) {
    console.error('[cron purga clientes]', e?.message || e);
    purgaResultado = { ok: false, error: e?.message || 'unknown' };
  }

  // ── Sprint 15.29: limpieza diaria de tablas auxiliares ───────────────────
  // magic_link_proxy y rate_limit_ip crecen sin parar si no se purgan.
  // Bucket expirado hace > 24h ya no aporta nada (ni para resolver shorts ni
  // para rate-limit), borramos.
  let housekeeping = { magic_link_proxy: 0, rate_limit_ip: 0 };
  try {
    const { count: mlpDeleted } = await adminClient
      .from('magic_link_proxy')
      .delete({ count: 'exact' })
      .lt('expires_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
    housekeeping.magic_link_proxy = mlpDeleted || 0;
  } catch (e) {
    console.warn('[cron housekeeping magic_link_proxy]', e?.message || e);
  }
  try {
    const { count: rlDeleted } = await adminClient
      .from('rate_limit_ip')
      .delete({ count: 'exact' })
      .lt('updated_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
    housekeeping.rate_limit_ip = rlDeleted || 0;
  } catch (e) {
    console.warn('[cron housekeeping rate_limit_ip]', e?.message || e);
  }

  return res.status(200).json({
    ok: true,
    visitas:     { enviados: enviadosVisitas, total: resultados.length, resultados },
    mantencion:  { enviados: enviadosMantencion, total: mantencionResultados.length, resultados: mantencionResultados },
    gdpr_purga:  purgaResultado,
    housekeeping,
  });
}

// ── Sprint 14.7 / Art. 17 GDPR: anonimización post-grace ─────────────────
// Recorre `clientes` con `borrado_solicitado_at < NOW()-30d` y todavía
// con `anonimizado_at IS NULL`. Para cada uno blanquea la PII reemplazando
// con marcadores estables (ej. nombre = '[BORRADO]'), mantiene la fila
// para no romper FKs en `casos_postventa` ni en `solicitudes_cotizacion`,
// y elimina los magic links residuales.
//
// El borrado es soft + anonimizing: la inmobiliaria conserva el historial
// del caso (necesario para garantías legales 6 años) pero no puede
// re-identificar al titular. Esto cumple Art. 17 RGPD ("derecho al olvido")
// porque los datos ya no son reconducibles a una persona física.
async function purgarClientesBorrado({ adminClient }) {
  const limite = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data: pendientes, error } = await adminClient
    .from('clientes')
    .select('id, borrado_solicitado_at')
    .lt('borrado_solicitado_at', limite)
    .is('anonimizado_at', null);
  if (error) throw error;

  const anonimizados = [];
  for (const c of pendientes || []) {
    const idShort = String(c.id).slice(0, 8);
    const updErr = await adminClient
      .from('clientes')
      .update({
        nombre_completo: '[BORRADO]',
        rut:             `BORRADO-${idShort}`,
        email:           `borrado-${idShort}@anon.local`,
        telefono:        null,
        notas:           null,
        notif_prefs:     null,
        anonimizado_at:  new Date().toISOString(),
      })
      .eq('id', c.id);
    if (!updErr.error) {
      anonimizados.push(c.id);
    } else {
      console.warn('[cron purga clientes] update error', c.id, updErr.error.message);
    }
  }
  return { ok: true, anonimizados: anonimizados.length };
}

// ── Sprint 9 + B3.3.c: notificaciones de mantención al cliente ────────────
//
// Escanea `recordatorios` con `completado=false` y manda email al cliente
// asociado a la vivienda en dos puntos del ciclo:
//   - 7 días antes de fecha_programada → preview
//   - Día de fecha_programada          → alarma
//
// Desde B3.3.c (3 may 2026) usa el helper `sendNotif` con tipo
// `recordatorio_mantencion` del catálogo: respeta notif_config (admin
// puede pausar el tipo o personalizar la plantilla) y deja log en
// notif_log (visible en el tab "Logs de envíos" del admin).
//
// El JOIN cliente↔recordatorio sigue siendo indirecto: recordatorio.
// propietario_id → propietarios.vivienda_id ← clientes.vivienda_id.
// PostgREST no expresa joins many-to-many implícitos, así que lo
// hacemos en dos consultas (recordatorios + propietarios, luego
// clientes y viviendas por vivienda_id IN).

const PRO_DIAS_ANTES = 7;

function isoDateOnly(d) {
  return d.toISOString().slice(0, 10);
}

function fechaProximaTexto(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('es-CL', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
}

async function procesarNotificacionesMantencion({ baseUrl, headers, appUrl, adminClient }) {
  const hoy        = new Date();
  const hoyIso     = isoDateOnly(hoy);
  const previewIso = isoDateOnly(new Date(hoy.getTime() + PRO_DIAS_ANTES * 86400000));

  // Helper para traer recordatorios pendientes con join a tipo + propietario.
  async function fetchRecs(fechaIso, columnaNotificado) {
    const url = `${baseUrl}/rest/v1/recordatorios` +
      `?select=id,fecha_programada,${columnaNotificado},` +
      `mantencion_tipo:mantencion_tipos(id,nombre,descripcion,categoria),` +
      `propietario:propietarios!propietario_id(id,vivienda_id)` +
      `&completado=eq.false` +
      `&fecha_programada=eq.${fechaIso}` +
      `&${columnaNotificado}=is.null`;
    try {
      const r = await fetch(url, { headers });
      if (!r.ok) {
        const err = await r.text();
        if (err.includes(columnaNotificado)) {
          // Columna anti-spam aún no migrada — sin las marcas mandaríamos
          // todos los días el mismo email. Mejor saltar antes que spamear.
          console.warn(`[mantencion-cron] columna ${columnaNotificado} no existe, skip`);
          return [];
        }
        console.error(`[mantencion-cron] fetch ${columnaNotificado}:`, err);
        return [];
      }
      return await r.json();
    } catch (e) {
      console.error(`[mantencion-cron] red ${columnaNotificado}:`, e);
      return [];
    }
  }

  const previews = await fetchRecs(previewIso, 'notificado_preview_at');
  const alarmas  = await fetchRecs(hoyIso,     'notificado_dia_at');

  const todos = [
    ...previews.map(r => ({ ...r, _slot: 'preview' })),
    ...alarmas.map(r => ({ ...r, _slot: 'dia' })),
  ];
  if (todos.length === 0) return [];

  // Lookup cliente y vivienda por vivienda_id (en queries batch).
  const viviendaIds = [...new Set(todos.map(r => r.propietario?.vivienda_id).filter(Boolean))];
  if (viviendaIds.length === 0) return [];

  // 1) Clientes (con email) por vivienda. Excluimos clientes con
  //    procesamiento limitado (Art. 18 GDPR) o en proceso de borrado
  //    (Art. 17): el cron no debe mandarles emails automáticos.
  const clientesUrl = `${baseUrl}/rest/v1/clientes` +
    `?select=id,nombre_completo,email,vivienda_id` +
    `&vivienda_id=in.(${viviendaIds.join(',')})` +
    `&email=not.is.null` +
    `&tratamiento_limitado_at=is.null` +
    `&borrado_solicitado_at=is.null` +
    `&anonimizado_at=is.null`;
  let clientes = [];
  try {
    const r = await fetch(clientesUrl, { headers });
    if (r.ok) clientes = await r.json();
  } catch (e) {
    console.error('[mantencion-cron] red clientes:', e);
    return [];
  }
  const clienteByViv = new Map();
  for (const c of clientes) clienteByViv.set(c.vivienda_id, c);

  // 2) Viviendas (codigo + inmobiliaria_id) — el dispatcher necesita el
  //    inmobiliaria_id para resolver notif_config y aplicar RLS al log.
  const viviendasUrl = `${baseUrl}/rest/v1/viviendas` +
    `?select=id,codigo_vivienda,inmobiliaria_id` +
    `&id=in.(${viviendaIds.join(',')})`;
  let viviendas = [];
  try {
    const r = await fetch(viviendasUrl, { headers });
    if (r.ok) viviendas = await r.json();
  } catch (e) {
    console.error('[mantencion-cron] red viviendas:', e);
    return [];
  }
  const viviendaById = new Map();
  for (const v of viviendas) viviendaById.set(v.id, v);

  const resultados = [];
  for (const rec of todos) {
    const vivId   = rec.propietario?.vivienda_id;
    const cliente = clienteByViv.get(vivId);
    const vivienda = viviendaById.get(vivId);
    if (!cliente?.email)             { resultados.push({ recordatorioId: rec.id, ok: false, skipped: 'sin email cliente' }); continue; }
    if (!vivienda?.inmobiliaria_id)  { resultados.push({ recordatorioId: rec.id, ok: false, skipped: 'sin inmobiliaria' }); continue; }

    const tipo = rec.mantencion_tipo;
    if (!tipo)                        { resultados.push({ recordatorioId: rec.id, ok: false, skipped: 'sin tipo mantencion' }); continue; }

    // Llamamos al dispatcher: sendNotif respeta notif_config, renderiza
    // la plantilla del catálogo, manda con CC extras y graba notif_log.
    const result = await sendNotif(adminClient, {
      inmobiliaria_id:    vivienda.inmobiliaria_id,
      tipo_key:           'recordatorio_mantencion',
      destinatario_email: cliente.email,
      destinatario_id:    cliente.id,
      vars: {
        nombre_cliente:  cliente.nombre_completo || 'propietario',
        codigo_vivienda: vivienda.codigo_vivienda || '',
        mantencion:      tipo.nombre,
        // Para el slot "preview" mostramos la fecha futura; para el slot
        // "dia" mostramos "hoy" textual (más natural en el cuerpo).
        fecha_proxima:   rec._slot === 'dia' ? 'hoy' : fechaProximaTexto(rec.fecha_programada),
        manual_url:      `${appUrl}/cliente/mantenciones`,
      },
    });

    resultados.push({
      tipo: 'mantencion_' + rec._slot,
      recordatorioId: rec.id,
      ok: !!result.ok,
      estado: result.estado,
      razon:  result.razon || result.error || null,
    });

    // Solo marcamos como "ya notificado" si el envío realmente salió.
    // Si fue skipped (admin lo pausó) o fallo, mañana volvemos a intentar.
    if (result.estado === 'enviado') {
      const col = rec._slot === 'dia' ? 'notificado_dia_at' : 'notificado_preview_at';
      try {
        await fetch(
          `${baseUrl}/rest/v1/recordatorios?id=eq.${rec.id}`,
          { method: 'PATCH', headers, body: JSON.stringify({ [col]: new Date().toISOString() }) },
        );
      } catch { /* no bloquear */ }
    }
  }
  return resultados;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

async function enviarEmail({ from, apiKey, to, subject, html }) {
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ from, to, subject, html }),
    });
    const data = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, id: data.id } : { ok: false, error: data };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// (Sprint 9: templateMantencionRecordatorio fue removido en B3.3.c.
//  El render del email de mantención ahora vive en api/_lib/notif-send.js
//  vía la plantilla del catálogo `recordatorio_mantencion`.)

function templateRecordatorioVisita({ nombre, supervisor, direccion, fechaVisita, horaVisita }) {
  const fechaTxt = fechaVisita
    ? new Date(fechaVisita).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })
    : '';
  return `
    <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a18">
      <h2 style="margin:0 0 12px">Hola ${esc(nombre)},</h2>
      <p style="margin:0 0 16px;color:#444">
        Te recordamos que <strong>mañana</strong>${fechaTxt ? ` (${esc(fechaTxt)})` : ''} tienes
        una visita técnica programada de postventa.
      </p>
      <div style="background:#f5f4f0;border-radius:10px;padding:16px;margin:0 0 16px">
        <table style="width:100%;border-collapse:collapse;font-size:13px;color:#333">
          ${horaVisita ? `<tr><td style="padding:4px 0;color:#888;width:110px">Hora</td><td style="padding:4px 0"><strong>${esc(horaVisita)}</strong></td></tr>` : ''}
          ${supervisor ? `<tr><td style="padding:4px 0;color:#888">Técnico</td><td style="padding:4px 0">${esc(supervisor)}</td></tr>` : ''}
          ${direccion ? `<tr><td style="padding:4px 0;color:#888">Dirección</td><td style="padding:4px 0">${esc(direccion)}</td></tr>` : ''}
        </table>
      </div>
      <p style="color:#5f5e5a;font-size:13px">
        Por favor asegúrate de estar disponible en el domicilio a la hora indicada.
        Si necesitas reprogramar, responde este correo a la brevedad.
      </p>
      <p style="color:#888780;font-size:12px;margin-top:24px;border-top:.5px solid #e8e6e0;padding-top:12px">
        Vera.ia · Postventa inmobiliaria
      </p>
    </div>
  `;
}
