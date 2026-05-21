// Tests del catálogo de procedimientos de reparación.
// El catálogo se usa para sugerirle al supervisor qué procedimiento
// aplicar al caso reportado, según la partida.

import {
  CATALOGO,
  getProcedimientosByPartida,
  buscarProcedimientos,
  COMPLEJIDAD_COLOR,
} from './procedimientos';

describe('CATALOGO — integridad de datos', () => {
  test('todos los procedimientos tienen los campos obligatorios', () => {
    const obligatorios = ['id', 'partida', 'nombre', 'materiales', 'mano_obra_hrs', 'plazo_dias', 'complejidad'];
    for (const p of CATALOGO) {
      for (const campo of obligatorios) {
        expect(p[campo]).toBeDefined();
      }
    }
  });

  test('los IDs son únicos', () => {
    const ids = CATALOGO.map(p => p.id);
    const unicos = new Set(ids);
    expect(unicos.size).toBe(ids.length);
  });

  test('IDs siguen patrón [LETRA]NNN (ej. T001, IN002)', () => {
    for (const p of CATALOGO) {
      expect(p.id).toMatch(/^[A-Z]+\d{3}$/);
    }
  });

  test('partida (especialidad) está en el set canónico', () => {
    const especialidadesValidas = new Set([
      'Terminaciones', 'Instalaciones', 'Estructural',
      'Impermeabilización', 'Carpintería', 'Climatización',
    ]);
    for (const p of CATALOGO) {
      expect(especialidadesValidas).toContain(p.partida);
    }
  });

  test('complejidad está en el set permitido', () => {
    for (const p of CATALOGO) {
      expect(['Baja', 'Media', 'Alta']).toContain(p.complejidad);
    }
  });

  test('mano_obra_hrs es número positivo razonable', () => {
    for (const p of CATALOGO) {
      expect(typeof p.mano_obra_hrs).toBe('number');
      expect(p.mano_obra_hrs).toBeGreaterThan(0);
      expect(p.mano_obra_hrs).toBeLessThan(100); // sanity check (no procedimiento real toma >100hrs)
    }
  });

  test('plazo_dias es número entero positivo razonable', () => {
    for (const p of CATALOGO) {
      expect(Number.isInteger(p.plazo_dias)).toBe(true);
      expect(p.plazo_dias).toBeGreaterThan(0);
      expect(p.plazo_dias).toBeLessThan(60);
    }
  });

  test('cada procedimiento tiene al menos 1 material', () => {
    for (const p of CATALOGO) {
      expect(Array.isArray(p.materiales)).toBe(true);
      expect(p.materiales.length).toBeGreaterThan(0);
    }
  });

  test('catálogo tiene cobertura mínima por especialidad', () => {
    // Si una especialidad queda sin procedimientos, el supervisor no
    // tiene sugerencias para casos de esa categoría.
    const especialidades = ['Terminaciones', 'Instalaciones', 'Estructural', 'Carpintería'];
    for (const esp of especialidades) {
      const cuantos = CATALOGO.filter(p => p.partida === esp).length;
      expect(cuantos).toBeGreaterThanOrEqual(2); // al menos 2 procedimientos por categoría crítica
    }
  });
});

describe('getProcedimientosByPartida', () => {
  test('devuelve todos cuando categoría es null/undefined', () => {
    expect(getProcedimientosByPartida(null)).toEqual(CATALOGO);
    expect(getProcedimientosByPartida(undefined)).toEqual(CATALOGO);
    expect(getProcedimientosByPartida('')).toEqual(CATALOGO);
  });

  test('filtra por especialidad directa', () => {
    const r = getProcedimientosByPartida('Terminaciones');
    expect(r.length).toBeGreaterThan(0);
    expect(r.every(p => p.partida === 'Terminaciones')).toBe(true);
  });

  test('mapea partida granular a su especialidad antes de filtrar', () => {
    // 'Sanitario' es partida granular → especialidad 'Instalaciones'
    const r = getProcedimientosByPartida('Sanitario');
    expect(r.length).toBeGreaterThan(0);
    expect(r.every(p => p.partida === 'Instalaciones')).toBe(true);
  });

  test('Filtración (granular) trae procedimientos de Impermeabilización', () => {
    const r = getProcedimientosByPartida('Filtración');
    expect(r.length).toBeGreaterThan(0);
    expect(r.every(p => p.partida === 'Impermeabilización')).toBe(true);
  });

  test('Estructura (granular) trae procedimientos de Estructural', () => {
    const r = getProcedimientosByPartida('Estructura');
    expect(r.length).toBeGreaterThan(0);
    expect(r.every(p => p.partida === 'Estructural')).toBe(true);
  });

  test('categoría desconocida devuelve array vacío (no rompe)', () => {
    // El mapeo devuelve null, después usa la categoría tal cual, que no
    // matchea nada → []. NO debe reventar.
    const r = getProcedimientosByPartida('CategoríaInventada');
    expect(Array.isArray(r)).toBe(true);
    expect(r.length).toBe(0);
  });
});

describe('buscarProcedimientos', () => {
  test('sin query devuelve todos los de la categoría', () => {
    const sinQuery = buscarProcedimientos('', 'Terminaciones');
    const todos    = getProcedimientosByPartida('Terminaciones');
    expect(sinQuery).toEqual(todos);
  });

  test('busca en el nombre del procedimiento', () => {
    const r = buscarProcedimientos('pintura', 'Terminaciones');
    expect(r.length).toBeGreaterThan(0);
    expect(r.every(p => /pintura/i.test(p.nombre) || p.materiales.some(m => /pintura/i.test(m)))).toBe(true);
  });

  test('busca también en materiales', () => {
    const r = buscarProcedimientos('masilla', 'Terminaciones');
    expect(r.length).toBeGreaterThan(0);
    // Algún resultado tiene "masilla" en nombre O en materiales
    expect(r.some(p => p.materiales.some(m => /masilla/i.test(m)))).toBe(true);
  });

  test('búsqueda case-insensitive', () => {
    const r1 = buscarProcedimientos('PINTURA', 'Terminaciones');
    const r2 = buscarProcedimientos('pintura', 'Terminaciones');
    expect(r1).toEqual(r2);
  });

  test('query con solo espacios se trata como sin query', () => {
    const r = buscarProcedimientos('   ', 'Terminaciones');
    const base = getProcedimientosByPartida('Terminaciones');
    expect(r).toEqual(base);
  });

  test('query sin matches devuelve []', () => {
    const r = buscarProcedimientos('palabraqueNuncaApareceXyz', 'Terminaciones');
    expect(r).toEqual([]);
  });

  test('busca en todo el catálogo si no se pasa categoría', () => {
    const r = buscarProcedimientos('reparación');
    expect(r.length).toBeGreaterThan(0);
  });
});

describe('COMPLEJIDAD_COLOR', () => {
  test('incluye los 3 niveles', () => {
    expect(COMPLEJIDAD_COLOR['Baja']).toMatch(/^#[0-9a-f]{6}$/i);
    expect(COMPLEJIDAD_COLOR['Media']).toMatch(/^#[0-9a-f]{6}$/i);
    expect(COMPLEJIDAD_COLOR['Alta']).toMatch(/^#[0-9a-f]{6}$/i);
  });

  test('todas las complejidades del catálogo tienen color asignado', () => {
    const complejidadesUsadas = new Set(CATALOGO.map(p => p.complejidad));
    for (const c of complejidadesUsadas) {
      expect(COMPLEJIDAD_COLOR[c]).toBeDefined();
    }
  });
});
