// api/cliente/auth.js — Vercel Serverless Function (PR 1, consolidado en PR 3)
//
// Endpoint dual del flujo de magic link. Combina solicitar-link.js +
// verificar-token.js en un solo archivo para no exceder el límite de 12
// funciones del plan Hobby.
//
// POST /api/cliente/auth
//   Body { action: 'solicitar', rut }
//     → genera magic link y lo manda por email. Response 200 { ok: true }
//   Body { action: 'verificar', token }
//     → consume el magic link y devuelve sesión JWT. Response 200
//       { sessionToken, cliente, expiresInSeconds }

const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');
const { limpiarRut, validarRut, posiblesFormatosRut } = require('../_lib/rut');
const { sign } = require('../_lib/cliente-jwt');

const { resolveAppUrl } = require('../_lib/app-url');

const SUPABASE_URL     = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const RESEND_API_KEY   = process.env.RESEND_API_KEY;
const RESEND_FROM      = process.env.RESEND_FROM || 'Vera.ia <postventa@ia-vera.com>';
const APP_URL          = resolveAppUrl();

const TOKEN_TTL_MIN     = 15;
const RATE_LIMIT_PER_HR = 5;
const SESSION_TTL_DAYS  = 30;

function getClientIp(req) {
  return (
    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    req.headers['x-real-ip'] ||
    req.socket?.remoteAddress ||
    null
  );
}

function readBody(req) {
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body || {};
}

function adminClient() {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function templateMagicLink({ nombre, link, ttlMin }) {
  const safe = (s) => String(s ?? '').replace(/[<>&"]/g, c => (
    { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]
  ));
  return `
    <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a18">
      <h2 style="margin:0 0 12px;font-size:18px">Hola ${safe(nombre)},</h2>
      <p style="margin:0 0 16px;color:#444;line-height:1.6">
        Recibiste este correo porque solicitaste ingresar a tu portal de
        postventa en <strong>Vera.ia</strong>. Haz clic en el botón para entrar:
      </p>
      <p style="text-align:center;margin:24px 0">
        <a href="${link}"
           style="display:inline-block;padding:12px 24px;background:#FF6428;
                  color:#fff;text-decoration:none;border-radius:8px;
                  font-weight:600;font-size:14px">
          Entrar a mi portal
        </a>
      </p>
      <p style="color:#5f5e5a;font-size:12px;line-height:1.6">
        Este enlace es válido por <strong>${ttlMin} minutos</strong> y solo
        se puede usar una vez. Si no solicitaste este acceso, simplemente
        ignora este correo.
      </p>
      <p style="color:#888780;font-size:11px;margin-top:24px;
                border-top:.5px solid #e8e6e0;padding-top:12px;line-height:1.5;
                word-break:break-all">
        Si el botón no funciona, copia y pega este enlace en tu navegador:<br/>
        <span style="color:#666">${safe(link)}</span>
      </p>
      <p style="color:#888780;font-size:12px;margin-top:24px">
        Vera.ia · Postventa inmobiliaria
      </p>
    </div>
  `;
}

async function solicitar(req, res, body) {
  if (!SERVICE_ROLE_KEY || !RESEND_API_KEY) {
    return res.status(500).json({ error: 'Server misconfigured' });
  }
  const { rut } = body;
  if (!rut || !validarRut(rut)) {
    return res.status(400).json({ error: 'RUT inválido' });
  }
  const rutLimpio = limpiarRut(rut);
  const admin = adminClient();
  const formatos = posiblesFormatosRut(rutLimpio);

  const { data: matches, error } = await admin
    .from('clientes')
    .select('id, rut, nombre_completo, email, borrado_solicitado_at, anonimizado_at')
    .in('rut', formatos)
    .limit(1);
  const cliente = matches?.[0] ?? null;

  if (error) {
    console.error('[cliente/auth solicitar] DB:', error.message);
    return res.status(500).json({ error: 'Error consultando base de datos' });
  }
  if (!cliente) {
    // Auditoría 15 may — B1: no logueamos el RUT en texto plano para
    // minimizar PII en logs de Vercel (Ley 19.628). Sólo SHA-256 trunco.
    const rutHash = require('crypto').createHash('sha256').update(rutLimpio).digest('hex').slice(0, 12);
    console.warn('[cliente/auth solicitar] RUT no encontrado (hash):', rutHash);
    return res.status(200).json({ ok: true });  // anti-enumeración
  }
  if (!cliente.email) {
    return res.status(400).json({
      error: 'No tenemos un email registrado para este RUT. Contacta a tu inmobiliaria.',
    });
  }
  // Sprint 14.7 / Art. 17 GDPR: bloquear login si la cuenta está en proceso
  // de borrado o ya fue anonimizada. Damos respuesta clara para que el
  // cliente sepa que puede contactar a soporte si quiere revertir.
  if (cliente.anonimizado_at) {
    return res.status(403).json({
      error: 'Esta cuenta fue eliminada permanentemente. Si necesitas volver a usar Vera, escríbenos a contacto@ia-vera.com.',
    });
  }
  if (cliente.borrado_solicitado_at) {
    return res.status(403).json({
      error: 'Tu cuenta está marcada para borrado. Si te arrepentiste, escríbenos a contacto@ia-vera.com antes de los 30 días.',
    });
  }

  // Rate limit
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await admin
    .from('cliente_magic_links')
    .select('token', { count: 'exact', head: true })
    .eq('cliente_id', cliente.id)
    .gte('created_at', oneHourAgo);
  if ((count ?? 0) >= RATE_LIMIT_PER_HR) {
    return res.status(429).json({
      error: 'Demasiadas solicitudes. Espera unos minutos antes de pedir otro link.',
    });
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MIN * 60 * 1000).toISOString();
  const ip = getClientIp(req);
  const ua = req.headers['user-agent']?.slice(0, 500) || null;

  const { error: insertError } = await admin
    .from('cliente_magic_links')
    .insert({ token, cliente_id: cliente.id, expires_at: expiresAt, ip_solicitud: ip, user_agent: ua });
  if (insertError) {
    console.error('[cliente/auth solicitar] insert:', insertError.message);
    return res.status(500).json({ error: 'No se pudo generar el link' });
  }

  const link = `${APP_URL}/cliente/auth?t=${encodeURIComponent(token)}`;
  const html = templateMagicLink({
    nombre: cliente.nombre_completo || 'propietario',
    link,
    ttlMin: TOKEN_TTL_MIN,
  });

  try {
    const upstream = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: RESEND_FROM, to: cliente.email,
        subject: 'Tu acceso a Vera.ia · enlace válido por 15 min', html,
      }),
    });
    if (!upstream.ok) {
      const detail = await upstream.json().catch(() => ({}));
      console.error('[cliente/auth solicitar] Resend rejected:', upstream.status, detail);
      return res.status(502).json({ error: 'No se pudo enviar el email' });
    }
  } catch (err) {
    console.error('[cliente/auth solicitar] Resend fetch:', err);
    return res.status(502).json({ error: 'No se pudo enviar el email' });
  }
  return res.status(200).json({ ok: true });
}

