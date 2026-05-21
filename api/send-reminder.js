// api/send-reminder.js
// Vercel serverless function. La API key de Resend vive en el servidor.
// Variables de entorno (configurar en Vercel):
//   RESEND_API_KEY   → obligatoria
//   RESEND_FROM      → opcional, default "Vera.ia <postventa@ia-vera.com>"
//
// Dominio ia-vera.com debe estar verificado en Resend (DNS SPF/DKIM/DMARC).
// Hasta verificar, Resend sólo acepta enviar a tu propio correo de registro.

const { createClient } = require('@supabase/supabase-js');
const { applyCors }    = require('./_lib/auth-guard');
const { resolveClientIp, enforceRateLimit } = require('./_lib/rate-limit');

const ALLOWED_TIPOS = new Set([
  'recordatorio_mantencion',
  'confirmacion_solicitud',
  'notificacion_supervisor',
  'recordatorio_visita',
  'notificacion_entrega',
  'notificacion_maestro',
  'lead', // demo solicitada desde landing pública (consolidado de api/lead.js)
]);

export default async function handler(req, res) {
  if (applyCors(req, res)) return;

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'RESEND_API_KEY no configurada' });
  }

  const from = process.env.RESEND_FROM || 'Vera.ia <postventa@ia-vera.com>';

  // Vercel parsea JSON automáticamente si Content-Type es application/json.
  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body || {};

  const { tipo, email, nombre } = body;
  if (!tipo || !ALLOWED_TIPOS.has(tipo)) {
    return res.status(400).json({ error: 'tipo inválido' });
  }

  // ── lead: demo solicitada desde landing pública ───────────────────────
  // Consolidado desde api/lead.js (3 may 2026, B3.3.d) para liberar slot
  // de Vercel Hobby (límite 12 funciones) y abrir espacio para api/auth.js
  // (WebAuthn / Face ID / Touch ID).
  if (tipo === 'lead') {
    // Rate-limit estricto: 3 requests/hora por IP. El form de landing es
    // público sin auth → vulnerable a flood spam al inbox de leads. Si
    // alguien necesita más legítimo, mejor lo escala manualmente.
    const supaUrl = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
    const srk     = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (supaUrl && srk) {
      const rlClient = createClient(supaUrl, srk, { auth: { persistSession: false } });
      const ip = resolveClientIp(req);
      const rl = await enforceRateLimit(rlClient, 'send-reminder-lead', ip, {
        maxRequests: 3, windowSeconds: 3600,
      });
      if (!rl.ok) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        return res.status(429).json({
          error: 'Demasiadas solicitudes. Probá en un rato.',
          retry_after_seconds: rl.retryAfterSeconds,
        });
      }
    }

    const empresa = String(body.empresa || '').trim().slice(0, 200);
    const nombreLead = String(nombre || '').trim().slice(0, 120);
    const emailLead = String(email || '').trim().slice(0, 200);
    if (!nombreLead || !emailLead || !empresa) {
      return res.status(400).json({ error: 'Faltan campos obligatorios' });
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailLead)) {
      return res.status(400).json({ error: 'Email inválido' });
    }
    const to = process.env.LEADS_TO || 'hola@ia-vera.com';
    const html = templateLead({ nombre: nombreLead, email: emailLead, empresa });
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from, to: [to], reply_to: emailLead,
          subject: `Demo solicitada · ${empresa}`,
          html,
        }),
      });
      if (!r.ok) {
        const txt = await r.text();
        return res.status(502).json({ error: 'Resend error', detail: txt });
      }
      return res.status(200).json({ ok: true });
    } catch (e) {
      return res.status(500).json({ error: e?.message || 'Error desconocido' });
    }
  }

  // Resto de tipos: requieren email + nombre.
  if (!email || !nombre) {
    return res.status(400).json({ error: 'email y nombre son obligatorios' });
  }

  let subject;
  let html;

  if (tipo === 'recordatorio_mantencion') {
    const { categoria, nombreMantencion, mes } = body;
    if (!nombreMantencion) {
      return res.status(400).json({ error: 'nombreMantencion es obligatorio' });
    }
    subject = `Recordatorio de mantención: ${nombreMantencion}`;
    html = templateRecordatorio({ nombre, categoria, nombreMantencion, mes });
  } else if (tipo === 'confirmacion_solicitud') {
    const { casoId, descripcion } = body;
    subject = 'Recibimos tu solicitud · Vera.ia';
    html = templateConfirmacion({ nombre, casoId, descripcion });
  } else if (tipo === 'notificacion_supervisor') {
    const {
      casoId, propietario, direccion, partida, descripcion,
      fechaVisita, prioridad,
    } = body;
    if (!propietario) {
      return res.status(400).json({ error: 'propietario es obligatorio' });
    }
    subject = `Nuevo caso asignado: ${propietario}${partida ? ` · ${partida}` : ''}`;
    html = templateSupervisor({
      nombre, casoId, propietario, direccion, partida,
      descripcion, fechaVisita, prioridad,
    });
  } else if (tipo === 'recordatorio_visita') {
    const { supervisor, direccion, fechaVisita, horaVisita } = body;
    subject = `Recordatorio de visita mañana · Vera.ia`;
    html = templateRecordatorioVisita({ nombre, supervisor, direccion, fechaVisita, horaVisita });
  } else if (tipo === 'notificacion_entrega') {
    const { folio, supervisor, direccion, fechaEntrega } = body;
    subject = `Tu reparación está lista — coordina la entrega · Vera.ia`;
    html = templateEntrega({ nombre, folio, supervisor, direccion, fechaEntrega });
  } else {
    // notificacion_maestro
    const { otNumero, procedimiento, materiales, plazo, vivienda, proyecto, supervisor } = body;
    if (!otNumero) {
      return res.status(400).json({ error: 'otNumero es obligatorio' });
    }
    subject = `Nueva OT asignada: ${otNumero} · Vera.ia`;
    html = templateMaestro({ nombre, otNumero, procedimiento, materiales, plazo, vivienda, proyecto, supervisor });
  }

  try {
    const upstream = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ from, to: email, subject, html }),
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return res
        .status(upstream.status)
        .json({ error: 'Resend rechazó el envío', detail: data });
    }
    return res.status(200).json({ ok: true, id: data.id });
  } catch (err) {
    return res.status(502).json({ error: 'fallo al contactar Resend', detail: String(err) });
  }
}

