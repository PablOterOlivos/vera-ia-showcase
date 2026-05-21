// ──────────────────────────────────────────────────────────────────────────
// Capa de datos unificada: casos_postventa ↔ solicitudes
//
// Contexto: la app tiene dos tablas con semántica casi idéntica.
// - casos_postventa es la tabla nueva (canónica).
// - solicitudes es la tabla legacy.
// Algunos entornos poblan una, otras la otra, y hay writes repartidos.
//
// Este módulo expone una API única para lecturas, con fallback automático:
// intenta casos_postventa; si viene vacía o error, usa solicitudes.
// Esto elimina el patrón duplicado que había en CodigosRojos, PremiumTab
// y permite que Dashboard/SidebarNav tengan el mismo conteo.
// ──────────────────────────────────────────────────────────────────────────

import { supabase } from './supabase';
import { partidaAEspecialidad } from './partidas';

export const ESTADOS_CERRADOS = ['Cerrada', 'Resuelta', 'Rechazada', 'No aplica en terreno'];

// ── Plazos legales de prescripción (Art. 18 LUC) ─────────────────────────────
// Desde la fecha de recepción municipal del proyecto.
export const PLAZOS_GARANTIA = {
  'Terminaciones': 3,
  'Instalaciones': 5,
  'Estructural':   10,
};

/**
 * Calcula cuánto queda del plazo legal para una categoría del caso.
 *
 * Acepta tanto especialidad ('Terminaciones', 'Instalaciones', 'Estructural')
 * como partida granular ('Pinturas', 'Sanitario', 'Estructura', 'Radier', ...).
 * Si recibe una partida, la mapea a su especialidad antes de buscar el plazo.
 *
 * @param {string|null} fechaRecepcion — ISO date string (YYYY-MM-DD) o null
 * @param {string} categoria — partida o especialidad del caso
 * @returns {{ anos, vence: Date, diasRestantes: number, vencido: boolean } | null}
 */
export function calcPrescripcion(fechaRecepcion, categoria) {
  if (!fechaRecepcion) return null;
  // Normalizamos: si la categoría ya es una especialidad conocida la usamos
  // directo; si no, asumimos partida y la mapeamos. Fallback 5 años para
  // valores desconocidos (mediana entre 3 y 10).
  const especialidad = PLAZOS_GARANTIA[categoria]
    ? categoria
    : partidaAEspecialidad(categoria);
  const anos   = PLAZOS_GARANTIA[especialidad] ?? 5;
  const inicio = new Date(fechaRecepcion + 'T12:00:00');
  const vence  = new Date(inicio);
  vence.setFullYear(vence.getFullYear() + anos);
  const diasRestantes = Math.ceil((vence - new Date()) / 86400000);
  return { anos, vence, diasRestantes, vencido: diasRestantes <= 0 };
}

// Normaliza un row de solicitudes al shape de casos_postventa.
// Exportado para testeo unitario.
export function normalizarSolicitud(s) {
  return {
    ...s,
    // solicitudes.asignado_a → casos_postventa.especialista_asignado
    especialista_asignado: s.especialista_asignado ?? s.asignado_a ?? null,
    // campos que solo existen en casos_postventa — preservamos si vienen
    impacto_funcional: s.impacto_funcional ?? null,
    prioridad: s.prioridad ?? null,
  };
}

// Fetch base con fallback. `columns` se aplica a ambos queries.
// `join` es un string opcional con selects anidados (mismo para las dos tablas).
async function fetchConFallback({ select = '*', filters = (q) => q, joinFallback }) {
  // 1) Preferente: casos_postventa
  try {
    let q = supabase.from('casos_postventa').select(select);
    q = filters(q);
    const { data, error } = await q;
    if (!error && Array.isArray(data) && data.length > 0) {
      return { data, origen: 'casos_postventa' };
    }
  } catch (e) {
    console.warn('[casos] casos_postventa falló, probando solicitudes:', e?.message);
  }

  // 2) Fallback: solicitudes (con select potencialmente distinto si el join difiere)
  const selSol = joinFallback || select;
  try {
    let q = supabase.from('solicitudes').select(selSol);
    q = filters(q);
    const { data, error } = await q;
    if (error) throw error;
    return { data: (data || []).map(normalizarSolicitud), origen: 'solicitudes' };
  } catch (e) {
    console.error('[casos] ambas tablas fallaron:', e?.message);
    return { data: [], origen: null };
  }
}

// ── API pública ────────────────────────────────────────────────────────────

// Cuenta críticos sin asignar (para el badge del sidebar).
export async function contarCriticosSinAsignar() {
  const { data } = await fetchConFallback({
    select: 'prioridad,estado,especialista_asignado',
    joinFallback: 'prioridad,estado,asignado_a',
  });
  return data.filter((c) =>
    c.prioridad === 'Crítica'
    && !c.especialista_asignado
    && !ESTADOS_CERRADOS.includes(c.estado)
  ).length;
}

// Lista de casos con vivienda + propietario (para Dashboard, PremiumTab).
export async function listarCasosConVivienda({ limit = 2000 } = {}) {
  const join = `*, vivienda:viviendas(codigo_vivienda, direccion, fecha_entrega, proyecto_edificio), propietario:propietarios(nombre_completo)`;
  const { data, origen } = await fetchConFallback({
    select: join,
    joinFallback: join,
    filters: (q) => q.order('fecha_ingreso', { ascending: false }).limit(limit),
  });
  return { data, origen };
}

// Minimalista para el dashboard principal de solicitudes (históricas).
export async function listarCasosBasico({ limit = 2000 } = {}) {
  const join = '*, vivienda:viviendas(fecha_entrega, codigo_vivienda)';
  const { data, origen } = await fetchConFallback({
    select: join,
    joinFallback: join,
    filters: (q) => q.order('fecha_ingreso', { ascending: false }).limit(limit),
  });
  return { data, origen };
}
