// Tests del wrapper que NO traga errores silenciosamente. Crítico:
// si runQuery deja pasar un error sin throw, los componentes que dependen
// de él renderizan vacío y el bug se descubre con un usuario afectado.

import { runQuery } from './supabaseQuery';

describe('runQuery — happy path', () => {
  test('resuelve con data cuando builder devuelve sin error', async () => {
    const builder = Promise.resolve({ data: [{ id: 1, nombre: 'X' }], error: null });
    const r = await runQuery('test.simple', builder);
    expect(r).toEqual([{ id: 1, nombre: 'X' }]);
  });

  test('resuelve con null si data es null pero no hay error', async () => {
    const builder = Promise.resolve({ data: null, error: null });
    const r = await runQuery('test.null-data', builder);
    expect(r).toBeNull();
  });

  test('resuelve con array vacío si data es []', async () => {
    const builder = Promise.resolve({ data: [], error: null });
    const r = await runQuery('test.empty', builder);
    expect(r).toEqual([]);
  });
});

describe('runQuery — propagación de errores Supabase', () => {
  // Silenciar console.error para que el ruido del test no contamine la salida
  let errSpy;
  beforeEach(() => { errSpy = jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { errSpy.mockRestore(); });

  test('throw cuando Supabase devuelve error', async () => {
    const builder = Promise.resolve({
      data: null,
      error: { message: 'column "foo" does not exist', code: '42703' },
    });
    await expect(runQuery('test.error', builder)).rejects.toThrow(/foo.*does not exist/);
  });

  test('error mantiene el label original (debugging)', async () => {
    const builder = Promise.resolve({
      data: null,
      error: { message: 'permission denied', code: '42501' },
    });
    await expect(runQuery('scoring.cargarRecordatorios', builder))
      .rejects.toThrow(/scoring\.cargarRecordatorios/);
  });

  test('error preserva campos de Supabase (code, details, hint)', async () => {
    const builder = Promise.resolve({
      data: null,
      error: {
        message: 'oops',
        code: 'P0001',
        details: 'detalles del problema',
        hint: 'intenta refrescar',
      },
    });
    try {
      await runQuery('test.metadata', builder);
      throw new Error('no debería pasar');
    } catch (e) {
      expect(e.supabaseCode).toBe('P0001');
      expect(e.supabaseDetails).toBe('detalles del problema');
      expect(e.supabaseHint).toBe('intenta refrescar');
      expect(e.cause).toBeDefined();
    }
  });

  test('loguea el error en console.error con prefijo [supabaseQuery]', async () => {
    const builder = Promise.resolve({
      data: null,
      error: { message: 'fallo', code: 'X' },
    });
    await expect(runQuery('test.log', builder)).rejects.toThrow();
    expect(errSpy).toHaveBeenCalled();
    const callArgs = errSpy.mock.calls[0];
    expect(callArgs[0]).toMatch(/\[supabaseQuery\] test\.log/);
  });
});

describe('runQuery — errores que NO son del builder (de red, JS bug)', () => {
  let errSpy;
  beforeEach(() => { errSpy = jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { errSpy.mockRestore(); });

  test('builder rechazado con Error → re-lanza enriquecido', async () => {
    const builder = Promise.reject(new Error('Network unreachable'));
    await expect(runQuery('test.network', builder))
      .rejects.toThrow(/test\.network.*Network unreachable/);
  });

  test('builder rechazado con string → enriquecido sin reventar', async () => {
    const builder = Promise.reject('algo se rompió');
    await expect(runQuery('test.str', builder)).rejects.toThrow(/test\.str/);
  });

  test('builder rechazado sin mensaje → mensaje "unknown error"', async () => {
    const builder = Promise.reject(new Error());
    await expect(runQuery('test.empty', builder)).rejects.toThrow(/unknown error|test\.empty/);
  });

  test('error supabase YA enriquecido NO se vuelve a envolver (idempotencia)', async () => {
    // Simular el caso donde un caller hizo throw del error enriquecido
    // y otro runQuery lo intercepta. No queremos doble [label][label]...
    const enriched = new Error('[parent] inner');
    enriched.supabaseCode = 'X1';
    const builder = Promise.reject(enriched);
    try {
      await runQuery('child', builder);
      throw new Error('no debería pasar');
    } catch (e) {
      // Si re-envolvió, el message tendría doble [child][parent]
      expect(e.supabaseCode).toBe('X1');
      expect(e.message).toBe('[parent] inner'); // se preserva
    }
  });
});
