// Tests del catálogo CChC de planos comunes obligatorios.
// Lo usa el repositorio de planos para validar completitud de un edificio
// (los 14 planos del Anexo N°4 CChC). Si esto rompe, los gaps calculados
// quedan mal y el admin ve datos incorrectos sobre qué planos faltan.

import {
  CATALOGO_CCHC,
  CATEGORIAS_CCHC,
  CATALOGO_CCHC_POR_SLUG,
  partidaToCchcSlug,
} from './planosCatalogoCchc';

describe('CATALOGO_CCHC — integridad', () => {
  test('contiene los 14 planos del Anexo N°4 CChC', () => {
    expect(CATALOGO_CCHC).toHaveLength(14);
  });

  test('cada plano tiene slug, nombre y categoría', () => {
    for (const p of CATALOGO_CCHC) {
      expect(typeof p.slug).toBe('string');
      expect(p.slug.length).toBeGreaterThan(0);
      expect(typeof p.nombre).toBe('string');
      expect(p.nombre.length).toBeGreaterThan(0);
      expect(typeof p.categoria).toBe('string');
    }
  });

  test('los slugs son únicos', () => {
    const slugs = CATALOGO_CCHC.map(p => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  test('slugs en snake_case sin tildes (estables para BD)', () => {
    for (const p of CATALOGO_CCHC) {
      expect(p.slug).toMatch(/^[a-z0-9_]+$/);
    }
  });

  test('contiene los slugs core esperados', () => {
    const esperados = [
      'arquitectura', 'alcantarillado', 'aguas_lluvias', 'agua_potable',
      'electrico', 'gas', 'red_seca', 'ascensores', 'sanitarias',
    ];
    const slugs = CATALOGO_CCHC.map(p => p.slug);
    for (const e of esperados) {
      expect(slugs).toContain(e);
    }
  });
});

describe('CATEGORIAS_CCHC', () => {
  test('contiene categorías únicas en orden de aparición', () => {
    expect(CATEGORIAS_CCHC.length).toBeGreaterThan(0);
    expect(CATEGORIAS_CCHC.length).toBeLessThanOrEqual(CATALOGO_CCHC.length);
    expect(new Set(CATEGORIAS_CCHC).size).toBe(CATEGORIAS_CCHC.length);
  });

  test('incluye las categorías esperadas del Anexo', () => {
    expect(CATEGORIAS_CCHC).toContain('Arquitectura');
    expect(CATEGORIAS_CCHC).toContain('Sanitario');
    expect(CATEGORIAS_CCHC).toContain('Eléctrico');
    expect(CATEGORIAS_CCHC).toContain('Gas');
  });
});

describe('CATALOGO_CCHC_POR_SLUG', () => {
  test('lookup O(1) devuelve el item correcto', () => {
    expect(CATALOGO_CCHC_POR_SLUG['arquitectura'].nombre).toMatch(/arquitectura/i);
    expect(CATALOGO_CCHC_POR_SLUG['gas'].categoria).toBe('Gas');
    expect(CATALOGO_CCHC_POR_SLUG['ascensores'].slug).toBe('ascensores');
  });

  test('slug inexistente devuelve undefined', () => {
    expect(CATALOGO_CCHC_POR_SLUG['inventado']).toBeUndefined();
  });

  test('está congelado (no mutable)', () => {
    expect(Object.isFrozen(CATALOGO_CCHC_POR_SLUG)).toBe(true);
  });

  test('contiene todos los slugs del catálogo', () => {
    for (const p of CATALOGO_CCHC) {
      expect(CATALOGO_CCHC_POR_SLUG[p.slug]).toEqual(p);
    }
  });
});

describe('partidaToCchcSlug — mapeo desde partida granular', () => {
  test('palabras de instalaciones sanitarias', () => {
    expect(partidaToCchcSlug('Alcantarillado')).toBe('alcantarillado');
    expect(partidaToCchcSlug('Aguas lluvias')).toBe('aguas_lluvias');
    expect(partidaToCchcSlug('Agua potable')).toBe('agua_potable');
    expect(partidaToCchcSlug('Sanitario')).toBe('sanitarias');
  });

  test('palabras eléctricas', () => {
    expect(partidaToCchcSlug('Eléctrico')).toBe('electrico');
    expect(partidaToCchcSlug('Electrico')).toBe('electrico'); // sin tilde
    expect(partidaToCchcSlug('Citófono')).toBe('corrientes_debiles');
  });

  test('palabras de instalaciones de gas/calefacción', () => {
    expect(partidaToCchcSlug('Gas')).toBe('gas');
    expect(partidaToCchcSlug('Calefón')).toBe('gas');
    expect(partidaToCchcSlug('Calefacción')).toBe('calefaccion');
  });

  test('orden de matching: específico antes que genérico', () => {
    // 'agua potable' debe matchear 'agua_potable', no 'aguas_lluvias'
    expect(partidaToCchcSlug('Agua potable fría')).toBe('agua_potable');
    // 'red seca' debe matchear 'red_seca', no caer a fallback
    expect(partidaToCchcSlug('Red seca incendio')).toBe('red_seca');
  });

  test('palabras de servicios comunes', () => {
    expect(partidaToCchcSlug('Basura')).toBe('basura');
    expect(partidaToCchcSlug('Lavandería')).toBe('lavanderia');
    expect(partidaToCchcSlug('Ascensores')).toBe('ascensores');
  });

  test('partida no reconocida cae a "arquitectura" (fallback)', () => {
    expect(partidaToCchcSlug('CategoríaInventada')).toBe('arquitectura');
    expect(partidaToCchcSlug('Pinturas')).toBe('arquitectura');
    expect(partidaToCchcSlug('')).toBe('arquitectura');
    expect(partidaToCchcSlug(null)).toBe('arquitectura');
    expect(partidaToCchcSlug(undefined)).toBe('arquitectura');
  });

  test('case-insensitive y tolerante a tildes (NFD normalize)', () => {
    expect(partidaToCchcSlug('ELÉCTRICO')).toBe('electrico');
    expect(partidaToCchcSlug('eléctrico')).toBe('electrico');
    expect(partidaToCchcSlug('eléctricó')).toBe('electrico'); // tilde rara
  });

  test('todos los slugs devueltos existen en el catálogo', () => {
    const partidas = ['Sanitario', 'Eléctrico', 'Gas', 'Calefacción', 'Ascensores', 'Basura'];
    for (const p of partidas) {
      const slug = partidaToCchcSlug(p);
      expect(CATALOGO_CCHC_POR_SLUG[slug]).toBeDefined();
    }
  });
});
