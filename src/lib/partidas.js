// src/lib/partidas.js
// Helper que normaliza la relación entre `partida` (lo que el cliente reporta,
// granular) y `especialidad` (la categoría del supervisor, agrupadora).
//
// El campo `casos_postventa.partida` se guarda con valores granulares como
// 'Estructura', 'Sanitario', 'Pinturas', etc. Pero los componentes de cierre
// (ChecklistRecepcion, ChecklistQC) tienen sus ítems específicos organizados
// por especialidad (Estructural, Instalaciones, Terminaciones, ...).
//
// Sin este mapping, los checklists muestran solo los ítems generales (4) y
// nunca cargan los 2 específicos de la categoría del caso.

const PARTIDA_A_ESPECIALIDAD = {
  // Estructural
  'Estructura':          'Estructural',
  'Estructural':         'Estructural',
  'Radier':              'Estructural',
  'Fisuras':             'Estructural',
  // Instalaciones
  'Sanitario':           'Instalaciones',
  'Eléctrico':           'Instalaciones',
  'Electrico':           'Instalaciones',
  'Gas':                 'Instalaciones',
  'Instalaciones':       'Instalaciones',
  // Terminaciones
  'Pinturas':            'Terminaciones',
  'Grifería':            'Terminaciones',
  'Griferia':            'Terminaciones',
  'Terminaciones':       'Terminaciones',
  // Categorías que ya vienen con su nombre canónico
  'Impermeabilización':  'Impermeabilización',
  'Impermeabilizacion':  'Impermeabilización',
  'Filtración':          'Impermeabilización',
  'Filtracion':          'Impermeabilización',
  'Carpintería':         'Carpintería',
  'Carpinteria':         'Carpintería',
  'Climatización':       'Climatización',
  'Climatizacion':       'Climatización',
};

/**
 * Devuelve la especialidad correspondiente a una partida.
 * Si la partida ya viene como especialidad, la devuelve igual.
 * Si no se encuentra (caso 'Otro' o nuevo), devuelve null para que el caller
 * decida fallback (típicamente: solo mostrar ítems generales).
 */
export function partidaAEspecialidad(partida) {
  if (!partida) return null;
  return PARTIDA_A_ESPECIALIDAD[partida] ?? null;
}

// ── Colores por partida ─────────────────────────────────────────────────────
// Catálogo único de colores para gráficos / pies / barras / leyendas. Antes
// vivía duplicado en AdminInspecciones, Dashboard, MiDashboard, etc — cuando
// agregabas una partida nueva tenías que tocar N archivos. Ahora es 1.

export const PARTIDA_COLOR = {
  // Instalaciones
  'Sanitario':           '#3B82F6',
  'Eléctrico':           '#F59E0B',
  'Electrico':           '#F59E0B',
  'Gas':                 '#EF4444',
  'Instalación de gas':  '#DC2626',
  'Gasfitería':          '#2563EB',
  'Instalaciones':       '#3B82F6',
  // Estructural
  'Estructura':          '#8B5CF6',
  'Estructural':         '#8B5CF6',
  'Radier':              '#6366F1',
  'Fisuras':             '#7C3AED',
  // Terminaciones
  'Pinturas':            '#EC4899',
  'Pintura':             '#EC4899',
  'Pisos':               '#06B6D4',
  'Cerámicas':           '#14B8A6',
  'Quincallería':        '#A855F7',
  'Grifería':            '#0891B2',
  'Griferia':            '#0891B2',
  'Terminaciones':       '#EC4899',
  // Carpintería
  'Puertas':             '#84CC16',
  'Muebles':             '#F97316',
  'Carpintería':         '#84CC16',
  'Carpinteria':         '#84CC16',
  // Impermeabilización
  'Techumbre':           '#0EA5E9',
  'Filtración':          '#0EA5E9',
  'Filtracion':          '#0EA5E9',
  'Humedad':             '#0284C7',
  'Impermeabilización':  '#0EA5E9',
  // Climatización
  'Climatización':       '#0D9488',
  'Climatizacion':       '#0D9488',
  // Fallback
  'Otro':                '#94A3B8',
};

/** Devuelve color HEX para una partida; fallback gris si desconocida. */
export function colorDePartida(partida) {
  return PARTIDA_COLOR[partida] || '#94A3B8';
}
