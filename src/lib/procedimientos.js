// ── Vera.ia · Catálogo de procedimientos de reparación ───────────────────────
// Sprint 3.3 — Catálogo de reparaciones por especialidad
//
// Campos por procedimiento:
//   id          — código único
//   partida     — DEPRECADO en nombre, en realidad es la ESPECIALIDAD agrupadora.
//                 Valores: Terminaciones | Instalaciones | Estructural |
//                          Impermeabilización | Carpintería | Climatización
//                 (NO confundir con `casos_postventa.partida` que es granular:
//                  Pinturas, Sanitario, Estructura, Radier, etc.)
//   nombre      — descripción corta
//   materiales  — lista de materiales estándar
//   mano_obra_hrs — horas estimadas de mano de obra
//   plazo_dias  — días calendario típicos
//   complejidad — Baja | Media | Alta
// ──────────────────────────────────────────────────────────────────────────────

import { partidaAEspecialidad } from './partidas';

export const CATALOGO = [

  /* ── Terminaciones ────────────────────────────────────────────────────── */
  {
    id: 'T001',
    partida: 'Terminaciones',
    nombre: 'Reparación de fisura en muro interior',
    materiales: ['Masilla corrida', 'Pintura látex interior', 'Lija #120', 'Fijador acrílico'],
    mano_obra_hrs: 3,
    plazo_dias: 3,
    complejidad: 'Baja',
  },
  {
    id: 'T002',
    partida: 'Terminaciones',
    nombre: 'Reposición de baldosa o cerámica de piso',
    materiales: ['Cerámico o porcelana del mismo tipo', 'Adhesivo Flexcolor', 'Fragüe color original'],
    mano_obra_hrs: 4,
    plazo_dias: 5,
    complejidad: 'Media',
  },
  {
    id: 'T003',
    partida: 'Terminaciones',
    nombre: 'Reparación de pintura (muro o cielo)',
    materiales: ['Pintura látex interior', 'Lija #150', 'Cinta de enmascarar', 'Rodillo 9"'],
    mano_obra_hrs: 2,
    plazo_dias: 2,
    complejidad: 'Baja',
  },
  {
    id: 'T004',
    partida: 'Terminaciones',
    nombre: 'Reposición de piso laminado o vinílico',
    materiales: ['Piso del mismo tipo y color', 'Espuma acústica 3mm', 'Guata de instalación'],
    mano_obra_hrs: 5,
    plazo_dias: 5,
    complejidad: 'Media',
  },
  {
    id: 'T005',
    partida: 'Terminaciones',
    nombre: 'Sellado de juntas de dilatación',
    materiales: ['Sellador de poliuretano', 'Respaldo de junta PE', 'Espátula plástica'],
    mano_obra_hrs: 2,
    plazo_dias: 2,
    complejidad: 'Baja',
  },
  {
    id: 'T006',
    partida: 'Terminaciones',
    nombre: 'Reparación de estucoado en cielo',
    materiales: ['Estuco fino', 'Masilla corrida', 'Lija #180', 'Pintura cielo blanco'],
    mano_obra_hrs: 4,
    plazo_dias: 4,
    complejidad: 'Media',
  },
  {
    id: 'T007',
    partida: 'Terminaciones',
    nombre: 'Limpieza y sellado de manto de junta sanitaria',
    materiales: ['Sellador silicona neutro transparente', 'Alcohol isopropílico', 'Espátula'],
    mano_obra_hrs: 1,
    plazo_dias: 1,
    complejidad: 'Baja',
  },

  /* ── Instalaciones ────────────────────────────────────────────────────── */
  {
    id: 'I001',
    partida: 'Instalaciones',
    nombre: 'Reparación de fuga en cañería interna',
    materiales: ['Tubo PVC o cobre según proyecto', 'Uniones y adhesivo PVC', 'Cinta teflón'],
    mano_obra_hrs: 4,
    plazo_dias: 3,
    complejidad: 'Media',
  },
  {
    id: 'I002',
    partida: 'Instalaciones',
    nombre: 'Reposición de artefacto sanitario (llave o grifo)',
    materiales: ['Artefacto de igual o superior calidad', 'Teflón', 'Llaves de paso'],
    mano_obra_hrs: 2,
    plazo_dias: 2,
    complejidad: 'Baja',
  },
  {
    id: 'I003',
    partida: 'Instalaciones',
    nombre: 'Reparación eléctrica (enchufe o interruptor)',
    materiales: ['Caja empotrable', 'Enchufes/placas norma SEC', 'Cable 2,5 mm²'],
    mano_obra_hrs: 2,
    plazo_dias: 2,
    complejidad: 'Baja',
  },
  {
    id: 'I004',
    partida: 'Instalaciones',
    nombre: 'Revisión y limpieza de red agua fría/caliente',
    materiales: ['Filtros de malla', 'Material de limpieza', 'Herramientas'],
    mano_obra_hrs: 3,
    plazo_dias: 2,
    complejidad: 'Baja',
  },
  {
    id: 'I005',
    partida: 'Instalaciones',
    nombre: 'Corrección de sifón o trampa de alcantarillado',
    materiales: ['Sifón plástico 50 mm', 'Sellador PVC', 'Herramientas de gasfitería'],
    mano_obra_hrs: 2,
    plazo_dias: 1,
    complejidad: 'Baja',
  },

  /* ── Estructural ──────────────────────────────────────────────────────── */
  {
    id: 'E001',
    partida: 'Estructural',
    nombre: 'Inyección de fisura en muro de hormigón',
    materiales: ['Resina epoxi baja viscosidad', 'Boquillas inyectoras', 'Mezcla activadora'],
    mano_obra_hrs: 6,
    plazo_dias: 7,
    complejidad: 'Alta',
  },
  {
    id: 'E002',
    partida: 'Estructural',
    nombre: 'Reparación de fisura estructural activa',
    materiales: ['Resina epóxica flexible', 'Malla GFRC 160 g/m²', 'Mortero de reparación estructural'],
    mano_obra_hrs: 8,
    plazo_dias: 10,
    complejidad: 'Alta',
  },
  {
    id: 'E003',
    partida: 'Estructural',
    nombre: 'Consolidación de losa o fisura de cielo estructural',
    materiales: ['Resina epoxi', 'Mortero de reparación', 'Estuco fino de terminación'],
    mano_obra_hrs: 6,
    plazo_dias: 7,
    complejidad: 'Alta',
  },
  {
    id: 'E004',
    partida: 'Estructural',
    nombre: 'Diagnóstico estructural + peritaje técnico',
    materiales: ['Medidor de fisuras (fisurometría)', 'Informe técnico escrito'],
    mano_obra_hrs: 4,
    plazo_dias: 5,
    complejidad: 'Alta',
  },

  /* ── Impermeabilización ───────────────────────────────────────────────── */
  {
    id: 'IM001',
    partida: 'Impermeabilización',
    nombre: 'Impermeabilización de cubierta o terraza',
    materiales: ['Membrana asfáltica 4 mm', 'Imprimante bituminoso', 'Soplete industrial'],
    mano_obra_hrs: 8,
    plazo_dias: 7,
    complejidad: 'Alta',
  },
  {
    id: 'IM002',
    partida: 'Impermeabilización',
    nombre: 'Sellado de fisura con humedad filtrada',
    materiales: ['Impermeabilizante elástico', 'Mortero hidráulico de fraguado rápido', 'Malla de fibra de vidrio'],
    mano_obra_hrs: 5,
    plazo_dias: 5,
    complejidad: 'Media',
  },
  {
    id: 'IM003',
    partida: 'Impermeabilización',
    nombre: 'Reparación de impermeabilización en baño o cocina',
    materiales: ['Pintura impermeabilizante bi-componente', 'Mortero impermeabilizante', 'Lámina de polietileno'],
    mano_obra_hrs: 4,
    plazo_dias: 4,
    complejidad: 'Media',
  },

  /* ── Carpintería ──────────────────────────────────────────────────────── */
  {
    id: 'C001',
    partida: 'Carpintería',
    nombre: 'Ajuste y regulación de puerta interior',
    materiales: ['Bisagras del mismo tipo', 'Herrajes de ajuste', 'Lubricante en spray'],
    mano_obra_hrs: 1,
    plazo_dias: 1,
    complejidad: 'Baja',
  },
  {
    id: 'C002',
    partida: 'Carpintería',
    nombre: 'Reparación de ventana (hoja o cerradura)',
    materiales: ['Herrajes de ventana originales', 'Sellador silicona transparente', 'Lubricante'],
    mano_obra_hrs: 2,
    plazo_dias: 2,
    complejidad: 'Baja',
  },
  {
    id: 'C003',
    partida: 'Carpintería',
    nombre: 'Reposición de guarda o tapajunta',
    materiales: ['Moldura MDF del mismo perfil', 'Adhesivo de contacto', 'Pintura de terminación'],
    mano_obra_hrs: 2,
    plazo_dias: 2,
    complejidad: 'Baja',
  },

  /* ── Climatización ────────────────────────────────────────────────────── */
  {
    id: 'CL001',
    partida: 'Climatización',
    nombre: 'Revisión y reparación de sistema de ventilación',
    materiales: ['Ductos flexibles Ø150', 'Sellador mastic', 'Rejillas de ventilación'],
    mano_obra_hrs: 3,
    plazo_dias: 3,
    complejidad: 'Media',
  },
  {
    id: 'CL002',
    partida: 'Climatización',
    nombre: 'Sellado de filtración por ventana o muro',
    materiales: ['Sellador silicona neutro', 'Cinta compriband', 'Espuma de poliuretano'],
    mano_obra_hrs: 3,
    plazo_dias: 3,
    complejidad: 'Baja',
  },
];

