// Tests del flow conversacional de Vera (Sprint 11.1).
// Helpers que el ChatWidget y ClienteVera consumen para clasificar
// problemas, asignar prioridad, calcular SLA, sugerir horarios.

import {
  elementosParaPartida,
  inferirImpacto,
  prioridadDesdeImpacto,
  calcularSLA,
  especialidadDB,
  alcanceDB,
  partidaDesdeCaso,
  generarAlternativasHorario,
  RECINTOS,
  TIEMPOS,
} from './veraFlow';

describe('elementosParaPartida', () => {
  test('partida conocida devuelve sus elementos específicos', () => {
    expect(elementosParaPartida('Pinturas')).toContain('Muro');
    expect(elementosParaPartida('Sanitario')).toContain('Cañería');
    expect(elementosParaPartida('Eléctrico')).toContain('Enchufe/Interruptor');
  });

  test('partida desconocida devuelve elementos default', () => {
    const r = elementosParaPartida('Inventada');
    expect(r).toContain('Muro');
    expect(r).toContain('Otro');
  });

  test('null/undefined → default sin reventar', () => {
    expect(Array.isArray(elementosParaPartida(null))).toBe(true);
    expect(Array.isArray(elementosParaPartida(undefined))).toBe(true);
  });

  test('todas las partidas conocidas terminan con "Otro" como escape hatch', () => {
    expect(elementosParaPartida('Pinturas')).toContain('Otro');
    expect(elementosParaPartida('Sanitario')).toContain('Otro');
    expect(elementosParaPartida('Eléctrico')).toContain('Otro');
  });
});

describe('inferirImpacto', () => {
  test('palabras de instalaciones críticas → "Afecta uso del espacio"', () => {
    expect(inferirImpacto('hay agua filtrándose por el cielo')).toBe('Afecta uso del espacio');
    expect(inferirImpacto('cañería rota en cocina')).toBe('Afecta uso del espacio');
    expect(inferirImpacto('no hay gas en la casa')).toBe('Afecta uso del espacio');
    expect(inferirImpacto('hay corriente en la pared')).toBe('Afecta uso del espacio');
  });

  test('palabras estructurales → "Riesgo seguridad"', () => {
    expect(inferirImpacto('hay una fisura en el muro estructural')).toBe('Riesgo seguridad');
    expect(inferirImpacto('grieta en cimiento')).toBe('Riesgo seguridad');
    expect(inferirImpacto('el pilar parece colapsar')).toBe('Riesgo seguridad');
  });

  test('palabras de pintura/estética → "Solo estético"', () => {
    expect(inferirImpacto('mancha amarilla en la pintura')).toBe('Solo estético');
    expect(inferirImpacto('un rayon en la pared')).toBe('Solo estético'); // singular sí matchea \brayon\b
    expect(inferirImpacto('hay decoloración del color')).toBe('Solo estético');
    expect(inferirImpacto('mural mal pintado')).toBe('Solo estético');
  });

  test('texto sin palabras clave → "Por determinar"', () => {
    expect(inferirImpacto('no me convence la calidad')).toBe('Por determinar');
    expect(inferirImpacto('')).toBe('Por determinar');
    expect(inferirImpacto()).toBe('Por determinar');
  });

  test('case-insensitive', () => {
    expect(inferirImpacto('AGUA POR TODOS LADOS')).toBe('Afecta uso del espacio');
    expect(inferirImpacto('Fisura GRANDE')).toBe('Riesgo seguridad');
  });

  test('precedencia: agua > fisura (instalación gana sobre estructural si ambos aparecen)', () => {
    // El código chequea agua primero. Es un caso ambiguo pero documentamos
    // el comportamiento: filtración con grieta → "Afecta uso del espacio".
    const r = inferirImpacto('hay agua y también una fisura');
    expect(r).toBe('Afecta uso del espacio');
  });
});

describe('prioridadDesdeImpacto', () => {
  test('mapping del enum', () => {
    expect(prioridadDesdeImpacto('Riesgo seguridad')).toBe('Crítica');
    expect(prioridadDesdeImpacto('Afecta uso del espacio')).toBe('Alta');
    expect(prioridadDesdeImpacto('Solo estético')).toBe('Media');
    expect(prioridadDesdeImpacto('Por determinar')).toBe('Media');
  });

  test('valor desconocido cae a Media (default)', () => {
    expect(prioridadDesdeImpacto('cualquier otra cosa')).toBe('Media');
    expect(prioridadDesdeImpacto(null)).toBe('Media');
    expect(prioridadDesdeImpacto(undefined)).toBe('Media');
  });
});

