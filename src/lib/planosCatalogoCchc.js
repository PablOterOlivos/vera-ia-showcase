// ──────────────────────────────────────────────────────────────────────────
// Catálogo CChC de planos comunes obligatorios.
//
// Anexo N°4 de la Guía de Entrega de Espacios Comunes (Cámara Chilena de la
// Construcción). Son los 14 planos que el primer comité de administración
// debe recibir de la inmobiliaria al momento de la entrega.
//
// `slug` es el identificador estable que se guarda en planos.subtipo_cchc.
// No renombrar slugs una vez en producción — se romperían los gaps calculados.
// Para ampliar (planos opcionales: estacionamientos subterráneos, piscina,
// terrazas, etc.) agregar al final de la lista con slug nuevo.
// ──────────────────────────────────────────────────────────────────────────

export const CATALOGO_CCHC = [
  { slug: 'arquitectura',       nombre: 'Planos de arquitectura',                        categoria: 'Arquitectura'  },
  { slug: 'alcantarillado',     nombre: 'Plano de alcantarillado',                       categoria: 'Sanitario'     },
  { slug: 'aguas_lluvias',      nombre: 'Plano de aguas lluvias',                        categoria: 'Sanitario'     },
  { slug: 'agua_potable',       nombre: 'Plano de agua potable fría y caliente',         categoria: 'Sanitario'     },
  { slug: 'electrico',          nombre: 'Plano de instalación eléctrica',                categoria: 'Eléctrico'     },
  { slug: 'corrientes_debiles', nombre: 'Plano de proyecto corrientes débiles',          categoria: 'Eléctrico'     },
  { slug: 'ventilacion',        nombre: 'Plano de ventilación',                          categoria: 'Ventilación'   },
  { slug: 'gas',                nombre: 'Plano de gas',                                  categoria: 'Gas'           },
  { slug: 'red_seca',           nombre: 'Plano de red seca',                             categoria: 'Incendio'      },
  { slug: 'basura',             nombre: 'Plano instalaciones y sala de basura',          categoria: 'Servicios'     },
  { slug: 'calefaccion',        nombre: 'Plano de calefacción y central agua caliente',  categoria: 'Climatización' },
  { slug: 'ascensores',         nombre: 'Plano de ascensores y sala de máquinas',        categoria: 'Transporte'    },
  { slug: 'lavanderia',         nombre: 'Plano de sala de lavandería',                   categoria: 'Servicios'     },
  { slug: 'sanitarias',         nombre: 'Plano instalaciones sanitarias',                categoria: 'Sanitario'     },
];

// Útil para UI: lista única de categorías del catálogo, en el orden en que
// aparecen por primera vez en CATALOGO_CCHC.
export const CATEGORIAS_CCHC = Array.from(
  new Set(CATALOGO_CCHC.map((c) => c.categoria))
);

// Lookup O(1) por slug
export const CATALOGO_CCHC_POR_SLUG = Object.freeze(
  Object.fromEntries(CATALOGO_CCHC.map((c) => [c.slug, c]))
);

// ──────────────────────────────────────────────────────────────────────────
// Mapa partida (árbol de decisión) → slug CChC.
//
// El árbol usa strings libres como 'Sanitario', 'Eléctrico', 'Techumbre'.
// Para el link cruzado desde un caso al repositorio de planos mapeamos a
// un slug del catálogo. Match por keyword sobre el string normalizado
// (minúsculas, sin acentos). Fallback: 'arquitectura'.
// ──────────────────────────────────────────────────────────────────────────

const PARTIDA_KEYWORDS = [
  // orden importa: matches más específicos primero
  { kw: ['alcantarill'],                            slug: 'alcantarillado' },
  { kw: ['aguas lluvia', 'lluvia'],                 slug: 'aguas_lluvias'  },
  { kw: ['agua potable', 'grifer', 'gasfiter'],     slug: 'agua_potable'   },
  { kw: ['red seca', 'incend'],                     slug: 'red_seca'       },
  { kw: ['gas', 'calefon'],                         slug: 'gas'            },
  { kw: ['calefac'],                                slug: 'calefaccion'    },
  { kw: ['ventilaci', 'extracci'],                  slug: 'ventilacion'    },
  { kw: ['citof', 'corrientes deb', 'debil'],       slug: 'corrientes_debiles' },
  { kw: ['electric'],                               slug: 'electrico'      },
  { kw: ['ascensor'],                               slug: 'ascensores'     },
  { kw: ['basura'],                                 slug: 'basura'         },
  { kw: ['lavander'],                               slug: 'lavanderia'     },
  { kw: ['sanitar'],                                slug: 'sanitarias'     },
];

function normalizar(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Dada una partida del árbol (ej: 'Sanitario', 'Eléctrico', 'Red agua
 * potable'), devuelve el slug del catálogo CChC más relevante para el link
 * cruzado al repositorio de planos. Fallback: 'arquitectura'.
 *
 * @param {string} partida
 * @returns {string} slug del catálogo CChC
 */
export function partidaToCchcSlug(partida) {
  const n = normalizar(partida);
  if (!n) return 'arquitectura';
  for (const { kw, slug } of PARTIDA_KEYWORDS) {
    if (kw.some((k) => n.includes(normalizar(k)))) return slug;
  }
  return 'arquitectura';
}
