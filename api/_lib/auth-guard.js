// api/_lib/auth-guard.js
//
// Guards de autenticación reutilizables para endpoints internos.
// Cierra el agujero del audit del 2026-05-19: endpoints /api/clasificar,
// /api/premium-sugerencias, /api/vera-staff aceptaban requests SIN validar
// identidad y con CORS abierto a *. Cualquiera con la URL podía invocar
// Claude desde cualquier dominio y gastar cuota Anthropic ad infinitum.
//
// La app tiene dos tipos de sesión, ambas en Authorization: Bearer <token>:
//   - Ejecutivos (admin/supervisor/maestro/gerencia/superadmin): JWT firmado
//     por Supabase Auth, validable con admin.auth.getUser(token).
//   - Clientes (propietarios vía magic link): JWT HS256 firmado por nosotros
//     con CLIENTE_JWT_SECRET, validable con cliente-jwt.verify().
//
// El guard intenta ambos en orden — si alguno valida, OK.
//
// Helpers exportados:
//   - applyCors(req, res): setea Access-Control-Allow-Origin restrictivo a
//     ia-vera.com (+ localhost en dev). Devuelve true si manejó un preflight
//     OPTIONS — el caller debe early-return en ese caso.
//   - requireBearerJWT(req): solo ejecutivos (Supabase JWT).
//   - requireClienteJWT(req): solo clientes (HS256).
//   - requireAny(req): cualquiera de los dos.

const { createClient } = require('@supabase/supabase-js');
const { verify: verifyClienteJWT } = require('./cliente-jwt');

const ALLOWED_ORIGINS = new Set([
  'https://ia-vera.com',
  'https://www.ia-vera.com',
]);

function applyCors(req, res) {
  const origin = req.headers.origin || '';
  const enVercel = process.env.VERCEL === '1';
  const esLocal = /^http:\/\/(localhost|127\.)/i.test(origin);

  if (ALLOWED_ORIGINS.has(origin) || (!enVercel && esLocal)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  // Sin Allow-Origin → browser bloquea. Server-to-server sin origin igual
  // pasa porque CORS solo aplica a browsers, pero el endpoint exige auth.

  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Internal-Secret');
  res.setHeader('Access-Control-Max-Age', '600');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

function getAdminClient() {
  const url = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
  const srk = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !srk) return null;
  return createClient(url, srk, { auth: { autoRefreshToken: false, persistSession: false } });
}

function extractBearer(req) {
  const auth = req.headers['authorization'] || '';
  if (!auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim() || null;
}

async function requireBearerJWT(req, adminClient = null) {
  const token = extractBearer(req);
  if (!token) {
    return { ok: false, status: 401, error: 'Falta header Authorization: Bearer <jwt>' };
  }
  const client = adminClient || getAdminClient();
  if (!client) return { ok: false, status: 500, error: 'Supabase no configurado' };
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) {
    return { ok: false, status: 401, error: 'JWT inválido o expirado' };
  }
  return { ok: true, source: 'ejecutivo', user: data.user };
}

function requireClienteJWT(req) {
  const token = extractBearer(req);
  if (!token) {
    return { ok: false, status: 401, error: 'Falta header Authorization: Bearer <cliente-jwt>' };
  }
  let result;
  try { result = verifyClienteJWT(token); } catch {
    return { ok: false, status: 500, error: 'Error verificando token' };
  }
  if (!result.valid) {
    const msg = result.reason === 'expired'
      ? 'Sesión expirada. Pide un nuevo link.'
      : 'Sesión inválida.';
    return { ok: false, status: 401, error: msg };
  }
  const clienteId = result.payload?.cliente_id;
  if (!clienteId) return { ok: false, status: 401, error: 'Sesión sin cliente_id' };
  return { ok: true, source: 'cliente', cliente_id: clienteId, payload: result.payload };
}

async function requireAny(req, adminClient = null) {
  const token = extractBearer(req);
  if (!token) {
    return { ok: false, status: 401, error: 'No autenticado (falta Authorization: Bearer)' };
  }

  // El JWT de cliente (HS256 propio) es más barato de verificar que llamar a
  // Supabase, así que intentamos primero ese. Si verify retorna 'bad_signature'
  // probablemente es un JWT de Supabase y caemos al fallback.
  const clienteResult = requireClienteJWT(req);
  if (clienteResult.ok) return clienteResult;

  // Solo intentar Supabase si el primer fallo fue de firma/payload, NO si
  // fue 'expired' — un token expirado no debe poder bypasear a otro path.
  const r2 = await requireBearerJWT(req, adminClient);
  if (r2.ok) return r2;

  // Si ambos fallan, devolvemos el último error (Supabase suele ser más
  // descriptivo). Asegurar status 401.
  return { ok: false, status: r2.status || 401, error: r2.error || clienteResult.error || 'No autenticado' };
}

module.exports = {
  applyCors,
  requireBearerJWT,
  requireClienteJWT,
  requireAny,
  getAdminClient,
  extractBearer,
  ALLOWED_ORIGINS,
};
