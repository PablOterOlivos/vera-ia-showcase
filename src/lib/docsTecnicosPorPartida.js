// ──────────────────────────────────────────────────────────────────────────
// Mapping partida del caso → tipos de documentos técnicos del proyecto
// que conviene mostrar en el detalle del caso.
//
// Lógica: cuando un propietario reporta una falla en "Sanitario" o
// "Instalaciones sanitarias", Vera y el maestro deberían ver los planos
// de gas, sala de bombas y de la vivienda como referencia técnica antes
// de ir a terreno. Esto reduce viajes, mejora la primera visita y permite
// que el cliente vea la documentación oficial vinculada a su problema.
//
// Si la partida no está mapeada o es "Otro", devolvemos un set mínimo
// (planos vivienda + EETT) que aplica a cualquier reparación.
// ──────────────────────────────────────────────────────────────────────────

export const FALLBACK = ['tecnico_planos_viviendas', 'tecnico_eett'];

// Normalización de partidas: misma idea con distintos nombres en BD
// (vinieron de imports y de la UI manual a lo largo de los sprints).
export const PARTIDA_A_TECNICOS = {
  // Sanitario / fontanería / gas
  'Sanitario':                ['tecnico_planos_viviendas', 'tecnico_red_gas', 'tecnico_sala_bombas', 'tecnico_eett'],
  'Instalaciones sanitarias': ['tecnico_planos_viviendas', 'tecnico_red_gas', 'tecnico_sala_bombas', 'tecnico_eett'],
  'Gas':                      ['tecnico_red_gas', 'tecnico_planos_viviendas', 'tecnico_eett'],

  // Eléctrico
  'Eléctrico':                ['tecnico_planos_viviendas', 'tecnico_eett'],
  'Instalaciones eléctricas': ['tecnico_planos_viviendas', 'tecnico_eett'],

  // Climatización (HVAC)
  'Climatización':            ['tecnico_planos_viviendas', 'tecnico_eett'],

  // Estructura
  'Estructura':               ['tecnico_planos_viviendas', 'tecnico_planos_condominio', 'tecnico_eett'],
  'Estructural':              ['tecnico_planos_viviendas', 'tecnico_planos_condominio', 'tecnico_eett'],
  'Radier':                   ['tecnico_planos_viviendas', 'tecnico_eett'],

  // Impermeabilización / techumbre
  'Impermeabilización':       ['tecnico_planos_viviendas', 'tecnico_planos_condominio', 'tecnico_eett'],
  'Techumbre':                ['tecnico_planos_viviendas', 'tecnico_planos_condominio'],

  // Terminaciones / pinturas / carpintería
  'Terminaciones':            ['tecnico_planos_viviendas', 'tecnico_eett'],
  'Pinturas':                 ['tecnico_eett'],
  'Carpintería':              ['tecnico_planos_viviendas', 'tecnico_eett'],
  'Vidriería':                ['tecnico_eett'],
  'Quincallería':             ['tecnico_eett'],
  'Pisos':                    ['tecnico_planos_viviendas', 'tecnico_eett'],
  'Cerámicas':                ['tecnico_eett'],
  'Puertas':                  ['tecnico_eett'],

  // Casos especiales: cualquier emergencia debería mostrar plan de emergencia
  // (lo agrega aparte el caller si la prioridad es Crítica)
};

/**
 * Devuelve los tipos de documentos técnicos relevantes para una partida.
 * Si la partida no está mapeada o es nula, devuelve fallback (planos vivienda + EETT).
 *
 * @param {string} partida — texto de la partida del caso
 * @param {string} [prioridad] — si es 'Crítica', agrega plan de emergencia
 * @returns {string[]} array de tipos `tecnico_*`
 */
export function tiposRelevantes(partida, prioridad) {
  const base = (partida && PARTIDA_A_TECNICOS[partida]) || FALLBACK;
  if (prioridad === 'Crítica') {
    return Array.from(new Set([...base, 'tecnico_plan_emergencia']));
  }
  return base;
}

/**
 * Filtra una lista de documentos (resultado de listar_documentos_cliente
 * o equivalente) dejando solo los que aplican a la partida del caso.
 *
 * @param {Array} docs — lista de documentos con campos .tipo
 * @param {string} partida — partida del caso
 * @param {string} [prioridad]
 * @returns {Array} subconjunto de docs filtrado
 */
export function filtrarDocsPorPartida(docs, partida, prioridad) {
  if (!Array.isArray(docs) || docs.length === 0) return [];
  const tipos = new Set(tiposRelevantes(partida, prioridad));
  return docs.filter(d => d.tipo && tipos.has(d.tipo));
}
