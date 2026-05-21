// Tests del helper de autenticación de cliente que protege /api/cliente/*.
// Crítico: si esto rompe, las protecciones de los endpoints se rompen
// (autorizarCaso evita que cliente A firme casos del cliente B).
//
// Estrategia: mockeamos createClient de Supabase para no tocar BD real.
// Reseteamos el cache de módulos antes de cargar el helper para que use
// las env vars y mocks definidos por cada test.

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({
    from: jest.fn(() => ({
      select: jest.fn(() => ({
        eq: jest.fn(() => ({
          maybeSingle: jest.fn(() => Promise.resolve({ data: null, error: null })),
        })),
      })),
    })),
  })),
}));

describe('readBody', () => {
  let readBody;
  beforeAll(() => {
    process.env.CLIENTE_JWT_SECRET = 'test-secret-de-32-bytes-minimo-para-tests';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-key';
    process.env.REACT_APP_SUPABASE_URL = 'https://example.supabase.co';
    jest.resetModules();
    ({ readBody } = require('../../api/_lib/cliente-auth'));
  });

  test('parsea body string como JSON', () => {
    expect(readBody({ body: '{"foo":"bar"}' })).toEqual({ foo: 'bar' });
  });

  test('body objeto se devuelve tal cual', () => {
    expect(readBody({ body: { foo: 'bar' } })).toEqual({ foo: 'bar' });
  });

  test('body string inválido devuelve {}', () => {
    expect(readBody({ body: 'not-json' })).toEqual({});
  });

  test('body undefined o null devuelve {}', () => {
    expect(readBody({ body: undefined })).toEqual({});
    expect(readBody({ body: null })).toEqual({});
    expect(readBody({})).toEqual({});
  });
});

describe('autenticar', () => {
  let autenticar, sign;

  beforeAll(() => {
    process.env.CLIENTE_JWT_SECRET = 'test-secret-de-32-bytes-minimo-para-tests';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-key';
    process.env.REACT_APP_SUPABASE_URL = 'https://example.supabase.co';
    jest.resetModules();
    ({ autenticar } = require('../../api/_lib/cliente-auth'));
    ({ sign } = require('../../api/_lib/cliente-jwt'));
  });

  test('rechaza request sin Authorization header', () => {
    const result = autenticar({ headers: {} });
    expect(result.ok).toBe(false);
    expect(result.status).toBe(401);
    expect(result.error).toMatch(/sesión requerida/i);
  });

  test('rechaza Authorization sin Bearer', () => {
    const result = autenticar({ headers: { authorization: '' } });
    expect(result.ok).toBe(false);
    expect(result.status).toBe(401);
  });

  test('rechaza token malformado', () => {
    const result = autenticar({ headers: { authorization: 'Bearer not-a-jwt' } });
    expect(result.ok).toBe(false);
    expect(result.status).toBe(401);
    expect(result.error).toMatch(/inválida/i);
  });

  test('rechaza token expirado con mensaje específico', () => {
    const tokenExpirado = sign({ cliente_id: 'abc' }, -10);
    const result = autenticar({ headers: { authorization: `Bearer ${tokenExpirado}` } });
    expect(result.ok).toBe(false);
    expect(result.status).toBe(401);
    expect(result.error).toMatch(/expiró|expired/i);
  });

  test('rechaza token válido pero sin cliente_id en payload', () => {
    const tokenSinId = sign({ rut: '13.472.479-K' }); // sin cliente_id
    const result = autenticar({ headers: { authorization: `Bearer ${tokenSinId}` } });
    expect(result.ok).toBe(false);
    expect(result.status).toBe(401);
    expect(result.error).toMatch(/cliente_id/);
  });

  test('acepta token válido y devuelve clienteId', () => {
    const token = sign({ cliente_id: 'cliente-abc-123', rut: '13472479K' });
    const result = autenticar({ headers: { authorization: `Bearer ${token}` } });
    expect(result.ok).toBe(true);
    expect(result.clienteId).toBe('cliente-abc-123');
    // adminClient se valida en los tests de autorizarCaso (ahí
    // configuramos un mock más rico de createClient).
  });

  test('Bearer es case-insensitive', () => {
    const token = sign({ cliente_id: 'abc' });
    expect(autenticar({ headers: { authorization: `bearer ${token}` } }).ok).toBe(true);
    expect(autenticar({ headers: { authorization: `BEARER ${token}` } }).ok).toBe(true);
  });

  test('falla con 500 si SERVICE_ROLE_KEY no está configurado', () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    jest.resetModules();
    const { autenticar: a } = require('../../api/_lib/cliente-auth');
    const result = a({ headers: { authorization: 'Bearer x' } });
    expect(result.ok).toBe(false);
    expect(result.status).toBe(500);
    // Restaurar para los tests siguientes
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-key';
  });
});

