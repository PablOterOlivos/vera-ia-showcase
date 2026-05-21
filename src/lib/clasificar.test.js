// Tests del wrapper del clasificador IA (frontend → /api/clasificar).
// Mockeamos fetch para no tocar el backend.

import { clasificarProblema } from './clasificar';

describe('clasificarProblema — happy path', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });
  afterEach(() => {
    delete global.fetch;
  });

  test('llama al endpoint con el texto en el body', async () => {
    fetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        caso: 'sanitario',
        interpretacion: 'Filtración en baño',
        confianza: 'alta',
        especialista: 'Plomero',
      }),
    });

    const r = await clasificarProblema('La llave del baño gotea');

    expect(fetch).toHaveBeenCalledWith('/api/clasificar', expect.objectContaining({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    }));
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.texto).toBe('La llave del baño gotea');
    expect(body.inmobiliaria_id).toBeNull();
    expect(body.caso_id).toBeNull();

    expect(r.caso).toBe('sanitario');
    expect(r.interpretacion).toBe('Filtración en baño');
    expect(r.confianza).toBe('alta');
    expect(r.especialista).toBe('Plomero');
  });

  test('pasa inmobiliaria_id y caso_id si vienen en opciones', async () => {
    fetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ caso: 'electrico' }),
    });

    await clasificarProblema('No prende la luz', {
      inmobiliaria_id: 'inm-123',
      caso_id: 'caso-456',
    });

    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.inmobiliaria_id).toBe('inm-123');
    expect(body.caso_id).toBe('caso-456');
  });
});

describe('clasificarProblema — defaults cuando faltan campos', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });
  afterEach(() => {
    delete global.fetch;
  });

  test('respuesta vacía devuelve defaults sensatos', async () => {
    fetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({}),
    });
    const r = await clasificarProblema('algo');
    expect(r.caso).toBe('fuera_de_casos');
    expect(r.interpretacion).toBe('Problema registrado');
    expect(r.confianza).toBe('media');
    expect(r.especialista).toBeNull();
  });

  test('caso ausente cae a fuera_de_casos', async () => {
    fetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ interpretacion: 'algo', confianza: 'baja' }),
    });
    const r = await clasificarProblema('texto');
    expect(r.caso).toBe('fuera_de_casos');
    expect(r.interpretacion).toBe('algo');
    expect(r.confianza).toBe('baja');
  });
});

describe('clasificarProblema — manejo de errores', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });
  afterEach(() => {
    delete global.fetch;
  });

  test('respuesta 500 con json error → throw con el mensaje del server', async () => {
    fetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error: 'Anthropic rate limit' }),
    });
    await expect(clasificarProblema('x')).rejects.toThrow('Anthropic rate limit');
  });

  test('respuesta 400 sin error → throw con HTTP code', async () => {
    fetch.mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({}),
    });
    await expect(clasificarProblema('x')).rejects.toThrow(/HTTP 400/);
  });

  test('respuesta sin json válido → throw con HTTP code', async () => {
    fetch.mockResolvedValue({
      ok: false,
      status: 502,
      json: () => Promise.reject(new Error('not json')),
    });
    await expect(clasificarProblema('x')).rejects.toThrow(/HTTP 502/);
  });

  test('error de red propaga la excepción', async () => {
    fetch.mockRejectedValue(new Error('Network failed'));
    await expect(clasificarProblema('x')).rejects.toThrow('Network failed');
  });
});