async function verificar(req, res, body) {
  if (!SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: 'Server misconfigured' });
  }
  const { token } = body;
  if (typeof token !== 'string' || token.length < 20 || token.length > 256) {
    return res.status(400).json({ error: 'Token inválido' });
  }
  const admin = adminClient();

  const { data: link, error: linkError } = await admin
    .from('cliente_magic_links')
    .select('token, cliente_id, expires_at, used_at')
    .eq('token', token)
    .maybeSingle();
  if (linkError) {
    return res.status(500).json({ error: 'Error verificando token' });
  }
  if (!link) return res.status(401).json({ error: 'Link inválido o ya usado' });
  if (link.used_at) return res.status(401).json({ error: 'Este link ya fue usado. Solicita uno nuevo.' });
  if (new Date(link.expires_at).getTime() < Date.now()) {
    return res.status(401).json({ error: 'Este link expiró. Solicita uno nuevo.' });
  }

  const ip = getClientIp(req);
  const { data: marked, error: updateError } = await admin
    .from('cliente_magic_links')
    .update({ used_at: new Date().toISOString(), ip_consumo: ip })
    .eq('token', token)
    .is('used_at', null)
    .select('token')
    .maybeSingle();
  if (updateError) {
    return res.status(500).json({ error: 'No se pudo consumir el token' });
  }
  if (!marked) return res.status(401).json({ error: 'Link ya usado en otra pestaña' });

  const { data: cliente, error: clienteError } = await admin
    .from('clientes')
    .select(`
      id, rut, nombre_completo, email, telefono, onboarded_at,
      vivienda:viviendas(id, codigo_vivienda, proyecto_edificio, direccion)
    `)
    .eq('id', link.cliente_id)
    .maybeSingle();
  if (clienteError || !cliente) {
    return res.status(500).json({ error: 'No se encontró tu cuenta' });
  }

  let sessionToken;
  try {
    sessionToken = sign(
      { cliente_id: cliente.id, rut: cliente.rut },
      SESSION_TTL_DAYS * 24 * 60 * 60
    );
  } catch (err) {
    return res.status(500).json({ error: 'No se pudo emitir sesión' });
  }

  return res.status(200).json({
    sessionToken,
    cliente: {
      id: cliente.id, rut: cliente.rut, nombre_completo: cliente.nombre_completo,
      email: cliente.email, telefono: cliente.telefono,
      onboarded_at: cliente.onboarded_at,
      vivienda: cliente.vivienda || null,
    },
    expiresInSeconds: SESSION_TTL_DAYS * 24 * 60 * 60,
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const body = readBody(req);
  const { action } = body;
  if (action === 'solicitar') return solicitar(req, res, body);
  if (action === 'verificar') return verificar(req, res, body);
  return res.status(400).json({ error: '`action` debe ser "solicitar" o "verificar"' });
};
