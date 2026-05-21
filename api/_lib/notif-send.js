// api/_lib/notif-send.js
// Helper compartido para envío de notificaciones del catálogo (B3.3.b).
//
// Lee `notif_config` de la inmobiliaria, respeta on/off + canales +
// plantilla custom + CC extras. Loguea CADA intento en `notif_log`
// (incluyendo skipped/fallo), para que el tab Logs muestre la traza
// completa.
//
// Requiere recibir un `adminClient` ya creado con SERVICE_ROLE_KEY (el
// caller del endpoint serverless lo construye y lo pasa). Así reusamos
// la misma instancia y no creamos múltiples clients por request.

const { NOTIF_TIPOS } = require('./notif-tipos');
const webpush         = require('web-push');

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const RESEND_FROM    = process.env.RESEND_FROM || 'Vera.ia <postventa@ia-vera.com>';

// VAPID config para Web Push (PWA notifications). Si no está seteado, push
// se salta silenciosamente y solo se manda el email.
const VAPID_PUBLIC  = process.env.VAPID_PUBLIC_KEY  || process.env.REACT_APP_VAPID_PUBLIC_KEY;
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY;
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:hola@ia-vera.com';
let webpushReady = false;
if (VAPID_PUBLIC && VAPID_PRIVATE) {
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);
    webpushReady = true;
  } catch (e) { console.warn('[notif-send] VAPID setup error:', e?.message); }
}

// Tipos que tienen impacto crítico — la notif se muestra con
// requireInteraction y vibración más larga en el dispositivo.
const TIPOS_CRITICOS = new Set(['caso_critico_nuevo', 'qc_rechazado']);

// Reemplaza {variable} en `texto` con vars[variable]. Si la variable no
// está en `vars`, deja el placeholder vacío (no muestra `[var]` como en
// el preview del frontend, porque aquí los datos son reales).
function applyVars(texto, vars = {}) {
  if (!texto) return '';
  return texto.replace(/\{(\w+)\}/g, (_, k) =>
    vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''
  );
}

// Render del cuerpo markdown-lite a HTML rico (negrita, listas, saltos).
// Inline styles (los clientes de email no soportan <style> reliably).
function renderCuerpo(texto) {
  if (!texto) return '';
  const escapado = texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const conBold = escapado.replace(/\*\*([^*]+)\*\*/g, '<strong style="color:#1a1814;">$1</strong>');
  const lineas = conBold.split('\n');
  const out = [];
  let enLista = false;
  for (const linea of lineas) {
    const m = linea.match(/^- (.+)$/);
    if (m) {
      if (!enLista) { out.push('<ul style="margin:10px 0; padding-left:22px; color:#3a3530;">'); enLista = true; }
      out.push(`<li style="margin:4px 0; line-height:1.5;">${m[1]}</li>`);
    } else {
      if (enLista) { out.push('</ul>'); enLista = false; }
      out.push(linea
        ? `<p style="margin:10px 0; line-height:1.6;">${linea}</p>`
        : '<div style="height:8px;"></div>');
    }
  }
  if (enLista) out.push('</ul>');
  return out.join('\n');
}

