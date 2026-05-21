// api/_lib/app-url.js
// Helper compartido para resolver la URL pública de la app de forma robusta.
//
// Por qué: el fallback `process.env.APP_URL || 'https://ia-vera.com'` parece
// inofensivo, pero si Vercel tiene configurada APP_URL=http://localhost:3000
// (ej. una env var olvidada desde development), esa cadena entra al
// `redirectTo` de los magic links de Supabase Auth y rompe el flujo del
// destinatario con ERR_CONNECTION_REFUSED — pasó con el piloto el 2026-05-19.
//
// Regla: en runtime de Vercel (VERCEL=1) jamás aceptamos localhost ni HTTP,
// porque cualquier URL no-HTTPS de prod va a romper enlaces que el usuario
// recibe por email. Fuera de Vercel (npm run dev local) respetamos APP_URL
// para poder probar en localhost:3000.

const DEFAULT_PROD_URL = 'https://ia-vera.com';

function resolveAppUrl() {
  const envUrl = process.env.APP_URL;
  const enVercel = process.env.VERCEL === '1';
  const esLocalhost = envUrl && /^https?:\/\/(localhost|127\.|0\.0\.0\.0)/i.test(envUrl);
  const esHttpInseguro = envUrl && envUrl.startsWith('http://');
  if (enVercel && (esLocalhost || esHttpInseguro || !envUrl)) {
    return DEFAULT_PROD_URL;
  }
  return envUrl || DEFAULT_PROD_URL;
}

module.exports = { resolveAppUrl, DEFAULT_PROD_URL };
