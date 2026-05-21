// api/_lib/magic-link-shortener.js
//
// Helper que toma el magic link largo de Supabase y devuelve uno corto
// alojado en nuestro propio dominio (ia-vera.com). El usuario solo ve
// dominio conocido en el email → evita que iCloud (y otros filtros de
// spam estrictos) lo marquen como phishing por URL larga a un dominio
// externo random (*.supabase.co con token de 56 chars).
//
// Uso:
//   const short = await acortarMagicLink(adminClient, magicLinkReal, appUrl);
//   // short = "https://ia-vera.com/auth/magic?t=ABCD123..."
//
// El TTL default es 60 min (igual que el TTL del magic link de Supabase).
// El endpoint GET /api/auth?op=magic-redirect resuelve el short token y
// hace 302 al target_url real.

const crypto = require('crypto');

const TTL_SECONDS_DEFAULT = 60 * 60; // 1 hora — igual que Supabase magic link

function generarShortToken() {
  // 18 bytes en base64url = 24 chars. Suficiente para ser unguessable y
  // todavía mucho más corto que el token de Supabase (56 chars hex).
  return crypto.randomBytes(18).toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function acortarMagicLink(adminClient, targetUrl, appUrl, ttlSeconds = TTL_SECONDS_DEFAULT) {
  if (!targetUrl || typeof targetUrl !== 'string') {
    throw new Error('targetUrl requerido');
  }
  if (!appUrl || typeof appUrl !== 'string') {
    throw new Error('appUrl requerido (https://ia-vera.com)');
  }
  const shortToken = generarShortToken();
  const expiresAt  = new Date(Date.now() + ttlSeconds * 1000).toISOString();

  const { error } = await adminClient
    .from('magic_link_proxy')
    .insert({
      short_token: shortToken,
      target_url:  targetUrl,
      expires_at:  expiresAt,
    });
  if (error) {
    // Si falla la inserción, devolvemos el link original (degradación
    // suave — peor que el correo caiga a spam que que rompa el flujo).
    console.warn('[magic-link-shortener] insert falló, usando URL larga:', error.message);
    return targetUrl;
  }

  return `${appUrl.replace(/\/$/, '')}/auth/magic?t=${shortToken}`;
}

module.exports = { acortarMagicLink };