// Plantilla maestra del email: header naranja con logo Vera + body con
// el contenido renderizado + footer pequeño. Mobile-friendly con
// max-width responsive y tipografía system-ui.
//
// Estructura usando tablas porque los clientes de email (Gmail,
// Outlook, Apple Mail) no soportan flexbox confiable.
function bodyToHtml(texto, opts = {}) {
  const cuerpoHtml = renderCuerpo(texto);
  const { resolveAppUrl } = require('./app-url');
  const APP_URL    = resolveAppUrl();
  // Branding por inmobiliaria: si la inm tiene logo_url configurado en
  // `inmobiliarias.config.branding.logo_url`, lo usamos. Si no, fallback
  // al isotipo de Vera. El nombre/marca del header refleja la
  // inmobiliaria piloto, no Vera, para que el cliente final sienta que
  // el email viene de su inmobiliaria.
  const logoUrl    = opts.logoUrl    || `${APP_URL}/vera.png`;
  const nombreInm  = opts.nombreInm  || 'Vera.ia';
  const tagline    = opts.nombreInm  ? 'Postventa · Vera.ia' : 'Postventa inmobiliaria con IA';
  const colorMain  = opts.colorMain  || '#FF6428';
  const ano        = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${nombreInm}</title>
</head>
<body style="margin:0; padding:0; background:#f5f4f0; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f5f4f0; padding:24px 12px;">
  <tr>
    <td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="max-width:560px; width:100%; background:#ffffff; border-radius:14px; overflow:hidden; box-shadow:0 2px 12px rgba(0,0,0,0.04);">
        <!-- Header con branding de la inmobiliaria -->
        <tr>
          <td style="padding:20px 28px; background:${colorMain};">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td valign="middle" style="vertical-align:middle;">
                  <img src="${logoUrl}" width="40" height="40" alt="" style="display:block; border-radius:8px; background:#fff; padding:2px;" />
                </td>
                <td valign="middle" style="vertical-align:middle; padding-left:12px;">
                  <div style="color:#fff; font-weight:800; font-size:18px; letter-spacing:-0.02em;">${nombreInm}</div>
                  <div style="color:rgba(255,255,255,0.85); font-size:11px; font-weight:500; margin-top:1px;">${tagline}</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="padding:24px 28px 8px; color:#1a1814; font-size:14px; line-height:1.6;">
            ${cuerpoHtml}
          </td>
        </tr>
        <!-- Footer -->
        <tr>
          <td style="padding:18px 28px 24px; border-top:1px solid #efece6;">
            <p style="margin:0 0 6px; font-size:11.5px; color:#6b6863; line-height:1.55;">
              Recibís este email porque tienes un caso o mantención activa con
              <a href="${APP_URL}" style="color:#FF6428; text-decoration:none; font-weight:600;">Vera.ia</a>.
            </p>
            <p style="margin:0; font-size:10.5px; color:#94928d;">
              © ${ano} Vera.ia · Si tienes dudas, responde este email.
            </p>
          </td>
        </tr>
      </table>
      <p style="font-size:10px; color:#94928d; margin:12px 0 0;">
        ia-vera.com
      </p>
    </td>
  </tr>
</table>
</body>
</html>`;
}

// Inserta una fila en notif_log. Best-effort: si falla, lo loguea en
// console pero no propaga el error (no queremos que un fallo de log
// rompa la operación principal del caller).
async function logIntento(adminClient, fila) {
  try {
    await adminClient.from('notif_log').insert(fila);
  } catch (e) {
    console.error('[notif-send] log insert error:', e?.message || e);
  }
}

/**
 * Envía una notificación del catálogo respetando notif_config.
 *
 * @param {SupabaseClient} adminClient  Client con SERVICE_ROLE_KEY.
 * @param {object}  opts
 * @param {string}  opts.inmobiliaria_id   UUID de la inmobiliaria.
 * @param {string}  opts.tipo_key          Una de las keys de NOTIF_TIPOS.
 * @param {string}  opts.destinatario_email Email del destinatario principal.
 * @param {string} [opts.destinatario_id]  UUID del destinatario (propietario/ejecutivo) — opcional, solo para trazabilidad.
 * @param {string} [opts.caso_id]          UUID del caso relacionado — opcional.
 * @param {object}  opts.vars              Mapa de variables para sustituir en la plantilla.
 *
 * @returns { ok: boolean, estado: 'enviado'|'pendiente'|'fallo'|'skipped', razon?: string, error?: string }
 */
async function sendNotif(adminClient, opts) {
  const {
    inmobiliaria_id,
    tipo_key,
    destinatario_email,
    destinatario_id,
    caso_id,
    vars = {},
  } = opts || {};

  // Validaciones básicas
  if (!inmobiliaria_id) return { ok: false, estado: 'skipped', razon: 'sin inmobiliaria_id' };
  if (!tipo_key)        return { ok: false, estado: 'skipped', razon: 'sin tipo_key' };
  const tipoDefault = NOTIF_TIPOS[tipo_key];
  if (!tipoDefault)     return { ok: false, estado: 'skipped', razon: `tipo desconocido: ${tipo_key}` };
  if (!destinatario_email) return { ok: false, estado: 'skipped', razon: 'sin email destinatario' };

  // 1. Cargar config de la inmobiliaria para este tipo (puede no existir
  //    → usamos defaults del catálogo).
  let cfg = null;
  try {
    const { data } = await adminClient
      .from('notif_config')
      .select('activo, canales, destinatarios_extra, plantilla_asunto, plantilla_cuerpo')
      .eq('inmobiliaria_id', inmobiliaria_id)
      .eq('tipo_key', tipo_key)
      .maybeSingle();
    cfg = data;
  } catch (_) { /* sin config → defaults */ }

  const activo  = cfg?.activo ?? true;
  const canales = cfg?.canales ?? { email: true, inapp: true };
  const ccs     = Array.isArray(cfg?.destinatarios_extra) ? cfg.destinatarios_extra : [];
  const asunto  = cfg?.plantilla_asunto ?? tipoDefault.plantilla_asunto;
  const cuerpo  = cfg?.plantilla_cuerpo ?? tipoDefault.plantilla_cuerpo;

  // 1.b Cargar prefs del cliente (si destinatario es un cliente del portal).
  // Lo hacemos UNA sola vez aquí y reusamos para email/push/inapp más abajo.
  // Default opt-in: si el cliente no tocó nunca sus prefs, todos los canales
  // están on. Solo entran a "off" si el usuario hizo opt-out explícito desde
  // la UI de notificaciones.
  let cliente = null;
  let prefsCliente = null;
  if (destinatario_email) {
    try {
      const { data } = await adminClient
        .from('clientes')
        .select('id, notif_prefs')
        .eq('email', destinatario_email)
        .maybeSingle();
      if (data) {
        cliente = data;
        prefsCliente = data.notif_prefs?.[tipo_key] || null;
      }
    } catch (_) { /* sin prefs → defaults */ }
  }
  // Helper local: ¿está autorizado este canal? Combina la config del admin
  // (notif_config) con las prefs del cliente (clientes.notif_prefs). Si
  // cualquiera dice off, el canal queda off.
  function canalAutorizado(canal) {
    if (canales?.[canal] === false) return false;
    if (prefsCliente && prefsCliente[canal] === false) return false;
    return true;
  }

  // 2. Si está pausado o no tiene canal email → no mandamos. No
  //    grabamos en log para evitar ruido (sería un evento "no
  //    relevante" que no aporta trazabilidad).
  if (!activo) return { ok: false, estado: 'skipped', razon: 'tipo pausado por config' };
  // Si el cliente hizo opt-out de TODOS los canales → skip total.
  if (prefsCliente && !canalAutorizado('email') && !canalAutorizado('push') && !canalAutorizado('inapp')) {
    return { ok: false, estado: 'skipped', razon: 'cliente opt-out total' };
  }
  // Email queda sujeto a canalAutorizado('email'); el flujo de email se saltea
  // si está off, y el código sigue para que push/inapp puedan ejecutarse.

  // 3. Resolver branding de la inmobiliaria (logo + nombre + color
  // primario) para personalizar el header del email y el FROM. Si no
  // está configurado, fallback a Vera.ia genérico.
  let brandingInm = null;
  try {
    const { data } = await adminClient
      .from('inmobiliarias')
      .select('nombre_empresa, config')
      .eq('id', inmobiliaria_id)
      .maybeSingle();
    if (data) {
      brandingInm = {
        nombre:    data.nombre_empresa,
        logoUrl:   data.config?.branding?.logo_url || null,
        colorMain: data.config?.branding?.color_primario || null,
      };
    }
  } catch (_) { /* fallback a default */ }

  // 4. Renderizar
  const asuntoFinal = applyVars(asunto, vars).trim();
  const cuerpoTexto = applyVars(cuerpo, vars);
  const cuerpoHtml  = bodyToHtml(cuerpoTexto, {
    nombreInm: brandingInm?.nombre,
    logoUrl:   brandingInm?.logoUrl,
    colorMain: brandingInm?.colorMain,
  });

  // FROM personalizado: "<Inmobiliaria> - Postventa <postventa@ia-vera.com>"
  // Mantenemos el dominio ia-vera.com para no romper SPF/DKIM (Resend
  // verifica solo nuestro dominio). El display name viene de la inm.
  // NOTA: usamos "-" en vez de "·" (middle dot Unicode) porque algunos
  // spam filters de Gmail/Outlook penalizan caracteres no-ASCII en el
  // display name del FROM.
  //
  // Algunos tipos (ej. 'invitacion_ejecutivo') definen `from_override` en el
  // catálogo NOTIF_TIPOS: para esos no usamos el FROM dinámico de la inm
  // porque el destinatario es interno del equipo, no un cliente final, y
  // queremos que se vea claramente que viene de Vera (mejor deliverability
  // a iCloud/Outlook que un display name largo + acentos).
  const fromEmailAddr = RESEND_FROM.match(/<([^>]+)>/)?.[1] || 'postventa@ia-vera.com';
  const fromAddr = tipoDefault.from_override
    ? tipoDefault.from_override
    : (brandingInm?.nombre
        ? `${brandingInm.nombre} - Postventa <${fromEmailAddr}>`
        : RESEND_FROM);
  // Reply-To al email de contacto del Encargado (Vera) para que el
  // destinatario pueda responder y la conversación quede en un canal
  // monitoreado, no en la cuenta de la inmobiliaria.
  const replyToAddr = 'contacto@ia-vera.com';

  // 5. EMAIL — solo si está autorizado por config admin Y prefs cliente.
  let emailEstado = 'skipped';
  let emailError  = null;
  if (canalAutorizado('email')) {
    if (!RESEND_API_KEY) {
      emailEstado = 'pendiente';
      emailError  = 'RESEND_API_KEY no configurada en el servidor';
    } else {
      emailEstado = 'enviado';
      try {
        const r = await fetch('https://api.resend.com/emails', {
          method:  'POST',
          headers: {
            'Authorization': `Bearer ${RESEND_API_KEY}`,
            'Content-Type':  'application/json',
          },
          body: JSON.stringify({
            from:     fromAddr,
            to:       [destinatario_email],
            cc:       ccs.length > 0 ? ccs : undefined,
            reply_to: replyToAddr,
            subject:  asuntoFinal,
            html:     cuerpoHtml,
            text:     cuerpoTexto,
          }),
        });
        if (!r.ok) {
          emailEstado = 'fallo';
          const detail = await r.text().catch(() => '');
          emailError  = (detail || `HTTP ${r.status}`).slice(0, 500);
        }
      } catch (e) {
        emailEstado = 'fallo';
        emailError  = (e?.message || 'Error desconocido').slice(0, 500);
      }
    }
    await logIntento(adminClient, {
      inmobiliaria_id, tipo_key,
      destinatario_email, destinatario_id, caso_id,
      canal: 'email',
      asunto: asuntoFinal,
      cuerpo: cuerpoTexto,
      estado: emailEstado,
      error:  emailError,
    });
  }

  // 6. IN-APP — insertar en notif_cliente para la campana del portal.
  //    Solo si el destinatario es un cliente conocido y no hizo opt-out
  //    del canal inapp.
  if (cliente?.id && canalAutorizado('inapp')) {
    try {
      await adminClient.from('notif_cliente').insert({
        cliente_id: cliente.id,
        tipo_key,
        titulo:  asuntoFinal,
        mensaje: cuerpoTexto.replace(/\*\*/g, '').slice(0, 2000),
        link:    caso_id ? `/cliente/casos/${caso_id}` : null,
        caso_id: caso_id || null,
      });
    } catch (e) {
      console.warn('[notif_cliente insert]', e?.message);
    }
  }

  // 7. PUSH (Web Push PWA) — solo si está autorizado y webpush está
  //    inicializado. Busca subs por user_id (admin/gerencia/maestro/
  //    supervisor) Y por cliente_id (propietario logeado en /cliente).
  if (webpushReady && canalAutorizado('push')) {
    try {
      await enviarPushASuscripciones(adminClient, {
        destinatario_id,
        cliente_id_pre: cliente?.id || null,
        inmobiliaria_id,
        tipo_key,
        caso_id,
        asunto: asuntoFinal,
        cuerpoTexto,
      });
    } catch (e) {
      console.warn('[push]', e?.message || e);
    }
  }

  // Resultado: el "ok" final refleja el resultado del email (que es el
  // canal primario). Si email fue skip por opt-out, devolvemos ok=true
  // estado=skipped razon explicita.
  if (emailEstado === 'skipped') {
    return { ok: false, estado: 'skipped', razon: 'cliente opt-out email' };
  }
  return { ok: emailEstado === 'enviado', estado: emailEstado, error: emailError };
}

// ── Push notifications (Web Push) ───────────────────────────────────────
// Lee push_subscriptions activas del destinatario y envía la notif a
// cada dispositivo. Si una suscripción ya no es válida (410/404), la
// marca inactiva. Loguea cada intento en notif_log con canal='inapp'.
async function enviarPushASuscripciones(adminClient, opts) {
  const { destinatario_id, cliente_id_pre, inmobiliaria_id, tipo_key, caso_id, asunto, cuerpoTexto } = opts;

  // El cliente_id ya viene resuelto desde sendNotif (lo cargó al inicio
  // junto con prefs). Evitamos doble query.
  const cliente_id = cliente_id_pre || null;

  let q = adminClient
    .from('push_subscriptions')
    .select('id, endpoint, p256dh_key, auth_key')
    .eq('activo', true);
  if (destinatario_id && cliente_id) {
    q = q.or(`user_id.eq.${destinatario_id},cliente_id.eq.${cliente_id}`);
  } else if (cliente_id) {
    q = q.eq('cliente_id', cliente_id);
  } else if (destinatario_id) {
    q = q.eq('user_id', destinatario_id);
  } else {
    return; // ningún identificador
  }
  const { data: subs } = await q;

  if (!subs || subs.length === 0) return;

  const payload = JSON.stringify({
    title:   asunto,
    body:    (cuerpoTexto || '').replace(/\*\*/g, '').slice(0, 240),
    url:     caso_id ? `/admin/casos/${caso_id}` : '/',
    tag:     `vera-${tipo_key}-${caso_id || 'gen'}`,
    critico: TIPOS_CRITICOS.has(tipo_key),
  });

  for (const s of subs) {
    let estado = 'enviado';
    let err    = null;
    try {
      await webpush.sendNotification({
        endpoint: s.endpoint,
        keys:     { p256dh: s.p256dh_key, auth: s.auth_key },
      }, payload);
    } catch (e) {
      estado = 'fallo';
      err    = (e?.body || e?.message || 'push error').toString().slice(0, 500);
      // 410 Gone / 404 Not Found = endpoint inválido → marcar inactivo.
      if (e?.statusCode === 410 || e?.statusCode === 404) {
        await adminClient.from('push_subscriptions')
          .update({ activo: false }).eq('id', s.id);
      }
    }
    await logIntento(adminClient, {
      inmobiliaria_id, tipo_key,
      destinatario_email: null,
      destinatario_id,
      caso_id,
      canal: 'inapp',
      asunto,
      cuerpo: cuerpoTexto,
      estado,
      error: err,
    });
    // Marcar última usada en éxito
    if (estado === 'enviado') {
      await adminClient.from('push_subscriptions')
        .update({ ultima_usada: new Date().toISOString() })
        .eq('id', s.id);
    }
  }
}

module.exports = { sendNotif, applyVars };
