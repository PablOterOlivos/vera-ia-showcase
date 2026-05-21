// Tests de la capa de datos de planos.
//
// - `calcularGapsCchc` es puro: caso vacío, caso completo, caso mixto,
//   y robustez ante rows mal formados (null, sin subtipo, tipo 'privado').
// - `slugifyProyecto` y `buildStoragePath` son puros: determinismo del path.
// - `subirPlano` se testea con mocks de supabase (storage + from) para
//   verificar que genera el storage_path correcto y que llama al insert con
//   las columnas esperadas.

import {
  calcularGapsCchc,
  slugifyProyecto,
  buildStoragePath,
  subirPlano,
} from './planos';
import { CATALOGO_CCHC } from './planosCatalogoCchc';

// ───────────────────────── calcularGapsCchc ─────────────────────────
describe('calcularGapsCchc', () => {
  test('sin planos devuelve los 14 items del catálogo', () => {
    expect(calcularGapsCchc([])).toHaveLength(CATALOGO_CCHC.length);
    expect(calcularGapsCchc(null)).toHaveLength(CATALOGO_CCHC.length);
    expect(calcularGapsCchc(undefined)).toHaveLength(CATALOGO_CCHC.length);
  });

  test('con el catálogo completo presente devuelve []', () => {
    const planos = CATALOGO_CCHC.map((c) => ({
      tipo: 'cchc',
      subtipo_cchc: c.slug,
    }));
    expect(calcularGapsCchc(planos)).toEqual([]);
  });

  test('devuelve solo los faltantes (diferencia simétrica)', () => {
    const presentes = ['arquitectura', 'electrico', 'gas'];
    const planos = presentes.map((slug) => ({ tipo: 'cchc', subtipo_cchc: slug }));
    const gaps = calcularGapsCchc(planos);
    const slugsGaps = gaps.map((g) => g.slug);
    // Ninguno de los presentes debe aparecer en gaps
    for (const p of presentes) expect(slugsGaps).not.toContain(p);
    // El total debe ser CATALOGO - presentes
    expect(gaps).toHaveLength(CATALOGO_CCHC.length - presentes.length);
  });

  test('ignora planos tipo "privado" (no cuentan para gaps CChC)', () => {
    const planos = [
      { tipo: 'privado', subtipo_cchc: 'arquitectura' }, // un privado con slug casual no cuenta
    ];
    const gaps = calcularGapsCchc(planos);
    expect(gaps.map((g) => g.slug)).toContain('arquitectura');
  });

  test('ignora rows null o sin subtipo_cchc', () => {
    const planos = [
      null,
      undefined,
      { tipo: 'cchc', subtipo_cchc: null },
      { tipo: 'cchc' },
    ];
    expect(calcularGapsCchc(planos)).toHaveLength(CATALOGO_CCHC.length);
  });
});

// ───────────────────────── slugifyProyecto ─────────────────────────
describe('slugifyProyecto', () => {
  test('minúsculas, guiones y sin acentos', () => {
    expect(slugifyProyecto('Condominio El Santuario')).toBe('condominio-el-santuario');
    expect(slugifyProyecto('Edificio Ñuñoa Plaza')).toBe('edificio-nunoa-plaza');
    expect(slugifyProyecto('  Proyecto Álamo  ')).toBe('proyecto-alamo');
  });

  test('fallback cuando el proyecto viene vacío', () => {
    expect(slugifyProyecto('')).toBe('sin-proyecto');
    expect(slugifyProyecto(null)).toBe('sin-proyecto');
    expect(slugifyProyecto(undefined)).toBe('sin-proyecto');
  });
});

// ───────────────────────── buildStoragePath ─────────────────────────
describe('buildStoragePath', () => {
  test('path para plano de vivienda', () => {
    const p = buildStoragePath({
      inmobiliariaId: 'inmob-1',
      proyectoEdificio: 'Condominio El Santuario',
      viviendaId: 'viv-42',
      planoId: 'plan-abc',
    });
    expect(p).toBe('inmob-1/condominio-el-santuario/vivienda_viv-42/plan-abc.pdf');
  });

  test('path para plano común (sin viviendaId)', () => {
    const p = buildStoragePath({
      inmobiliariaId: 'inmob-1',
      proyectoEdificio: 'Torre Alfa',
      viviendaId: null,
      planoId: 'plan-xyz',
    });
    expect(p).toBe('inmob-1/torre-alfa/comunes/plan-xyz.pdf');
  });
});