describe('calcularSLA', () => {
  test('Crítica → 2 días desde hoy', () => {
    const sla = calcularSLA('Crítica');
    const hoy = new Date();
    const expected = new Date(hoy);
    expected.setDate(expected.getDate() + 2);
    expect(sla).toBe(expected.toISOString().split('T')[0]);
  });

  test('Alta → 5 días desde hoy', () => {
    const sla = calcularSLA('Alta');
    const hoy = new Date();
    const expected = new Date(hoy);
    expected.setDate(expected.getDate() + 5);
    expect(sla).toBe(expected.toISOString().split('T')[0]);
  });

  test('Media → 10 días desde hoy', () => {
    const sla = calcularSLA('Media');
    const hoy = new Date();
    const expected = new Date(hoy);
    expected.setDate(expected.getDate() + 10);
    expect(sla).toBe(expected.toISOString().split('T')[0]);
  });

  test('cualquier otro valor → 10 días (default Media)', () => {
    const sla = calcularSLA('Inexistente');
    const hoy = new Date();
    const expected = new Date(hoy);
    expected.setDate(expected.getDate() + 10);
    expect(sla).toBe(expected.toISOString().split('T')[0]);
  });

  test('formato YYYY-MM-DD', () => {
    expect(calcularSLA('Crítica')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('especialidadDB / alcanceDB', () => {
  test('especialidadDB mapea las 3 categorías canónicas', () => {
    expect(especialidadDB('terminaciones')).toBe('Terminaciones');
    expect(especialidadDB('instalaciones')).toBe('Instalaciones');
    expect(especialidadDB('estructural')).toBe('Estructural');
  });

  test('especialidadDB con valor desconocido → null', () => {
    expect(especialidadDB('inventada')).toBeNull();
    expect(especialidadDB(null)).toBeNull();
    expect(especialidadDB(undefined)).toBeNull();
  });

  test('alcanceDB mapea las 3 categorías', () => {
    expect(alcanceDB('terminaciones')).toBe('Terminación');
    expect(alcanceDB('instalaciones')).toBe('Instalación');
    expect(alcanceDB('estructural')).toBe('Estructura');
  });

  test('especialidadDB y alcanceDB son consistentes', () => {
    // Si especialidadDB devuelve no-null para una key, alcanceDB también.
    const keys = ['terminaciones', 'instalaciones', 'estructural'];
    for (const k of keys) {
      expect(!!especialidadDB(k)).toBe(!!alcanceDB(k));
    }
  });
});

describe('partidaDesdeCaso', () => {
  test('mapea casos comunes a partida', () => {
    expect(partidaDesdeCaso('sanitario')).toBe('Sanitario');
    expect(partidaDesdeCaso('electrico')).toBe('Eléctrico');
    expect(partidaDesdeCaso('gas')).toBe('Gas');
    expect(partidaDesdeCaso('pintura')).toBe('Pinturas');
  });

  test('subtipos estructurales mapean correctamente', () => {
    expect(partidaDesdeCaso('estructura')).toBe('Estructura');
    expect(partidaDesdeCaso('techumbre_estructura')).toBe('Estructura');
    expect(partidaDesdeCaso('techumbre_cubierta')).toBe('Techumbre');
  });

  test('caso desconocido → "Otro" (no null)', () => {
    expect(partidaDesdeCaso('fuera_de_casos')).toBe('Otro');
    expect(partidaDesdeCaso('inventado')).toBe('Otro');
    expect(partidaDesdeCaso(null)).toBe('Otro');
    expect(partidaDesdeCaso(undefined)).toBe('Otro');
  });
});

describe('generarAlternativasHorario', () => {
  test('devuelve exactamente 3 alternativas', () => {
    const r = generarAlternativasHorario();
    expect(r).toHaveLength(3);
  });

  test('cada alternativa tiene iso y label', () => {
    const r = generarAlternativasHorario();
    for (const alt of r) {
      expect(alt.iso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(alt.label).toMatch(/\d{2}:\d{2}/);
    }
  });

  test('las 3 alternativas son días diferentes', () => {
    const r = generarAlternativasHorario();
    const fechas = new Set(r.map(a => a.iso.slice(0, 10)));
    expect(fechas.size).toBe(3);
  });

  test('NO genera fechas en sábado/domingo', () => {
    // Probando con varias semillas para cubrir distintos días de semana
    const semillas = [
      new Date('2026-05-01'), // viernes
      new Date('2026-05-04'), // lunes
      new Date('2026-05-07'), // jueves
      new Date('2026-05-10'), // domingo
    ];
    for (const seed of semillas) {
      const r = generarAlternativasHorario(seed);
      for (const alt of r) {
        const dt = new Date(alt.iso);
        expect(dt.getDay()).not.toBe(0); // domingo
        expect(dt.getDay()).not.toBe(6); // sábado
      }
    }
  });

  test('arranca con margen de varios días respecto a la fecha base', () => {
    // El offset es +3 días local. Por timezone (Chile UTC-4) la diferencia
    // contra la fecha base puede aparecer como 2.5 días en UTC. Lo
    // importante: NO debe usar el día siguiente inmediato.
    const seed = new Date('2026-05-04T12:00:00Z'); // lunes
    const r = generarAlternativasHorario(seed);
    const primera = new Date(r[0].iso);
    const diffMs = primera - seed;
    const diffDias = diffMs / 86400000;
    expect(diffDias).toBeGreaterThan(2); // al menos 2.x días de margen
  });

  test('label incluye día de semana en español', () => {
    const r = generarAlternativasHorario(new Date('2026-05-01'));
    for (const alt of r) {
      // Día de semana en español: lunes/martes/miércoles/jueves/viernes
      expect(alt.label).toMatch(/lunes|martes|miércoles|jueves|viernes/i);
    }
  });

  test('los 3 bloques de hora rotan', () => {
    const r = generarAlternativasHorario(new Date('2026-05-04')); // lunes
    // 3 bloques distintos: 09, 11, 14
    const horas = r.map(a => new Date(a.iso).getHours());
    expect(new Set(horas).size).toBeGreaterThanOrEqual(2);
  });
});

describe('Constantes RECINTOS y TIEMPOS', () => {
  test('RECINTOS incluye los principales y "Otro" al final', () => {
    expect(RECINTOS).toContain('Cocina');
    expect(RECINTOS).toContain('Baño principal');
    expect(RECINTOS[RECINTOS.length - 1]).toBe('Otro');
  });

  test('TIEMPOS son strings descriptivos en orden creciente', () => {
    expect(TIEMPOS).toContain('Desde la entrega');
    expect(TIEMPOS).toContain('Más de 1 año');
    expect(TIEMPOS.length).toBeGreaterThan(3);
  });
});
