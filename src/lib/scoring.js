// ──────────────────────────────────────────────────────────────────────────
// Scoring de mantención CCHC — fuente única de verdad
// Usado por: Mantenciones.jsx, PentagramaMantencion.jsx, Dashboard.jsx
//
// Esquema real de Supabase:
//   recordatorios(id, completado bool, fecha_programada date,
//                 propietario_id uuid, mantencion_id int)
//   mantencion_tipos(id, nombre, descripcion, mes, categoria)
//   propietarios(id, vivienda_id, ...)
//
// Las categorías reales (16) no calzan 1:1 con los 5 ejes CCHC, así que
// CATEGORIA_TO_EJE hace el mapping. Mantengo `partidas` en EJES sólo para
// referencia/display; el matching para scoring usa `categorias`.
// ──────────────────────────────────────────────────────────────────────────

import { supabase } from './supabase';
import { runQuery } from './supabaseQuery';

export const EJES = [
  {
    key: 'instalaciones',
    label: 'Instalaciones',
    color: '#378ADD',
    bg: '#E6F1FB',
    categorias: ['Sanitario', 'Eléctrico', 'Gas', 'Climatización', 'Ventilación'],
    partidas: [
      'Red de agua potable', 'Red de alcantarillado',
      'Artefactos sanitarios y sellos', 'Grifería', 'Sifones',
      'Red de gas', 'Red eléctrica y enchufes',
      'Extracción forzada de baños', 'Portón automático', 'Citofonía',
    ],
  },
  {
    key: 'terminaciones',
    label: 'Terminaciones',
    color: '#D4537E',
    bg: '#FBEAF0',
    categorias: ['Pintura', 'Carpintería', 'Cielos', 'Pisos', 'Quincallería'],
    partidas: [
      'Pinturas exteriores', 'Maderas (barniz)', 'Elementos metálicos',
      'Papel mural', 'Cerámicas', 'Fragüe de cerámicas',
      'Muebles clóset/baños/cocinas', 'Enchapes de muebles',
    ],
  },
  {
    key: 'estructura',
    label: 'Estructural',
    color: '#5F5E5A',
    bg: '#F1EFE8',
    categorias: ['Estructura', 'Techumbre', 'Hermeticidad', 'Impermeabilización'],
    partidas: [
      'Cubiertas (techo)', 'Bajadas de agua', 'Sumideros y rejillas',
      'Puertas y ventanas',
    ],
  },
  {
    key: 'artefactos',
    label: 'Artefactos',
    color: '#EF9F27',
    bg: '#FAEEDA',
    categorias: ['Cocina'],
    partidas: [
      'Calefón o calderas', 'Cocinas y hornos a gas', 'Estufas',
      'Alarma de robo', 'Riego automático',
    ],
  },
  {
    key: 'seguridad',
    label: 'Seguridad',
    color: '#639922',
    bg: '#EAF3DE',
    categorias: ['Seguridad'],
    partidas: [
      'Extintores', 'Jardín (plantas, césped, árboles)',
      'Humedad — sectores de riego',
    ],
  },
];

// Mapa inverso categoria → eje.key (case-insensitive).
const CATEGORIA_TO_EJE = (() => {
  const m = new Map();
  EJES.forEach((e) => e.categorias.forEach((c) => m.set(c.toLowerCase(), e.key)));
  return m;
})();

function ejeDeCategoria(categoria) {
  if (!categoria) return null;
  return CATEGORIA_TO_EJE.get(String(categoria).toLowerCase()) ?? null;
}

// ── Helpers de presentación ─────────────────────────────────────────────────

function isDarkMode() {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.theme === 'dark';
}
export function scoreColor(v) {
  if (isDarkMode()) {
    return v >= 75 ? '#95c97a' : v >= 50 ? '#eab676' : '#ff9a92';
  }
  return v >= 75 ? '#639922' : v >= 50 ? '#EF9F27' : '#C83C3C';
}
export function scoreLabel(v) {
  return v >= 75 ? 'Bueno' : v >= 50 ? 'Regular' : 'Crítico';
}
export function scoreBg(v) {
  if (isDarkMode()) {
    return v >= 75 ? '#14240c' : v >= 50 ? '#3a2a10' : '#3a1414';
  }
  return v >= 75 ? '#eaf3de' : v >= 50 ? '#faeeda' : '#fcebeb';
}
export function scoreTextColor(v) {
  if (isDarkMode()) {
    return v >= 75 ? '#95c97a' : v >= 50 ? '#eab676' : '#ff9a92';
  }
  return v >= 75 ? '#27500a' : v >= 50 ? '#633806' : '#791f1f';
}

// ── Scoring ─────────────────────────────────────────────────────────────────
// Convención: cuando no hay datos (no hay recordatorios vencidos), el score
// es 100. Motivo: la ausencia de mantenciones vencidas significa que la
// vivienda NO está en riesgo según CCHC. Esta convención debe ser usada por
// TODOS los consumidores del score — no sobreescribir con ?? 0 ni con null.

