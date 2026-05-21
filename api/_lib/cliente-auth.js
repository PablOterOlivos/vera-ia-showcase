// api/_lib/cliente-auth.js
// Helper compartido por los endpoints /api/cliente/* que requieren sesión.
// Valida el JWT, opcionalmente verifica que un caso pertenece al cliente
// del JWT, y devuelve un client de Supabase con service-role para operar.

const { createClient } = require('@supabase/supabase-js');
const { verify } = require('./cliente-jwt');

const SUPABASE_URL     = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

/**
 * Devuelve { ok: true, clienteId, adminClient } o { ok: false, status, error }.
 */
function autenticar(req) {
  if (!SERVICE_ROLE_KEY) {
    return { ok: false, status: 500, error: 'Server misconfigured' };
  }
  const auth = req.headers.authorization || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (!token) return { ok: false, status: 401, error: 'Sesión requerida' };

  let result;
  try { result = verify(token); } catch {
    return { ok: false, status: 500, error: 'Error verificando sesión' };
  }
  if (!result.valid) {
    const msg = result.reason === 'expired'
      ? 'Tu sesión expiró. Solicita un nuevo link.'
      : 'Sesión inválida.';
    return { ok: false, status: 401, error: msg };
  }
  const clienteId = result.payload?.cliente_id;
  if (!clienteId) return { ok: false, status: 401, error: 'Sesión sin cliente_id' };

  const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return { ok: true, clienteId, adminClient };
}

/**
 * Para endpoints que actúan sobre un caso: además de validar el JWT, verifica
 * que el caso_id existe y le pertenece al cliente del JWT. Esto es CRÍTICO:
 * sin esto, un cliente podría firmar/evaluar/aprobar casos de otros clientes
 * solo cambiando el caso_id en el request.
 */
async function autorizarCaso(req, casoId) {
  const auth = autenticar(req);
  if (!auth.ok) return auth;
  if (!casoId || typeof casoId !== 'string') {
    return { ok: false, status: 400, error: 'caso_id requerido' };
  }
  const { data: caso, error } = await auth.adminClient
    .from('casos_postventa')
    .select('id, folio, cliente_id, estado, recepcion_aprobada, firma_propietario, eval_maestro_nota, eval_supervisor_nota, fecha_visita_tecnica, supervisor_id')
    .eq('id', casoId)
    .maybeSingle();
  if (error) {
    return { ok: false, status: 500, error: 'Error consultando caso' };
  }
  if (!caso) {
    return { ok: false, status: 404, error: 'Caso no encontrado' };
  }
  if (caso.cliente_id !== auth.clienteId) {
    // No revelamos si el caso existe o no — el cliente solo sabe que no
    // tiene acceso. Logueamos para detectar intentos de enumeración.
    console.warn('[cliente-auth] caso ajeno:', { casoId, clienteId: auth.clienteId });
    return { ok: false, status: 403, error: 'No tienes acceso a este caso' };
  }
  return { ok: true, clienteId: auth.clienteId, adminClient: auth.adminClient, caso };
}

function readBody(req) {
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body || {};
}

module.exports = { autenticar, autorizarCaso, readBody };
