// api/_lib/cliente-jwt.js
// JWT HS256 minimal para sesión de cliente (propietario).
// No usa librería externa — lo implementamos a mano con node:crypto para
// no agregar dependencias.
//
// El JWT se firma con CLIENTE_JWT_SECRET (env var, mínimo 32 bytes random).
// Es separado del SUPABASE_JWT_SECRET porque las sesiones de cliente NO
// pasan por Supabase Auth — viajan a endpoints propios que validan aquí
// y luego usan service role para tocar Supabase.
//
// Payload típico: { cliente_id, rut, iat, exp }

const crypto = require('crypto');

const SECRET = process.env.CLIENTE_JWT_SECRET || '';

function b64url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function b64urlDecode(str) {
  // Re-padding al múltiplo de 4
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  const b64 = (str + pad).replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(b64, 'base64');
}

function sign(payload, expiresInSeconds = 60 * 60 * 24 * 30) {
  if (!SECRET || SECRET.length < 16) {
    throw new Error('CLIENTE_JWT_SECRET no configurado o demasiado corto');
  }
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds,
  };
  const headerB64  = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = b64url(JSON.stringify(fullPayload));
  const data = `${headerB64}.${payloadB64}`;
  const sig = crypto.createHmac('sha256', SECRET).update(data).digest();
  const sigB64 = b64url(sig);
  return `${data}.${sigB64}`;
}

function verify(token) {
  if (!SECRET) throw new Error('CLIENTE_JWT_SECRET no configurado');
  if (typeof token !== 'string' || token.split('.').length !== 3) {
    return { valid: false, reason: 'malformed' };
  }
  const [headerB64, payloadB64, sigB64] = token.split('.');
  const data = `${headerB64}.${payloadB64}`;
  const expectedSig = crypto.createHmac('sha256', SECRET).update(data).digest();
  const actualSig = b64urlDecode(sigB64);

  // Comparación constante en tiempo para evitar timing attacks
  if (expectedSig.length !== actualSig.length ||
      !crypto.timingSafeEqual(expectedSig, actualSig)) {
    return { valid: false, reason: 'bad_signature' };
  }

  let payload;
  try {
    payload = JSON.parse(b64urlDecode(payloadB64).toString('utf8'));
  } catch {
    return { valid: false, reason: 'bad_payload' };
  }

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp < now) {
    return { valid: false, reason: 'expired' };
  }

  return { valid: true, payload };
}

module.exports = { sign, verify };
