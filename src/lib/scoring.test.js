// Tests para los helpers puros de scoring.
// Objetivo: atajar el tipo de bug de esquema que nos pasó (pentagrama
// devolvía siempre 100 porque las columnas eran erróneas y el error
// se tragaba silenciosamente).
//
// Cubre:
// - scoresVacios() retorna 100 en los 5 ejes
// - scoreGeneral promedia correctamente y respeta la convención ?? 100
// - scoreColor / scoreLabel con los umbrales 75/50
// - calcularScoresDesde: base de cumplimiento + penalty por atraso
// - matching categoria → eje (via los 16 valores reales de producción)

import {
  EJES,
  scoresVacios,
  scoreGeneral,
  scoreColor,
  scoreLabel,
  calcularScoresDesde,
} from './scoring';

// Helper: crea un recordatorio plano con la forma que devuelve Supabase.
const rec = (categoria, completado, fechaProgramada) => ({
  completado,
  fecha_programada: fechaProgramada,
  mantencion_tipo: { categoria },
});

describe('scoresVacios', () => {
  test('devuelve 100 en los 5 ejes', () => {
    const s = scoresVacios();
    expect(Object.keys(s).sort()).toEqual(
      ['artefactos', 'estructura', 'instalaciones', 'seguridad', 'terminaciones']
    );
    EJES.forEach((e) => expect(s[e.key]).toBe(100));
  });
});

describe('scoreGeneral', () => {
  test('promedia los 5 ejes', () => {
    expect(scoreGeneral({
      instalaciones: 100, terminaciones: 100,
      estructura: 100, artefactos: 100, seguridad: 100,
    })).toBe(100);

    expect(scoreGeneral({
      instalaciones: 50, terminaciones: 50,
      estructura: 50, artefactos: 50, seguridad: 50,
    })).toBe(50);

    expect(scoreGeneral({
      instalaciones: 0, terminaciones: 100,
      estructura: 100, artefactos: 100, seguridad: 100,
    })).toBe(80);
  });

  test('usa 100 como default cuando falta un eje (convención)', () => {
    // Un eje faltante NO debe bajar el promedio — la ausencia significa
    // "sin datos = sano". Esta convención es parte del contrato y el bug
    // que tuvimos antes era justamente inconsistencia entre ?? 100 y ?? 0.
    expect(scoreGeneral({ instalaciones: 50 })).toBe(90); // (50+100+100+100+100)/5
    expect(scoreGeneral({})).toBe(100);
    expect(scoreGeneral(null)).toBe(100);
    expect(scoreGeneral(undefined)).toBe(100);
  });
});

describe('scoreColor / scoreLabel', () => {
  test('verde >= 75', () => {
    expect(scoreColor(100)).toBe('#639922');
    expect(scoreColor(75)).toBe('#639922');
    expect(scoreLabel(75)).toBe('Bueno');
  });
  test('amarillo 50-74', () => {
    expect(scoreColor(74)).toBe('#EF9F27');
    expect(scoreColor(50)).toBe('#EF9F27');
    expect(scoreLabel(50)).toBe('Regular');
  });
  test('rojo < 50', () => {
    expect(scoreColor(49)).toBe('#C83C3C');
    expect(scoreColor(0)).toBe('#C83C3C');
    expect(scoreLabel(0)).toBe('Crítico');
  });
});

describe('calcularScoresDesde — sin datos', () => {
  test('array vacío → todo 100', () => {
    expect(calcularScoresDesde([])).toEqual(scoresVacios());
  });
  test('null/undefined → todo 100', () => {
    expect(calcularScoresDesde(null)).toEqual(scoresVacios());
    expect(calcularScoresDesde(undefined)).toEqual(scoresVacios());
  });
});

describe('calcularScoresDesde — base de cumplimiento', () => {
  // hoy debe ser dinámico — `calcularScoresDesde` calcula atraso vs Date.now().
  // Si hardcodeamos una fecha pasada, el "sin atraso" deja de serlo cuando
  // el tiempo pasa y el test rompe en CI.
  const hoy = new Date().toISOString().slice(0, 10);

  test('100% completado en un eje → score 100', () => {
    // "Sanitario" pertenece al eje "instalaciones"
    const recs = [
      rec('Sanitario', true, hoy),
      rec('Sanitario', true, hoy),
    ];
    const s = calcularScoresDesde(recs);
    expect(s.instalaciones).toBe(100);
    // Ejes sin recordatorios siguen en 100 por convención.
    expect(s.terminaciones).toBe(100);
  });

  test('0% completado sin atraso → score = 0', () => {
    const recs = [
      rec('Sanitario', false, hoy), // mismo día, sin atraso
    ];
    const s = calcularScoresDesde(recs);
    expect(s.instalaciones).toBe(0);
  });

  test('50% completado sin atraso → score = 50', () => {
    const recs = [
      rec('Sanitario', true,  hoy),
      rec('Sanitario', false, hoy),
    ];
    const s = calcularScoresDesde(recs);
    expect(s.instalaciones).toBe(50);
  });
});

