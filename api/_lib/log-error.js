// api/_lib/log-error.js
// Wrapper para registrar errores del backend en la tabla app_errors
// (misma tabla que usa el reporter del frontend). Aparecen en el tab
// Sistema del superadmin /superadmin/logs.
//
// Uso:
//   const { logError } = require('./_lib/log-error');
//   try { ... } catch (e) {
//     await logError(adminClient, {
//       endpoint: 'vera-staff',
//       error: e,
//       inmobiliaria_id,
//       contexto: { role, message_length },
//     });
//     return res.status(500).json({ error: e.message });
//   }
//
// Best-effort: si el INSERT falla, lo loguea en console pero no propaga.

async function logError(adminClient, opts = {}) {
  if (!adminClient) return;
  try {
    const e = opts.error;
    await adminClient.from('app_errors').insert({
      fuente:    'backend',
      severidad: opts.severidad || 'error',
      mensaje:   String(e?.message || e || 'Error sin mensaje').slice(0, 1000),
      stack:     (e?.stack || '').slice(0, 4000) || null,
      url:       opts.endpoint ? `/api/${opts.endpoint}` : null,
      user_agent: opts.user_agent || null,
      user_id:    opts.user_id || null,
      inmobiliaria_id: opts.inmobiliaria_id || null,
      contexto:   {
        endpoint: opts.endpoint,
        ...(opts.contexto || {}),
      },
    });
  } catch (logErr) {
    console.error('[log-error] insert fail:', logErr?.message || logErr);
  }
}

module.exports = { logError };
