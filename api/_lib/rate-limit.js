// api/_lib/rate-limit.js
//
// Rate-limit por IP para endpoints públicos (sin auth). Pensado para
// /api/vera-reply (chat landing) y /api/send-reminder tipo lead — ambos
// invocables por visitantes anónimos pero costosos en backend (Claude
// Sonnet, Resend email).
//
// Patrón: bucket = "<endpoint>:<ip>". Cada llamada incrementa el bucket.
// Si el count supera el límite, devolvemos 429 con header Retry-After.
//
// El UPSERT atómico vive en una RPC Postgres (rate_limit_check) que
// maneja el reset del window y el increment en una sola transacción.
// Eso evita race conditions cuando varios requests del mismo IP llegan
// simultáneos.
//
// Uso:
//   const { resolveClientIp, enforceRateLimit } = require('./_lib/rate-limit');
//   const ip = resolveClientIp(req);
//   const rl = await enforceRateLimit(adminClient, 'vera-reply', ip, {
//     maxRequests: 10,
//     windowSeconds: 3600,
//   });
//   if (!rl.ok) {
//     res.setHeader('Retry-After', String(rl.retryAfterSeconds));
//     return res.status(429).json({ error: 'Demasiadas solicitudes. Probá en un rato.' });
//   }

/**
 * Resuelve la IP del cliente desde headers de Vercel.
 * Vercel pone X-Forwarded-For = "ip-real, ip-proxy, ip-edge". Tomamos la primera.
 * Fallback a x-real-ip o remoteAddress.
 */
function resolveClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length > 0) {
    return xff.split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.length > 0) return realIp.trim();
  return req.socket?.remoteAddress || 'unknown';
}

/**
 * Verifica e incrementa el bucket. Devuelve { ok, count, retryAfterSeconds }.
 *
 * - ok=true: la request está dentro del límite, dejar pasar.
 * - ok=false: superó el límite, devolver 429 al caller con Retry-After.
 *
 * Si Supabase no está configurado o la RPC falla, el helper FALLA ABIERTO
 * (deja pasar la request) — preferimos servir mal que rechazar válidos.
 * El log queda para detectar el problema en monitoreo.
 */
async function enforceRateLimit(adminClient, endpointKey, ip, opts = {}) {
  const maxRequests   = opts.maxRequests || 30;
  const windowSeconds = opts.windowSeconds || 3600;

  if (!adminClient || !endpointKey || !ip) {
    console.warn('[rate-limit] missing args, fail-open');
    return { ok: true, count: 0, retryAfterSeconds: 0, reason: 'misconfigured' };
  }

  const bucket = `${endpointKey}:${ip}`;
  try {
    const { data, error } = await adminClient.rpc('rate_limit_check', {
      p_bucket: bucket,
      p_window_seconds: windowSeconds,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    const count = row?.current_count ?? 0;

    if (count > maxRequests) {
      // Calcular retry-after aproximado: tiempo restante de la ventana.
      const windowStart = row?.window_start ? new Date(row.window_start) : new Date();
      const elapsedSeconds = Math.floor((Date.now() - windowStart.getTime()) / 1000);
      const retryAfterSeconds = Math.max(60, windowSeconds - elapsedSeconds);
      return { ok: false, count, retryAfterSeconds };
    }
    return { ok: true, count, retryAfterSeconds: 0 };
  } catch (e) {
    console.warn('[rate-limit] RPC error, fail-open:', e?.message || e);
    return { ok: true, count: 0, retryAfterSeconds: 0, reason: 'rpc_error' };
  }
}

module.exports = { resolveClientIp, enforceRateLimit };