function safeParse(s) {
  try { return JSON.parse(s); } catch { return {}; }
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function templateRecordatorio({ nombre, categoria, nombreMantencion, mes }) {
  const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  const mesTxt = Number.isInteger(mes) && mes >= 1 && mes <= 12 ? MESES[mes - 1] : '';
  return `
    <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a18">
      <h2 style="margin:0 0 12px">Hola ${esc(nombre)},</h2>
      <p style="margin:0 0 12px;color:#444">
        Te recordamos que ${mesTxt ? `en <strong>${esc(mesTxt)}</strong> ` : ''}corresponde realizar
        la siguiente mantención preventiva en tu vivienda:
      </p>
      <div style="background:#f5f4f0;border-radius:10px;padding:16px;margin:16px 0">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#888;margin-bottom:4px">
          ${esc(categoria || 'Mantención')}
        </div>
        <strong style="font-size:16px">${esc(nombreMantencion)}</strong>
      </div>
      <p style="color:#5f5e5a;font-size:13px">
        Mantener tu vivienda en buenas condiciones protege tu inversión y previene
        problemas mayores. Si necesitas recomendación de un técnico, responde este correo.
      </p>
      <p style="color:#888780;font-size:12px;margin-top:24px;border-top:.5px solid #e8e6e0;padding-top:12px">
        Vera.ia · Postventa inmobiliaria
      </p>
    </div>
  `;
}

function templateSupervisor({
  nombre, casoId, propietario, direccion, partida,
  descripcion, fechaVisita, prioridad,
}) {
  const prioColor = prioridad === 'Alta' ? '#c0392b'
                  : prioridad === 'Media' ? '#a16207' : '#3a6e10';
  return `
    <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a18">
      <h2 style="margin:0 0 12px">Hola ${esc(nombre)},</h2>
      <p style="margin:0 0 16px;color:#444">
        Se te asignó un nuevo caso de postventa. Detalles abajo.
      </p>
      <div style="background:#f5f4f0;border-radius:10px;padding:16px;margin:0 0 16px">
        <table style="width:100%;border-collapse:collapse;font-size:13px;color:#333">
          <tr><td style="padding:4px 0;color:#888;width:110px">Propietario</td><td style="padding:4px 0"><strong>${esc(propietario)}</strong></td></tr>
          ${direccion ? `<tr><td style="padding:4px 0;color:#888">Dirección</td><td style="padding:4px 0">${esc(direccion)}</td></tr>` : ''}
          ${partida ? `<tr><td style="padding:4px 0;color:#888">Partida</td><td style="padding:4px 0">${esc(partida)}</td></tr>` : ''}
          ${fechaVisita ? `<tr><td style="padding:4px 0;color:#888">Visita</td><td style="padding:4px 0"><strong>${esc(fechaVisita)}</strong></td></tr>` : ''}
          ${prioridad ? `<tr><td style="padding:4px 0;color:#888">Prioridad</td><td style="padding:4px 0"><span style="color:${prioColor};font-weight:600">${esc(prioridad)}</span></td></tr>` : ''}
          ${casoId ? `<tr><td style="padding:4px 0;color:#888">Caso</td><td style="padding:4px 0;font-family:monospace;font-size:11px;color:#666">${esc(casoId)}</td></tr>` : ''}
        </table>
      </div>
      ${descripcion ? `
        <div style="font-size:12px;color:#666;margin-bottom:16px">
          <div style="text-transform:uppercase;letter-spacing:.05em;font-size:10px;color:#888;margin-bottom:4px">Descripción del propietario</div>
          <div style="background:#fff;border:.5px solid #e8e6e0;border-radius:8px;padding:10px 12px;line-height:1.5">${esc(descripcion)}</div>
        </div>
      ` : ''}
      <p style="color:#5f5e5a;font-size:13px">
        Revisa el caso en tu agenda y confirma la visita con el propietario si
        corresponde.
      </p>
      <p style="color:#888780;font-size:12px;margin-top:24px;border-top:.5px solid #e8e6e0;padding-top:12px">
        Vera.ia · Sistema de gestión postventa
      </p>
    </div>
  `;
}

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

function templateEntrega({ nombre, folio, supervisor, direccion, fechaEntrega }) {
  const fechaTxt = fechaEntrega
    ? new Date(fechaEntrega).toLocaleString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
    : '';
  return `
    <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a18">
      <h2 style="margin:0 0 12px">Hola ${esc(nombre)},</h2>
      <p style="margin:0 0 16px;color:#444">
        La reparación de tu vivienda ha sido completada y aprobada por nuestro equipo de calidad.
        Te escribimos para coordinar la entrega formal.
      </p>
      <div style="background:#f5f4f0;border-radius:10px;padding:16px;margin:0 0 16px">
        <table style="width:100%;border-collapse:collapse;font-size:13px;color:#333">
          ${folio ? `<tr><td style="padding:4px 0;color:#888;width:110px">Caso</td><td style="padding:4px 0;font-weight:600">${esc(folio)}</td></tr>` : ''}
          ${direccion ? `<tr><td style="padding:4px 0;color:#888">Dirección</td><td style="padding:4px 0">${esc(direccion)}</td></tr>` : ''}
          ${supervisor ? `<tr><td style="padding:4px 0;color:#888">Supervisor</td><td style="padding:4px 0">${esc(supervisor)}</td></tr>` : ''}
          ${fechaTxt ? `<tr><td style="padding:4px 0;color:#888">Fecha entrega</td><td style="padding:4px 0"><strong>${esc(fechaTxt)}</strong></td></tr>` : ''}
        </table>
      </div>
      <p style="color:#5f5e5a;font-size:13px">
        Por favor confirma tu disponibilidad respondiendo este correo. Si necesitas
        cambiar la fecha, contáctanos a la brevedad.
      </p>
      <p style="color:#888780;font-size:12px;margin-top:24px;border-top:.5px solid #e8e6e0;padding-top:12px">
        Vera.ia · Postventa inmobiliaria
      </p>
    </div>
  `;
}

function templateMaestro({ nombre, otNumero, procedimiento, materiales, plazo, vivienda, proyecto, supervisor }) {
  const matList = materiales
    ? materiales.split(' · ').map(m => `<li style="font-size:12px;color:#444;margin-bottom:3px">• ${esc(m)}</li>`).join('')
    : '';
  return `
    <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a18">
      <h2 style="margin:0 0 12px">Hola ${esc(nombre)},</h2>
      <p style="margin:0 0 16px;color:#444">
        Se te asignó una nueva Orden de Trabajo. Ingresa a la app para revisar los detalles e iniciar la ejecución.
      </p>
      <div style="background:#f5f4f0;border-radius:10px;padding:16px;margin:0 0 16px">
        <div style="font-size:13px;font-weight:800;color:#e85d04;letter-spacing:.03em;margin-bottom:10px">${esc(otNumero)}</div>
        <table style="width:100%;border-collapse:collapse;font-size:13px;color:#333">
          ${procedimiento ? `<tr><td style="padding:4px 0;color:#888;width:110px">Procedimiento</td><td style="padding:4px 0;font-weight:600">${esc(procedimiento)}</td></tr>` : ''}
          ${vivienda ? `<tr><td style="padding:4px 0;color:#888">Vivienda</td><td style="padding:4px 0">${esc(vivienda)}${proyecto ? ' · ' + esc(proyecto) : ''}</td></tr>` : ''}
          ${supervisor ? `<tr><td style="padding:4px 0;color:#888">Supervisor</td><td style="padding:4px 0">${esc(supervisor)}</td></tr>` : ''}
          ${plazo ? `<tr><td style="padding:4px 0;color:#888">Plazo estimado</td><td style="padding:4px 0">${esc(String(plazo))} días</td></tr>` : ''}
        </table>
        ${matList ? `<div style="margin-top:10px"><div style="font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:#888;margin-bottom:6px">Materiales</div><ul style="margin:0;padding:0;list-style:none">${matList}</ul></div>` : ''}
      </div>
      <p style="color:#5f5e5a;font-size:13px">
        Ingresa a la app en <a href="https://ia-vera.com" style="color:#e85d04">ia-vera.com</a>, ve a
        <strong>Mis OTs</strong> y haz clic en <strong>Iniciar ejecución</strong> cuando estés listo para comenzar.
      </p>
      <p style="color:#888780;font-size:12px;margin-top:24px;border-top:.5px solid #e8e6e0;padding-top:12px">
        Vera.ia · Sistema de gestión postventa
      </p>
    </div>
  `;
}

function templateLead({ nombre, email, empresa }) {
  return `
    <div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1A1814;">
      <div style="font-size:12px;font-weight:600;color:#FF6428;text-transform:uppercase;letter-spacing:.08em;">
        Nueva solicitud de demo
      </div>
      <div style="font-size:20px;font-weight:700;margin:6px 0 20px;">${esc(empresa)}</div>
      <table style="width:100%;font-size:14px;border-collapse:collapse;">
        <tr><td style="padding:6px 0;color:#6B6560;">Nombre</td><td style="padding:6px 0;font-weight:600;">${esc(nombre)}</td></tr>
        <tr><td style="padding:6px 0;color:#6B6560;">Email</td><td style="padding:6px 0;"><a href="mailto:${esc(email)}" style="color:#FF6428;text-decoration:none;">${esc(email)}</a></td></tr>
        <tr><td style="padding:6px 0;color:#6B6560;">Inmobiliaria</td><td style="padding:6px 0;">${esc(empresa)}</td></tr>
      </table>
      <div style="margin-top:20px;padding-top:16px;border-top:1px solid #eee;font-size:11px;color:#9a9691;">
        Enviado desde https://ia-vera.com
      </div>
    </div>
  `;
}

function templateConfirmacion({ nombre, casoId, descripcion }) {
  return `
    <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a18">
      <h2 style="margin:0 0 12px">Hola ${esc(nombre)},</h2>
      <p style="margin:0 0 12px;color:#444">
        Recibimos tu solicitud y ya está en nuestra bandeja. Un supervisor la revisará
        y coordinará la visita o respuesta correspondiente.
      </p>
      ${casoId ? `<p style="font-size:12px;color:#888">N° de caso: <strong>${esc(casoId)}</strong></p>` : ''}
      ${descripcion ? `
        <div style="background:#f5f4f0;border-radius:10px;padding:16px;margin:16px 0;color:#444;font-size:13px">
          ${esc(descripcion)}
        </div>
      ` : ''}
      <p style="color:#5f5e5a;font-size:13px">
        Te avisaremos por este mismo correo cuando haya novedades. Si necesitas agregar
        información, responde este mensaje.
      </p>
      <p style="color:#888780;font-size:12px;margin-top:24px;border-top:.5px solid #e8e6e0;padding-top:12px">
        Vera.ia · Postventa inmobiliaria
      </p>
    </div>
  `;
}