// ───────────────────────── subirPlano ─────────────────────────
// Mockeo supabase para aislar el contrato: qué path usa, qué inserta en
// la tabla, cómo propaga errores. El chain `.from().insert().select().single()`
// se implementa con un objeto que devuelve `this` en cada paso.

jest.mock('./supabase', () => {
  const state = { lastInsert: null, uploadCalls: [] };

  const storageApi = {
    upload: (path, file, opts) => {
      state.uploadCalls.push([path, file, opts]);
      return Promise.resolve({ error: null });
    },
    remove: () => Promise.resolve({ error: null }),
    createSignedUrl: () =>
      Promise.resolve({ data: { signedUrl: 'https://signed.example/x' }, error: null }),
  };

  const dbChain = {};
  dbChain.insert = (payload) => { state.lastInsert = payload; return dbChain; };
  dbChain.select = () => dbChain;
  dbChain.single = () =>
    Promise.resolve({ data: { id: 'plan-id', ...(state.lastInsert || {}) }, error: null });
  dbChain.delete = () => dbChain;
  dbChain.eq = () => Promise.resolve({ data: null, error: null });

  return {
    supabase: {
      storage: { from: () => storageApi },
      from: () => dbChain,
    },
    __test__: { state, storageApi, dbChain },
  };
});

describe('subirPlano', () => {
  test('genera storage_path determinístico y llama insert con los campos correctos', async () => {
    const { __test__ } = require('./supabase');
    __test__.state.lastInsert = null;
    __test__.state.uploadCalls.length = 0;

    const file = new Blob(['fake pdf'], { type: 'application/pdf' });
    Object.defineProperty(file, 'size', { value: 12345 });

    const row = await subirPlano({
      file,
      inmobiliariaId: 'inmob-1',
      proyectoEdificio: 'Condominio Demo',
      viviendaId: 'viv-9',
      categoria: 'Sanitario',
      tipo: 'cchc',
      subtipoCchc: 'agua_potable',
      nombre: 'Agua potable planta general',
      version: 'Rev.A',
    });

    // Storage: path + content-type correctos
    const uploadArgs = __test__.state.uploadCalls[0];
    expect(uploadArgs[0]).toMatch(
      /^inmob-1\/condominio-demo\/vivienda_viv-9\/[a-f0-9-]+\.pdf$/
    );
    expect(uploadArgs[2]).toEqual({ contentType: 'application/pdf', upsert: false });

    // DB: insert recibió los campos correctos y el mismo storage_path del upload
    const payload = __test__.state.lastInsert;
    expect(payload.inmobiliaria_id).toBe('inmob-1');
    expect(payload.proyecto_edificio).toBe('Condominio Demo');
    expect(payload.vivienda_id).toBe('viv-9');
    expect(payload.tipo).toBe('cchc');
    expect(payload.subtipo_cchc).toBe('agua_potable');
    expect(payload.storage_path).toBe(uploadArgs[0]);
    expect(payload.tamano_bytes).toBe(12345);
    expect(payload.nombre).toBe('Agua potable planta general');

    // row devuelto por .single() — id es el UUID generado en subirPlano,
    // que coincide con el último segmento del storage_path.
    expect(row.tipo).toBe('cchc');
    expect(row.id).toBe(payload.id);
    expect(uploadArgs[0]).toContain(`/${row.id}.pdf`);
  });

  test('rechaza tipo=cchc sin subtipoCchc', async () => {
    const file = new Blob([''], { type: 'application/pdf' });
    Object.defineProperty(file, 'size', { value: 1 });
    await expect(
      subirPlano({
        file,
        inmobiliariaId: 'inmob-1',
        proyectoEdificio: 'X',
        viviendaId: null,
        categoria: 'Sanitario',
        tipo: 'cchc',
        nombre: 'Sin subtipo',
      })
    ).rejects.toThrow(/subtipoCchc requerido/);
  });

  test('rechaza tipo desconocido', async () => {
    const file = new Blob([''], { type: 'application/pdf' });
    Object.defineProperty(file, 'size', { value: 1 });
    await expect(
      subirPlano({
        file,
        inmobiliariaId: 'inmob-1',
        proyectoEdificio: 'X',
        viviendaId: null,
        categoria: 'Sanitario',
        tipo: 'otro',
        nombre: 'X',
      })
    ).rejects.toThrow(/tipo inválido/);
  });
});