describe('autorizarCaso', () => {
  // Para este, mockeamos createClient de forma controlable por test
  // para simular distintos escenarios de respuesta de Supabase.
  let autorizarCaso, sign, mockMaybeSingle;

  beforeEach(() => {
    process.env.CLIENTE_JWT_SECRET = 'test-secret-de-32-bytes-minimo-para-tests';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-key';
    process.env.REACT_APP_SUPABASE_URL = 'https://example.supabase.co';

    mockMaybeSingle = jest.fn();
    jest.resetModules();
    jest.doMock('@supabase/supabase-js', () => ({
      createClient: jest.fn(() => ({
        from: jest.fn(() => ({
          select: jest.fn(() => ({
            eq: jest.fn(() => ({
              maybeSingle: mockMaybeSingle,
            })),
          })),
        })),
      })),
    }));
    ({ autorizarCaso } = require('../../api/_lib/cliente-auth'));
    ({ sign } = require('../../api/_lib/cliente-jwt'));
  });

  test('rechaza si no hay caso_id', async () => {
    const token = sign({ cliente_id: 'a' });
    const result = await autorizarCaso({ headers: { authorization: `Bearer ${token}` } }, '');
    expect(result.ok).toBe(false);
    expect(result.status).toBe(400);
  });

  test('rechaza si caso no existe', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    const token = sign({ cliente_id: 'a' });
    const result = await autorizarCaso({ headers: { authorization: `Bearer ${token}` } }, 'caso-1');
    expect(result.ok).toBe(false);
    expect(result.status).toBe(404);
  });

  test('rechaza con 403 si el caso pertenece a OTRO cliente (CRÍTICO seguridad)', async () => {
    mockMaybeSingle.mockResolvedValue({
      data: { id: 'caso-1', cliente_id: 'cliente-OTRO', estado: 'Abierta' },
      error: null,
    });
    const token = sign({ cliente_id: 'cliente-MIO' });
    const result = await autorizarCaso({ headers: { authorization: `Bearer ${token}` } }, 'caso-1');
    expect(result.ok).toBe(false);
    expect(result.status).toBe(403);
    expect(result.error).toMatch(/no tienes acceso/i);
  });

  test('acepta si el caso pertenece al cliente del JWT', async () => {
    mockMaybeSingle.mockResolvedValue({
      data: { id: 'caso-1', cliente_id: 'cliente-MIO', estado: 'Abierta' },
      error: null,
    });
    const token = sign({ cliente_id: 'cliente-MIO' });
    const result = await autorizarCaso({ headers: { authorization: `Bearer ${token}` } }, 'caso-1');
    expect(result.ok).toBe(true);
    expect(result.caso.id).toBe('caso-1');
    expect(result.clienteId).toBe('cliente-MIO');
  });

  test('rechaza con 500 si Supabase devuelve error', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: { message: 'BD caída' } });
    const token = sign({ cliente_id: 'a' });
    const result = await autorizarCaso({ headers: { authorization: `Bearer ${token}` } }, 'caso-1');
    expect(result.ok).toBe(false);
    expect(result.status).toBe(500);
  });
});