/**
 * Devuelve los procedimientos del catálogo aplicables a una categoría.
 * Acepta tanto especialidad ('Terminaciones', 'Instalaciones', 'Estructural',
 * 'Impermeabilización', 'Carpintería', 'Climatización') como partida granular
 * ('Pinturas', 'Sanitario', 'Estructura', 'Radier', etc).
 */
export function getProcedimientosByPartida(categoria) {
  if (!categoria) return CATALOGO;
  // Si recibimos una partida granular, la mapeamos a su especialidad. Si ya
  // viene como especialidad, partidaAEspecialidad la deja igual.
  const especialidad = partidaAEspecialidad(categoria) || categoria;
  return CATALOGO.filter(p => p.partida === especialidad);
}

/** Busca en el catálogo por texto (nombre o materiales) */
export function buscarProcedimientos(query, categoria) {
  const base = getProcedimientosByPartida(categoria);
  if (!query?.trim()) return base;
  const q = query.toLowerCase();
  return base.filter(p =>
    p.nombre.toLowerCase().includes(q) ||
    p.materiales.some(m => m.toLowerCase().includes(q))
  );
}

export const COMPLEJIDAD_COLOR = {
  'Baja':  '#16a34a',
  'Media': '#d97706',
  'Alta':  '#ef4444',
};
