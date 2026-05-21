// Tests del JWT HS256 que firma sesiones de cliente (propietario).
// Crítico: si esto rompe, los magic links no funcionan o peor, alguien
// podría falsificar tokens.
//
// Setup: el módulo lee CLIENTE_JWT_SECRET de env al cargar. Para los tests
// seteamos un secret antes de require y reseteamos el cache de módulos.

describe('cliente-jwt — sign + verify', () => {
  let sign, verify;

  beforeAll(() => {
    process.env.CLIENTE_JWT_SECRET = 'test-secret-de-32-bytes-minimo-para-tests-1234567890';
    // Limpiar cache de require para que la nueva env se lea
    jest.resetModules();
    ({ sign, verify } = require('../../api/_lib/cliente-jwt'));
  });

  test('firma y verifica un payload básico', () => {
    const token = sign({ cliente_id: 'abc-123', rut: '13.472.479-K' });
    const result = verify(token);
    expect(result.valid).toBe(true);
    expect(result.payload.cliente_id).toBe('abc-123');
    expect(result.payload.rut).toBe('13.472.479-K');
  });

  test('agrega iat y exp automáticamente', () => {
    const before = Math.floor(Date.now() / 1000);
    const token = sign({ cliente_id: 'abc' });
    const after = Math.floor(Date.now() / 1000);
    const { payload } = verify(token);
    expect(payload.iat).toBeGreaterThanOrEqual(before);
    expect(payload.iat).toBeLessThanOrEqual(after);
    expect(payload.exp).toBeGreaterThan(payload.iat);
    // Default expiry = 30 días
    expect(payload.exp - payload.iat).toBe(60 * 60 * 24 * 30);
  });

  test('expiry custom se respeta', () => {
    const token = sign({ cliente_id: 'abc' }, 60); // 60 segundos
    const { payload } = verify(token);
    expect(payload.exp - payload.iat).toBe(60);
  });

  test('rechaza token con firma alterada', () => {
    const token = sign({ cliente_id: 'abc' });
    const [h, p, s] = token.split('.');
    // Cambiamos un char del medio (no del final). El último char en base64url
    // puede tener bits de padding que verify() ignora, lo que vuelve flaky el
    // test si solo tocamos esa posición. En el medio todos los bits son
    // significativos, así que el byte decoded cambia siempre.
    const mid = Math.floor(s.length / 2);
    const ch = s[mid];
    const replacement = ch === 'A' ? 'Z' : 'A';
    const sCorrupto = s.slice(0, mid) + replacement + s.slice(mid + 1);
    const tokenCorrupto = `${h}.${p}.${sCorrupto}`;
    const result = verify(tokenCorrupto);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('bad_signature');
  });

  test('rechaza token con payload alterado', () => {
    const token = sign({ cliente_id: 'abc', rol: 'cliente' });
    const [h, p, s] = token.split('.');
    // Sustituir payload por otro fabricado (intento de privilege escalation)
    const payloadFalso = Buffer.from(JSON.stringify({
      cliente_id: 'otro', rol: 'admin', iat: Math.floor(Date.now()/1000), exp: Math.floor(Date.now()/1000) + 3600,
    })).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const tokenFalso = `${h}.${payloadFalso}.${s}`;
    const result = verify(tokenFalso);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('bad_signature');
  });

  test('rechaza token expirado', () => {
    const token = sign({ cliente_id: 'abc' }, -10); // ya expirado
    const result = verify(token);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('expired');
  });

  test('rechaza tokens malformados', () => {
    expect(verify('').valid).toBe(false);
    expect(verify('not-a-jwt').valid).toBe(false);
    expect(verify('only.two').valid).toBe(false);
    expect(verify('a.b.c.d').valid).toBe(false);
    expect(verify(null).valid).toBe(false);
    expect(verify(undefined).valid).toBe(false);
    expect(verify(123).valid).toBe(false);
  });

  test('verify sin firma válida no puede leer payload', () => {
    // Aunque el payload sea JSON parseable, sin firma válida verify no
    // expone el payload — defensa contra "lectura sin verificación".
    const result = verify('eyJhbGciOiJIUzI1NiJ9.eyJjbGllbnRlX2lkIjoiYWJjIn0.signaturefake');
    expect(result.valid).toBe(false);
    expect(result.payload).toBeUndefined();
  });

  test('payload con campos arbitrarios se preserva', () => {
    const original = {
      cliente_id: 'a',
      rut: 'b',
      nombre: 'c',
      vivienda_id: 'd',
      custom_field: 42,
    };
    const token = sign(original);
    const { payload } = verify(token);
    for (const k of Object.keys(original)) {
      expect(payload[k]).toBe(original[k]);
    }
  });
});

describe('cliente-jwt — protección de configuración', () => {
  test('sign falla con SECRET muy corto', () => {
    process.env.CLIENTE_JWT_SECRET = 'corto';
    jest.resetModules();
    const { sign } = require('../../api/_lib/cliente-jwt');
    expect(() => sign({ cliente_id: 'a' })).toThrow(/demasiado corto/);
  });

  test('verify falla si SECRET ausente', () => {
    delete process.env.CLIENTE_JWT_SECRET;
    jest.resetModules();
    const { verify } = require('../../api/_lib/cliente-jwt');
    expect(() => verify('a.b.c')).toThrow(/no configurado/);
  });
});
