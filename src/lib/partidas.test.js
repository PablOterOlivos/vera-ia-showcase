// Tests del catálogo de partidas y su mapeo a especialidad.
// Crítico para los checklists de recepción y QC: si el mapeo se rompe,
// los ítems específicos de la especialidad no aparecen.

import { partidaAEspecialidad, colorDePartida, PARTIDA_COLOR } from './partidas';

describe('partidaAEspecialidad', () => {
  test('mapea partidas de Instalaciones', () => {
    expect(partidaAEspecialidad('Sanitario')).toBe('Instalaciones');
    expect(partidaAEspecialidad('Eléctrico')).toBe('Instalaciones');
    expect(partidaAEspecialidad('Gas')).toBe('Instalaciones');
    expect(partidaAEspecialidad('Instalaciones')).toBe('Instalaciones');
  });

  test('mapea partidas de Estructural', () => {
    expect(partidaAEspecialidad('Estructura')).toBe('Estructural');
    expect(partidaAEspecialidad('Estructural')).toBe('Estructural');
    expect(partidaAEspecialidad('Radier')).toBe('Estructural');
    expect(partidaAEspecialidad('Fisuras')).toBe('Estructural');
  });

  test('mapea partidas de Terminaciones', () => {
    expect(partidaAEspecialidad('Pinturas')).toBe('Terminaciones');
    expect(partidaAEspecialidad('Grifería')).toBe('Terminaciones');
    expect(partidaAEspecialidad('Terminaciones')).toBe('Terminaciones');
  });

  test('mapea partidas que ya son canónicas (identidad)', () => {
    expect(partidaAEspecialidad('Impermeabilización')).toBe('Impermeabilización');
    expect(partidaAEspecialidad('Carpintería')).toBe('Carpintería');
    expect(partidaAEspecialidad('Climatización')).toBe('Climatización');
  });

  test('Filtración (granular) mapea a Impermeabilización', () => {
    // El cliente reporta "filtración" como problema concreto, pero la
    // especialidad agrupadora es "Impermeabilización".
    expect(partidaAEspecialidad('Filtración')).toBe('Impermeabilización');
    expect(partidaAEspecialidad('Filtracion')).toBe('Impermeabilización'); // sin tilde
  });

  test('tolera ASCII sin tilde (datos legacy)', () => {
    // Algunos datos antiguos vinieron sin tildes (CSV en Windows-1252).
    // El mapeo debe ser tolerante.
    expect(partidaAEspecialidad('Electrico')).toBe('Instalaciones');
    expect(partidaAEspecialidad('Griferia')).toBe('Terminaciones');
    expect(partidaAEspecialidad('Carpinteria')).toBe('Carpintería');
    expect(partidaAEspecialidad('Climatizacion')).toBe('Climatización');
    expect(partidaAEspecialidad('Impermeabilizacion')).toBe('Impermeabilización');
  });

  test('null/undefined/string vacío → null (caller decide fallback)', () => {
    expect(partidaAEspecialidad(null)).toBeNull();
    expect(partidaAEspecialidad(undefined)).toBeNull();
    expect(partidaAEspecialidad('')).toBeNull();
  });

  test('partida desconocida → null', () => {
    // 'Otro' o categorías nuevas no listadas devuelven null para que el
    // caller use fallback (mostrar solo ítems generales del checklist).
    expect(partidaAEspecialidad('Otro')).toBeNull();
    expect(partidaAEspecialidad('Domótica')).toBeNull();
    expect(partidaAEspecialidad('CategoríaInventada')).toBeNull();
  });

  test('case sensitive (matchea como está en BD)', () => {
    // Los valores en BD son siempre con la primera mayúscula. Si llega
    // 'sanitario' (todo lower) NO se mapea — eso indicaría un bug aguas
    // arriba que conviene destapar.
    expect(partidaAEspecialidad('sanitario')).toBeNull();
    expect(partidaAEspecialidad('SANITARIO')).toBeNull();
  });
});

describe('colorDePartida', () => {
  test('devuelve color hex para partidas conocidas', () => {
    expect(colorDePartida('Sanitario')).toMatch(/^#[0-9A-F]{6}$/i);
    expect(colorDePartida('Eléctrico')).toMatch(/^#[0-9A-F]{6}$/i);
    expect(colorDePartida('Filtración')).toMatch(/^#[0-9A-F]{6}$/i);
  });

  test('devuelve gris fallback para desconocidas', () => {
    expect(colorDePartida('CategoríaInventada')).toBe('#94A3B8');
    expect(colorDePartida(null)).toBe('#94A3B8');
    expect(colorDePartida(undefined)).toBe('#94A3B8');
    expect(colorDePartida('')).toBe('#94A3B8');
  });

  test('mismas variantes tienen color consistente (con/sin tilde)', () => {
    expect(colorDePartida('Eléctrico')).toBe(colorDePartida('Electrico'));
    expect(colorDePartida('Filtración')).toBe(colorDePartida('Filtracion'));
    expect(colorDePartida('Grifería')).toBe(colorDePartida('Griferia'));
    expect(colorDePartida('Carpintería')).toBe(colorDePartida('Carpinteria'));
  });

  test('todos los valores del catálogo PARTIDA_COLOR son hex válidos', () => {
    for (const [partida, color] of Object.entries(PARTIDA_COLOR)) {
      expect(color).toMatch(/^#[0-9A-F]{6}$/i);
    }
  });

  test('partidas comunes tienen colores diferenciables (no todas iguales)', () => {
    const colores = ['Sanitario', 'Eléctrico', 'Estructura', 'Pinturas', 'Filtración']
      .map(colorDePartida);
    const unicos = new Set(colores);
    expect(unicos.size).toBeGreaterThan(3); // al menos 4 colores distintos
  });
});

describe('Coherencia de catálogo', () => {
  test('cada partida en mapeo a especialidad también tiene color asignado', () => {
    // Si una partida tiene mapping pero no tiene color, los gráficos
    // van a mostrarla como gris fallback. Es cosmético pero conviene
    // detectarlo.
    const partidasConMapeo = [
      'Sanitario', 'Eléctrico', 'Gas', 'Estructura', 'Estructural',
      'Pinturas', 'Grifería', 'Filtración', 'Carpintería', 'Climatización',
    ];
    const sinColor = partidasConMapeo.filter(p => !PARTIDA_COLOR[p]);
    expect(sinColor).toEqual([]);
  });
});
