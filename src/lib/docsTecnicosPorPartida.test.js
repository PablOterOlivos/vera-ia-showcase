import {
  tiposRelevantes,
  filtrarDocsPorPartida,
  FALLBACK,
  PARTIDA_A_TECNICOS,
} from './docsTecnicosPorPartida';

describe('docsTecnicosPorPartida — tiposRelevantes', () => {
  test('partidas sanitarias incluyen gas y sala de bombas', () => {
    const tipos = tiposRelevantes('Sanitario');
    expect(tipos).toContain('tecnico_red_gas');
    expect(tipos).toContain('tecnico_sala_bombas');
    expect(tipos).toContain('tecnico_planos_viviendas');
  });

  test('partidas eléctricas no incluyen gas (false positive guard)', () => {
    const tipos = tiposRelevantes('Eléctrico');
    expect(tipos).not.toContain('tecnico_red_gas');
    expect(tipos).not.toContain('tecnico_sala_bombas');
  });

  test('estructura incluye planos de condominio (no solo de vivienda)', () => {
    const tipos = tiposRelevantes('Estructura');
    expect(tipos).toContain('tecnico_planos_condominio');
  });

  test('partida desconocida usa fallback', () => {
    const tipos = tiposRelevantes('Algo Inventado XYZ');
    expect(tipos).toEqual(FALLBACK);
  });

  test('partida nula usa fallback', () => {
    expect(tiposRelevantes(null)).toEqual(FALLBACK);
    expect(tiposRelevantes(undefined)).toEqual(FALLBACK);
    expect(tiposRelevantes('')).toEqual(FALLBACK);
  });

  test('prioridad Crítica añade plan de emergencia', () => {
    const tipos = tiposRelevantes('Sanitario', 'Crítica');
    expect(tipos).toContain('tecnico_plan_emergencia');
    // y mantiene los técnicos originales
    expect(tipos).toContain('tecnico_red_gas');
  });

  test('prioridad no-Crítica NO añade plan de emergencia', () => {
    expect(tiposRelevantes('Sanitario', 'Alta')).not.toContain('tecnico_plan_emergencia');
    expect(tiposRelevantes('Sanitario', 'Media')).not.toContain('tecnico_plan_emergencia');
  });

  test('cada partida en PARTIDA_A_TECNICOS resuelve a lista no vacía', () => {
    for (const partida of Object.keys(PARTIDA_A_TECNICOS)) {
      const t = tiposRelevantes(partida);
      expect(Array.isArray(t)).toBe(true);
      expect(t.length).toBeGreaterThan(0);
    }
  });

  test('cada tipo retornado empieza con tecnico_', () => {
    for (const partida of Object.keys(PARTIDA_A_TECNICOS)) {
      const t = tiposRelevantes(partida);
      for (const tipo of t) {
        expect(tipo.startsWith('tecnico_')).toBe(true);
      }
    }
  });
});

describe('docsTecnicosPorPartida — filtrarDocsPorPartida', () => {
  const docsFake = [
    { id: 'a', tipo: 'tecnico_planos_viviendas',  nombre_archivo: 'planos.pdf' },
    { id: 'b', tipo: 'tecnico_red_gas',           nombre_archivo: 'gas.pdf' },
    { id: 'c', tipo: 'tecnico_planos_condominio', nombre_archivo: 'condo.pdf' },
    { id: 'd', tipo: 'dpa_firmado',               nombre_archivo: 'dpa.pdf' },
    { id: 'e', tipo: 'planilla_propietarios',     nombre_archivo: 'prop.csv' },
  ];

  test('Sanitario filtra DPA y planillas', () => {
    const out = filtrarDocsPorPartida(docsFake, 'Sanitario');
    const ids = out.map(d => d.id);
    expect(ids).toContain('a'); // planos vivienda
    expect(ids).toContain('b'); // red gas
    expect(ids).not.toContain('d'); // DPA NUNCA
    expect(ids).not.toContain('e'); // planillas NUNCA
  });

  test('Estructura incluye planos de condominio', () => {
    const out = filtrarDocsPorPartida(docsFake, 'Estructura');
    expect(out.map(d => d.id)).toContain('c');
  });

  test('docs vacíos retorna vacío', () => {
    expect(filtrarDocsPorPartida([], 'Sanitario')).toEqual([]);
    expect(filtrarDocsPorPartida(null, 'Sanitario')).toEqual([]);
    expect(filtrarDocsPorPartida(undefined, 'Sanitario')).toEqual([]);
  });
});
