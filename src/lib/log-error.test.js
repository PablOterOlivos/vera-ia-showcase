// Tests del wrapper de logError del backend.
// Lo usan los endpoints serverless para registrar errores en app_errors,
// que después aparecen en el tab Sistema del superadmin.
// Es best-effort — si falla NO debe romper la respuesta del endpoint.

const { logError } = require('../../api/_lib/log-error');

describe('logError — happy path', () => {
  test('inserta error con todos los campos provistos', async () => {
    const inserts = [];
    const adminClient = {
      from: () => ({
        insert: (row) => { inserts.push(row); return Promise.resolve({ error: null }); },
      }),
    };
    const err = new Error('Algo falló');
    err.stack = 'Error: Algo falló\n  at line 42';

    await logError(adminClient, {
      endpoint: 'vera-staff',
      error: err,
      severidad: 'error',
      inmobiliaria_id: 'inm-1',
      user_id: 'user-1',
      contexto: { role: 'admin', message_length: 250 },
    });

    expect(inserts).toHaveLength(1);
    const ins = inserts[0];
    expect(ins.fuente).toBe('backend');
    expect(ins.severidad).toBe('error');
    expect(ins.mensaje).toBe('Algo falló');
    expect(ins.stack).toContain('at line 42');
    expect(ins.url).toBe('/api/vera-staff');
    expect(ins.inmobiliaria_id).toBe('inm-1');
    expect(ins.user_id).toBe('user-1');
    expect(ins.contexto.endpoint).toBe('vera-staff');
    expect(ins.contexto.role).toBe('admin');
    expect(ins.contexto.message_length).toBe(250);
  });

  test('severidad por defecto es "error"', async () => {
    const inserts = [];
    const adminClient = {
      from: () => ({ insert: (row) => { inserts.push(row); return Promise.resolve({ error: null }); }}),
    };
    await logError(adminClient, { endpoint: 'x', error: new Error('msg') });
    expect(inserts[0].severidad).toBe('error');
  });

  test('severidad custom (warning, info)', async () => {
    const inserts = [];
    const adminClient = {
      from: () => ({ insert: (row) => { inserts.push(row); return Promise.resolve({ error: null }); }}),
    };
    await logError(adminClient, { endpoint: 'x', error: new Error('m'), severidad: 'warning' });
    expect(inserts[0].severidad).toBe('warning');
  });
});

describe('logError — manejo de inputs raros (no rompe endpoint caller)', () => {
  test('error como string (no Error object)', async () => {
    const inserts = [];
    const adminClient = {
      from: () => ({ insert: (row) => { inserts.push(row); return Promise.resolve({ error: null }); }}),
    };
    await logError(adminClient, { error: 'algo falló', endpoint: 'x' });
    expect(inserts[0].mensaje).toBe('algo falló');
    expect(inserts[0].stack).toBeNull();
  });

  test('error null/undefined no rompe', async () => {
    const inserts = [];
    const adminClient = {
      from: () => ({ insert: (row) => { inserts.push(row); return Promise.resolve({ error: null }); }}),
    };
    await logError(adminClient, { error: null, endpoint: 'x' });
    await logError(adminClient, { error: undefined, endpoint: 'x' });
    expect(inserts).toHaveLength(2);
    expect(inserts[0].mensaje).toBe('Error sin mensaje');
    expect(inserts[1].mensaje).toBe('Error sin mensaje');
  });

  test('mensaje muy largo se trunca a 1000 chars', async () => {
    const inserts = [];
    const adminClient = {
      from: () => ({ insert: (row) => { inserts.push(row); return Promise.resolve({ error: null }); }}),
    };
    const e = new Error('a'.repeat(2000));
    await logError(adminClient, { error: e });
    expect(inserts[0].mensaje.length).toBe(1000);
  });

  test('stack muy largo se trunca a 4000 chars', async () => {
    const inserts = [];
    const adminClient = {
      from: () => ({ insert: (row) => { inserts.push(row); return Promise.resolve({ error: null }); }}),
    };
    const e = new Error('m');
    e.stack = 'x'.repeat(8000);
    await logError(adminClient, { error: e });
    expect(inserts[0].stack.length).toBe(4000);
  });

  test('opts vacío no rompe', async () => {
    const inserts = [];
    const adminClient = {
      from: () => ({ insert: (row) => { inserts.push(row); return Promise.resolve({ error: null }); }}),
    };
    await expect(logError(adminClient)).resolves.not.toThrow();
    await expect(logError(adminClient, {})).resolves.not.toThrow();
  });

  test('adminClient null/undefined → no-op silencioso (NO crashea)', async () => {
    // Si el endpoint no pudo crear adminClient, logError igual debe ser
    // safe — porque se llama desde catch y el caller ya está en error.
    await expect(logError(null, { error: new Error('x') })).resolves.not.toThrow();
    await expect(logError(undefined, { error: new Error('x') })).resolves.not.toThrow();
  });

  test('endpoint ausente → url null', async () => {
    const inserts = [];
    const adminClient = {
      from: () => ({ insert: (row) => { inserts.push(row); return Promise.resolve({ error: null }); }}),
    };
    await logError(adminClient, { error: new Error('m') });
    expect(inserts[0].url).toBeNull();
  });
});

describe('logError — best-effort: si Supabase falla NO propaga', () => {
  let errSpy;
  beforeEach(() => { errSpy = jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { errSpy.mockRestore(); });

  test('error en INSERT no rompe la respuesta del endpoint', async () => {
    const adminClient = {
      from: () => ({ insert: () => Promise.reject(new Error('BD caída')) }),
    };
    // logError es awaiteable y no debe throw aunque el insert falle
    await expect(logError(adminClient, { error: new Error('caso real') }))
      .resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalled();
    expect(errSpy.mock.calls[0][0]).toMatch(/log-error.*insert fail/);
  });

  test('error sincrónico al construir el insert tampoco propaga', async () => {
    const adminClient = {
      from: () => { throw new Error('Boom sincrónico'); },
    };
    await expect(logError(adminClient, { error: new Error('x') }))
      .resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalled();
  });
});