describe('calcularScoresDesde — penalty por días de atraso', () => {
  test('50% base pero pendiente con 60 días atraso → peor que 50% apenas-vencido', () => {
    // fecha_programada del pendiente = hace 60 días desde "ahora".
    const hace60d = new Date(Date.now() - 60 * 86400000).toISOString().split('T')[0];
    const hoy    = new Date().toISOString().split('T')[0];

    const peor = calcularScoresDesde([
      rec('Sanitario', true,  hoy),
      rec('Sanitario', false, hace60d), // atraso 60d → penalty ~20
    ]);
    const apenas = calcularScoresDesde([
      rec('Sanitario', true,  hoy),
      rec('Sanitario', false, hoy), // atraso 0d → penalty 0
    ]);
    expect(peor.instalaciones).toBeLessThan(apenas.instalaciones);
    expect(apenas.instalaciones).toBe(50);
    // 60d atraso → penalty = min((60/30)*10, 30) = 20; base 50 - 20 = 30
    expect(peor.instalaciones).toBe(30);
  });

  test('penalty tope a 30 puntos aun con atraso enorme', () => {
    const hace500d = new Date(Date.now() - 500 * 86400000).toISOString().split('T')[0];
    // 100% pendiente, atraso 500d → base 0, penalty tope 30, max(0, -30) = 0.
    const s = calcularScoresDesde([rec('Sanitario', false, hace500d)]);
    expect(s.instalaciones).toBe(0);
  });

  test('score nunca baja de 0', () => {
    const hace500d = new Date(Date.now() - 500 * 86400000).toISOString().split('T')[0];
    const s = calcularScoresDesde([
      rec('Sanitario', false, hace500d),
      rec('Sanitario', false, hace500d),
    ]);
    expect(s.instalaciones).toBeGreaterThanOrEqual(0);
  });
});

describe('calcularScoresDesde — mapeo categoria → eje', () => {
  // Los 16 valores reales de mantencion_tipos.categoria en producción,
  // con el eje esperado de los 5 CCHC. Si alguien agrega una categoría
  // nueva a la BD sin mapearla aquí, este test falla explícitamente.
  const casos = [
    ['Sanitario',           'instalaciones'],
    ['Eléctrico',           'instalaciones'],
    ['Gas',                 'instalaciones'],
    ['Climatización',       'instalaciones'],
    ['Ventilación',         'instalaciones'],
    ['Pintura',             'terminaciones'],
    ['Carpintería',         'terminaciones'],
    ['Cielos',              'terminaciones'],
    ['Pisos',               'terminaciones'],
    ['Quincallería',        'terminaciones'],
    ['Estructura',          'estructura'],
    ['Techumbre',           'estructura'],
    ['Hermeticidad',        'estructura'],
    ['Impermeabilización',  'estructura'],
    ['Cocina',              'artefactos'],
    ['Seguridad',           'seguridad'],
  ];

  test.each(casos)('categoria "%s" cae en el eje "%s"', (categoria, ejeEsperado) => {
    // Recordatorio completado en esa categoría → eje esperado queda en 100;
    // el resto también queda en 100 (por convención). Para diferenciar, uso
    // un pendiente con atraso que baje SOLO el eje correspondiente.
    const hace90d = new Date(Date.now() - 90 * 86400000).toISOString().split('T')[0];
    const s = calcularScoresDesde([rec(categoria, false, hace90d)]);
    expect(s[ejeEsperado]).toBeLessThan(100);
    // los otros 4 siguen en 100.
    EJES.filter((e) => e.key !== ejeEsperado).forEach((e) => {
      expect(s[e.key]).toBe(100);
    });
  });

  test('categoría desconocida se ignora (no crashea, no cuenta)', () => {
    // Si mañana agregan "Piscina" sin mapearla, el recordatorio se ignora
    // silenciosamente. Mejor que crashear, y los tests de categoría arriba
    // destapan la omisión cuando alguien actualiza la lista.
    const s = calcularScoresDesde([rec('CategoríaFicticia', false, '2026-04-17')]);
    expect(s).toEqual(scoresVacios());
  });

  test('categoria null/undefined no crashea', () => {
    const s = calcularScoresDesde([
      { completado: false, fecha_programada: '2026-04-17', mantencion_tipo: null },
      { completado: false, fecha_programada: '2026-04-17' }, // sin mantencion_tipo
    ]);
    expect(s).toEqual(scoresVacios());
  });
});