export function scoresVacios() {
  return Object.fromEntries(EJES.map((e) => [e.key, 100]));
}

export function scoreGeneral(scores) {
  const vals = EJES.map((e) => scores?.[e.key] ?? 100);
  return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
}

// Calcula scores 0-100 por eje aplicando:
//   base    = completados / total * 100
//   penalty = penalización adicional por días de atraso promedio de los
//             recordatorios NO completados (cada 30 días de atraso promedio
//             restan 10 puntos, tope 30).
// Cada recordatorio debe tener: { completado, fecha_programada, mantencion_tipo: { categoria } }
export function calcularScoresDesde(recordatorios) {
  if (!recordatorios || recordatorios.length === 0) return scoresVacios();
  const hoyMs = Date.now();
  const scores = {};

  // Agrupa por eje una vez (evita filter N×5).
  const porEje = Object.fromEntries(EJES.map((e) => [e.key, []]));
  recordatorios.forEach((r) => {
    const eje = ejeDeCategoria(r.mantencion_tipo?.categoria);
    if (eje) porEje[eje].push(r);
  });

  EJES.forEach((eje) => {
    const delEje = porEje[eje.key];
    if (!delEje || delEje.length === 0) { scores[eje.key] = 100; return; }
    const completados = delEje.filter((r) => r.completado === true);
    const pendientes  = delEje.filter((r) => r.completado !== true);
    const base = (completados.length / delEje.length) * 100;

    let penalty = 0;
    if (pendientes.length > 0) {
      const diasAtraso = pendientes.map((r) => {
        if (!r.fecha_programada) return 0;
        const ms = hoyMs - new Date(r.fecha_programada).getTime();
        return Math.max(0, Math.floor(ms / 86400000));
      });
      const prom = diasAtraso.reduce((a, b) => a + b, 0) / diasAtraso.length;
      // 30 días de atraso promedio ≈ -10 pts, tope 30
      penalty = Math.min((prom / 30) * 10, 30);
    }

    scores[eje.key] = Math.max(0, Math.round(base - penalty));
  });
  return scores;
}

// Resuelve IDs de propietarios para una lista de viviendas.
// Usa runQuery: errores reales (columna inexistente, RLS, red) se propagan
// al caller. Solo el caso legítimo "ninguna vivienda" cortocircuita sin I/O.
async function propietariosDeViviendas(viviendaIds) {
  if (!viviendaIds || viviendaIds.length === 0) return { propIds: [], propToVivienda: new Map() };
  const data = await runQuery(
    'scoring.propietariosDeViviendas',
    supabase.from('propietarios').select('id, vivienda_id').in('vivienda_id', viviendaIds)
  );
  const propToVivienda = new Map((data || []).map((p) => [p.id, p.vivienda_id]));
  return { propIds: (data || []).map((p) => p.id), propToVivienda };
}

// Carga recordatorios vencidos (<= hoy) de una vivienda y calcula scores.
// Throws en error de schema / RLS / red. El caller decide si capturar o
// dejar que burbujee al ErrorBoundary.
export async function calcularScores(viviendaId) {
  if (!viviendaId) return scoresVacios();
  const { propIds } = await propietariosDeViviendas([viviendaId]);
  if (propIds.length === 0) return scoresVacios();
  const hoy = new Date().toISOString().split('T')[0];
  const data = await runQuery(
    'scoring.calcularScores',
    supabase
      .from('recordatorios')
      .select('completado, fecha_programada, mantencion_tipo:mantencion_tipos(categoria)')
      .in('propietario_id', propIds)
      .lte('fecha_programada', hoy)
  );
  return calcularScoresDesde(data);
}

// Versión batch — una sola query para N viviendas, agrupa en cliente.
// Elimina el N+1 del modo "proyecto" de Mantenciones.
export async function calcularScoresBatch(viviendaIds) {
  if (!viviendaIds || viviendaIds.length === 0) return {};
  const { propIds, propToVivienda } = await propietariosDeViviendas(viviendaIds);

  const out = {};
  // Default para viviendas sin propietarios: 100 (sano por ausencia de datos)
  viviendaIds.forEach((id) => { out[id] = scoresVacios(); });

  if (propIds.length === 0) return out;

  const hoy = new Date().toISOString().split('T')[0];
  const data = await runQuery(
    'scoring.calcularScoresBatch',
    supabase
      .from('recordatorios')
      .select('propietario_id, completado, fecha_programada, mantencion_tipo:mantencion_tipos(categoria)')
      .in('propietario_id', propIds)
      .lte('fecha_programada', hoy)
  );

  // Agrupa recordatorios por vivienda (vía propietario_id → vivienda_id).
  const porVivienda = new Map();
  (data || []).forEach((r) => {
    const vid = propToVivienda.get(r.propietario_id);
    if (!vid) return;
    const arr = porVivienda.get(vid) || [];
    arr.push(r);
    porVivienda.set(vid, arr);
  });

  viviendaIds.forEach((id) => {
    const recs = porVivienda.get(id);
    if (recs && recs.length > 0) out[id] = calcularScoresDesde(recs);
  });
  return out;
}
