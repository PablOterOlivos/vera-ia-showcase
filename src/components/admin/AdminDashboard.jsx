import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, Legend, CartesianGrid, ResponsiveContainer,
} from 'recharts';
import { supabase } from '../../lib/supabase';
import { runQuery } from '../../lib/supabaseQuery';
import { ESTADOS_CERRADOS as EC } from '../../lib/casos';
import AdminInmobiliariaDrawer from './AdminInmobiliariaDrawer';
import './admin.css';
import './AdminDashboard.css';

// Paleta semántica para estados
// Colores distintivos para cada estado del flujo, elegidos para tener buen
// contraste tanto en light mode (fondo blanco) como en dark mode (fondo casi
// negro). Antes 'Cerrada' caía a gris (#94A3B8) y como representa ~70% del
// histórico el donut quedaba "todo gris". Además había estados que no estaban
// mapeados (Cotización rechazada, Visita en curso, Cotización pendiente) y
// caían al fallback gris reforzando el efecto.
//
// Ajuste B3.5b: en dark mode, los tonos -800 (#15803D, #1D4ED8) tenían
// contraste WCAG ~3.0-3.2:1 contra el bg negro — texto poco legible y el
// segmento del donut casi se camuflaba. Subo a tonos -600 (#16A34A, #0EA5E9)
// que dan ~5+:1 en dark sin perder distinción en light.
const ESTADO_COLOR = {
  'Abierta':              '#FF6428',
  'Asignada':             '#F59E0B',
  'Visita programada':    '#3B82F6',
  'Visita en curso':      '#0EA5E9',  // sky-500 (antes #1D4ED8 — pobre en dark)
  'En diagnóstico':       '#8B5CF6',
  'Cotización pendiente': '#D946EF',
  'Cotización rechazada': '#EC4899',
  'OT emitida':           '#A855F7',
  'En ejecución':         '#06B6D4',
  'QC pendiente':         '#EAB308',
  'QC rechazado':         '#EF4444',
  'Entrega pendiente':    '#10B981',
  'Resuelta':             '#22C55E',
  'Cerrada':              '#16A34A',  // green-600 (antes #15803D — pobre en dark)
  'Rechazada':            '#DC2626',
  'No aplica en terreno': '#A1A1AA',  // zinc-400 (antes #6B7280 — muy similar al fallback)
};

// Paleta de fallback para estados no listados. Antes el fallback era gris fijo
// (#94A3B8) → cualquier estado nuevo se confundía con 'Cerrada' o 'No aplica'.
// Ahora cyclamos por una paleta para que cada estado nuevo tenga su propio
// color. Saqué #0EA5E9 de la paleta porque ahora se usa en 'Visita en curso'.
const ESTADO_FALLBACK_PALETTE = [
  '#38BDF8', '#F97316', '#84CC16', '#A21CAF', '#0891B2',
  '#65A30D', '#BE123C', '#7C3AED', '#0D9488', '#B45309',
];

const ESTADOS_CERRADOS = EC;
const SLA_HORAS = 48;

// Carga casos con fallback casos_postventa → solicitudes
// Cada tabla tiene sus propias columnas para "título":
//   casos_postventa → descripcion_problema (el caso describe lo que reportó el propietario)
//   solicitudes (legacy) → titulo
// Normalizamos al campo `titulo` en JS para que el render sea uniforme.
async function cargarCasos() {
  const SELECT_CP  = 'id, estado, prioridad, fecha_ingreso, fecha_cierre, descripcion_problema, vivienda_id';
  const SELECT_SOL = 'id, estado, prioridad, fecha_ingreso, fecha_cierre, titulo, vivienda_id';

  // Sprint 15.28: límite defensivo de 2000 casos. Suficiente para dashboards
  // de inmobiliarias hasta ~1000 viviendas × 2 casos/vivienda promedio.
  const HARD_LIMIT = 2000;

  // 1) Intentar casos_postventa (tabla actual)
  try {
    const { data, error } = await supabase
      .from('casos_postventa')
      .select(SELECT_CP)
      .order('fecha_ingreso', { ascending: false })
      .limit(HARD_LIMIT);
    if (!error && Array.isArray(data) && data.length > 0) {
      // Normalizar: el render espera `titulo`
      return data.map(c => ({ ...c, titulo: c.descripcion_problema }));
    }
  } catch (_) { /* continuar al fallback */ }

  // 2) Fallback: solicitudes (legacy)
  try {
    const { data, error } = await supabase
      .from('solicitudes')
      .select(SELECT_SOL)
      .order('fecha_ingreso', { ascending: false })
      .limit(HARD_LIMIT);
    if (!error && Array.isArray(data)) return data;
  } catch (_) { /* ignorar */ }

  return [];
}

function haceN(fechaISO) {
  if (!fechaISO) return '—';
  const diff = Date.now() - new Date(fechaISO).getTime();
  const h = Math.floor(diff / 3600000);
  if (h < 1) return 'hace menos de 1h';
  if (h < 24) return `hace ${h}h`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'hace 1 día';
  if (d < 30) return `hace ${d} días`;
  return new Date(fechaISO).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' });
}

function formatFecha(fechaISO) {
  if (!fechaISO) return '—';
  return new Date(fechaISO).toLocaleDateString('es-CL', {
    day: 'numeric', month: 'short', year: '2-digit',
  });
}

function porcentaje(num, den) {
  if (!den) return null;
  return Math.round((num / den) * 100);
}

export default function AdminDashboard({ onNavegar }) {
  const [data,        setData]        = useState(null);
  const [loading,     setLoading]     = useState(true);
  const [error,       setError]       = useState(null);
  const [lastUp,      setLastUp]      = useState(null);
  const [drawerInmId, setDrawerInmId] = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [inms, proys, vivs, props, ejecs, casos] = await Promise.all([
        // Inmobiliarias
        runQuery('dashboard-inms', supabase
          .from('inmobiliarias')
          .select('id, nombre_empresa, activo')
          .order('nombre_empresa')
        ),
        // Proyectos — para conteo en KPI "Proyectos / edificios"
        runQuery('dashboard-proys', supabase
          .from('proyectos')
          .select('id, inmobiliaria_id')
        ),
        // Viviendas — para cobertura y mapa vivienda_id → inmobiliaria_id
        runQuery('dashboard-vivs', supabase
          .from('viviendas')
          .select('id, inmobiliaria_id')
        ),
        // Propietarios — para cobertura (viviendas con propietario)
        runQuery('dashboard-props', supabase
          .from('propietarios')
          .select('id, vivienda_id')
        ),
        // Ejecutivos
        runQuery('dashboard-ejecs', supabase
          .from('ejecutivos')
          .select('id, inmobiliaria_id, activo')
        ),
        // Casos — sin join, usamos mapa de viviendas; fallback a solicitudes
        cargarCasos(),
      ]);

      // ── Mapa vivienda_id → inmobiliaria_id ────────────────────────────
      const vivInmMap = {}; // vivId → inmId
      const vivByInm  = {}; // inmId → [vivId]
      (vivs || []).forEach(v => {
        vivInmMap[v.id] = v.inmobiliaria_id;
        if (!vivByInm[v.inmobiliaria_id]) vivByInm[v.inmobiliaria_id] = [];
        vivByInm[v.inmobiliaria_id].push(v.id);
      });

      // ── Propietarios por vivienda ──────────────────────────────────────
      const propByViv = {};
      (props || []).forEach(p => { propByViv[p.vivienda_id] = true; });

      // ── Ejecutivos por inmobiliaria ────────────────────────────────────
      const ejecByInm = {};
      (ejecs || []).forEach(e => {
        if (!ejecByInm[e.inmobiliaria_id]) ejecByInm[e.inmobiliaria_id] = { activos: 0, total: 0 };
        ejecByInm[e.inmobiliaria_id].total++;
        if (e.activo !== false) ejecByInm[e.inmobiliaria_id].activos++;
      });

      // ── Casos por inmobiliaria ─────────────────────────────────────────
      const casosByInm = {};
      const ahora = Date.now();
      (casos || []).forEach(c => {
        const inmId = vivInmMap[c.vivienda_id];
        if (!inmId) return;
        if (!casosByInm[inmId]) casosByInm[inmId] = { abiertos: 0, criticos: 0, slaVencidos: 0, total: 0 };
        casosByInm[inmId].total++;
        const cerrado = ESTADOS_CERRADOS.includes(c.estado);
        if (!cerrado) {
          casosByInm[inmId].abiertos++;
          if (c.prioridad === 'Crítica') casosByInm[inmId].criticos++;
          const hs = (ahora - new Date(c.fecha_ingreso).getTime()) / 3600000;
          if (hs > SLA_HORAS) casosByInm[inmId].slaVencidos++;
        }
      });

      // ── Últimos 10 casos (actividad reciente global) ───────────────────
      // Adjuntar inmobiliaria_id usando el mapa para el render
      const recientes = (casos || []).slice(0, 10).map(c => ({
        ...c,
        _inmId: vivInmMap[c.vivienda_id] || null,
      }));

      // ── Focos de atención: inmobiliarias con más problemas ─────────────
      // Score = criticos*3 + slaVencidos*2 + abiertos
      const focos = (inms || [])
        .filter(i => i.activo !== false)
        .map(i => {
          const c = casosByInm[i.id] || { abiertos: 0, criticos: 0, slaVencidos: 0, total: 0 };
          return { ...i, ...c, score: c.criticos * 3 + c.slaVencidos * 2 + c.abiertos };
        })
        .filter(i => i.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);

      // ── KPIs globales ──────────────────────────────────────────────────
      const totalInmsActivas   = (inms  || []).filter(i => i.activo !== false).length;
      const totalProyectos     = (proys || []).length;
      const totalViviendas     = (vivs  || []).length;
      const totalPropietarios  = (props || []).length;
      const totalEjecsActivos  = (ejecs || []).filter(e => e.activo !== false).length;
      const totalCasosAbiertos = Object.values(casosByInm).reduce((s, c) => s + c.abiertos, 0);
      const totalCriticos      = Object.values(casosByInm).reduce((s, c) => s + c.criticos, 0);

      // Tasa de reincidencia: viviendas con 2+ casos / total viviendas con caso.
      // Indica problemas estructurales o sistémicos (PremiumTab legacy).
      const casosPorViv = new Map();
      for (const c of (casos || [])) {
        if (!c.vivienda_id) continue;
        casosPorViv.set(c.vivienda_id, (casosPorViv.get(c.vivienda_id) || 0) + 1);
      }
      const vivsConCasos = casosPorViv.size;
      const vivsRecurrentes = [...casosPorViv.values()].filter(n => n >= 2).length;
      const tasaReincidencia = vivsConCasos > 0
        ? Math.round((vivsRecurrentes / vivsConCasos) * 100)
        : 0;

      // ── Stats por inmobiliaria ─────────────────────────────────────────
      const statsInm = (inms || [])
        .filter(i => i.activo !== false)
        .map(i => {
          const vivIds  = vivByInm[i.id] || [];
          const totalVivs = vivIds.length;
          const conProp   = vivIds.filter(id => propByViv[id]).length;
          const cobertura  = porcentaje(conProp, totalVivs);
          const ejec       = ejecByInm[i.id] || { activos: 0 };
          const cas        = casosByInm[i.id] || { abiertos: 0, criticos: 0, slaVencidos: 0, total: 0 };
          const slaOk      = cas.abiertos > 0
            ? porcentaje(cas.abiertos - cas.slaVencidos, cas.abiertos)
            : null;
          return {
            id:          i.id,
            nombre:      i.nombre_empresa,
            viviendas:   totalVivs,
            conProp,
            cobertura,
            propietarios: conProp,
            ejecutivos:  ejec.activos,
            abiertos:    cas.abiertos,
            criticos:    cas.criticos,
            slaOk,
          };
        })
        .sort((a, b) => b.abiertos - a.abiertos || a.nombre.localeCompare(b.nombre));

      setData({
        kpis: { totalInmsActivas, totalProyectos, totalViviendas, totalPropietarios, totalEjecsActivos, totalCasosAbiertos, totalCriticos, tasaReincidencia, vivsRecurrentes },
        statsInm,
        focos,
        recientes,
        casos: casos || [],
        inmsMap: Object.fromEntries((inms || []).map(i => [i.id, i.nombre_empresa])),
      });
      setLastUp(new Date());
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  // Datos para gráficos (DEBEN ir antes de cualquier early return — reglas de hooks)
  const casosPorEstado = useMemo(() => {
    const map = new Map();
    for (const c of (data?.casos || [])) {
      const key = c.estado || 'Sin estado';
      map.set(key, (map.get(key) || 0) + 1);
    }
    // Cycle por la paleta de fallback para los estados no mapeados, así dos
    // estados no mapeados no terminan ambos en el mismo gris.
    let fallbackIdx = 0;
    return Array.from(map.entries())
      .map(([estado, count]) => {
        const color = ESTADO_COLOR[estado]
          || ESTADO_FALLBACK_PALETTE[fallbackIdx++ % ESTADO_FALLBACK_PALETTE.length];
        return { name: estado, value: count, color };
      })
      .sort((a, b) => b.value - a.value);
  }, [data?.casos]);

  const flujoUltimos30 = useMemo(() => {
    const dias = 30;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const arr = Array.from({ length: dias }, (_, i) => {
      const d = new Date(hoy);
      d.setDate(d.getDate() - (dias - 1 - i));
      return { fecha: d, label: d.toLocaleDateString('es-CL', { day: '2-digit', month: 'short' }), ingresados: 0, cerrados: 0 };
    });
    const idx = (date) => {
      const d = new Date(date);
      d.setHours(0, 0, 0, 0);
      const diff = Math.floor((hoy - d) / 86400000);
      return diff >= 0 && diff < dias ? dias - 1 - diff : -1;
    };
    for (const c of (data?.casos || [])) {
      if (c.fecha_ingreso) {
        const i = idx(c.fecha_ingreso);
        if (i >= 0) arr[i].ingresados += 1;
      }
      if (c.fecha_cierre) {
        const i = idx(c.fecha_cierre);
        if (i >= 0) arr[i].cerrados += 1;
      }
    }
    return arr;
  }, [data?.casos]);

  if (loading) return <div className="adm-loading">Cargando dashboard…</div>;
  if (error) return (
    <div className="adm-error">
      ⚠ {error}
      <button type="button" onClick={() => { setError(null); cargar(); }}>Reintentar</button>
    </div>
  );
  if (!data) return null;

  const { kpis, statsInm, focos, recientes, inmsMap } = data;

  return (
    <div className="dash-root">
      {/* ── Toolbar ── */}
      <div className="dash-toolbar">
        <div className="dash-toolbar-title">
          Visión general de tu inmobiliaria
        </div>
        <div className="dash-toolbar-right">
          {lastUp && (
            <span className="dash-lastup">
              Actualizado {lastUp.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button type="button" className="btn-secondary" onClick={cargar}>↺ Actualizar</button>
        </div>
      </div>

      {/* ── KPI Cards ── */}
      {/*
        Bug fix B3.5: el KPI "Inmobiliarias activas" navegaba a 'inmobiliarias'
        — un módulo que vive en el panel superadmin, no en /admin (un admin
        gestiona UNA sola inmobiliaria, no múltiples). Click dejaba la app
        sin contenido. Reemplazado por "Proyectos" (link al módulo
        Proyectos y Viviendas, donde el admin ve el catálogo real de su
        inmobiliaria).
      */}
      <div className="dash-kpis">
        <KpiCard
          icon="🏘"
          label="Proyectos / edificios"
          value={kpis.totalProyectos ?? '—'}
          onClick={() => onNavegar?.('proyectos')}
        />
        <KpiCard
          icon="🏠"
          label="Viviendas registradas"
          value={kpis.totalViviendas.toLocaleString('es-CL')}
          onClick={() => onNavegar?.('proyectos')}
        />
        <KpiCard
          icon="👥"
          label="Propietarios"
          value={kpis.totalPropietarios.toLocaleString('es-CL')}
          onClick={() => onNavegar?.('propietarios')}
        />
        <KpiCard
          icon="👤"
          label="Ejecutivos activos"
          value={kpis.totalEjecsActivos}
          onClick={() => onNavegar?.('ejecutivos')}
        />
        <KpiCard
          icon="📋"
          label="Casos abiertos"
          value={kpis.totalCasosAbiertos}
          accent={kpis.totalCasosAbiertos > 0 ? 'warn' : undefined}
        />
        <KpiCard
          icon="🔴"
          label="Casos críticos"
          value={kpis.totalCriticos}
          accent={kpis.totalCriticos > 0 ? 'critico' : undefined}
        />
        <KpiCard
          icon="🔁"
          label="Tasa de reincidencia"
          value={`${kpis.tasaReincidencia}%`}
          sub={`${kpis.vivsRecurrentes} vivienda${kpis.vivsRecurrentes === 1 ? '' : 's'} con 2+ casos`}
          accent={kpis.tasaReincidencia > 20 ? 'critico' : kpis.tasaReincidencia > 10 ? 'warn' : undefined}
        />
      </div>

      {/* ── Gráficos ── */}
      <section className="dash-section">
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
          {/* Línea ingresados vs cerrados */}
          <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 8, padding: 16 }}>
            <h3 className="dash-section-title" style={{ marginTop: 0, marginBottom: 4 }}>📈 Casos ingresados vs cerrados</h3>
            <p style={{ margin: '0 0 10px 0', fontSize: 11, color: 'var(--ink-400)' }}>Últimos 30 días · ritmo de operación</p>
            <ResponsiveContainer width="100%" height={210}>
              <LineChart data={flujoUltimos30} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-200)" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--ink-400)' }} interval={Math.max(0, Math.floor(flujoUltimos30.length / 8))} />
                <YAxis tick={{ fontSize: 10, fill: 'var(--ink-400)' }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 6, fontSize: 12 }}
                  labelStyle={{ color: 'var(--text-strong)' }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="ingresados" name="Ingresados" stroke="#FF6428" strokeWidth={2} dot={{ r: 2 }} />
                <Line type="monotone" dataKey="cerrados"   name="Cerrados"   stroke="#22C55E" strokeWidth={2} dot={{ r: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Donut casos por estado */}
          <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 8, padding: 16 }}>
            <h3 className="dash-section-title" style={{ marginTop: 0, marginBottom: 4 }}>🥧 Casos por estado</h3>
            <p style={{ margin: '0 0 10px 0', fontSize: 11, color: 'var(--ink-400)' }}>Dónde está acumulado el trabajo</p>
            {casosPorEstado.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--ink-400)', fontSize: 12 }}>Sin datos</div>
            ) : (
              <ResponsiveContainer width="100%" height={210}>
                <PieChart>
                  <Pie data={casosPorEstado} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius="55%" outerRadius="85%" paddingAngle={2} stroke="var(--bg-card)" strokeWidth={2}>
                    {casosPorEstado.map((e, i) => <Cell key={i} fill={e.color} />)}
                  </Pie>
                  <Tooltip
                    contentStyle={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 6, fontSize: 12 }}
                    formatter={(v, n) => [`${v} casos`, n]}
                  />
                  <Legend wrapperStyle={{ fontSize: 10, paddingTop: 4 }} iconSize={9} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </section>

      {/* ── Focos de atención ── */}
      {focos.length > 0 && (
        <section className="dash-section">
          <h3 className="dash-section-title">⚠ Focos de atención</h3>
          <div className="dash-focos">
            {focos.map(f => (
              <div key={f.id} className="dash-foco-card">
                <div className="dash-foco-nombre">{f.nombre}</div>
                <div className="dash-foco-pills">
                  {f.criticos > 0 && (
                    <span className="dash-pill critico">{f.criticos} crítico{f.criticos !== 1 ? 's' : ''}</span>
                  )}
                  {f.slaVencidos > 0 && (
                    <span className="dash-pill warn">SLA: {f.slaVencidos} vencido{f.slaVencidos !== 1 ? 's' : ''}</span>
                  )}
                  {f.abiertos > 0 && (
                    <span className="dash-pill neutral">{f.abiertos} abierto{f.abiertos !== 1 ? 's' : ''}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Tabla por inmobiliaria ── */}
      <section className="dash-section">
        <h3 className="dash-section-title">Resumen por inmobiliaria</h3>
        {statsInm.length === 0 ? (
          <div className="adm-empty">No hay inmobiliarias activas.</div>
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table dash-table">
              <thead>
                <tr>
                  <th>Inmobiliaria</th>
                  <th style={{ textAlign: 'right' }}>Viviendas</th>
                  <th style={{ textAlign: 'right' }}>Propietarios</th>
                  <th style={{ textAlign: 'right' }}>Cobertura</th>
                  <th style={{ textAlign: 'right' }}>Ejecutivos</th>
                  <th style={{ textAlign: 'right' }}>Abiertos</th>
                  <th style={{ textAlign: 'right' }}>Críticos</th>
                  <th style={{ textAlign: 'right' }}>SLA OK</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {statsInm.map(row => (
                  <tr key={row.id}>
                    <td className="td-strong">
                      <button type="button" className="inm-nombre-btn" onClick={() => setDrawerInmId(row.id)}>
                        {row.nombre}
                      </button>
                    </td>
                    <td className="td-num">{row.viviendas}</td>
                    <td className="td-num">{row.propietarios}</td>
                    <td className="td-num">
                      {row.cobertura !== null ? (
                        <CoberturaBar pct={row.cobertura} />
                      ) : <span className="cell-empty">—</span>}
                    </td>
                    <td className="td-num">{row.ejecutivos}</td>
                    <td className="td-num">
                      {row.abiertos > 0
                        ? <span className="dash-num-warn">{row.abiertos}</span>
                        : <span className="dash-num-ok">0</span>}
                    </td>
                    <td className="td-num">
                      {row.criticos > 0
                        ? <span className="dash-num-critico">{row.criticos}</span>
                        : <span className="cell-empty">—</span>}
                    </td>
                    <td className="td-num">
                      {row.slaOk !== null
                        ? <SlaChip pct={row.slaOk} />
                        : <span className="cell-empty">—</span>}
                    </td>
                    <td>
                      <div className="td-actions">
                        <button type="button" className="btn-row" onClick={() => onNavegar?.('proyectos', row.id)}>🏘</button>
                        <button type="button" className="btn-row" onClick={() => onNavegar?.('propietarios', row.id)}>👥</button>
                        <button type="button" className="btn-row" onClick={() => onNavegar?.('ejecutivos', row.id)}>👤</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ── Actividad reciente global ── */}
      {recientes.length > 0 && (
        <section className="dash-section">
          <h3 className="dash-section-title">Actividad reciente · últimos {recientes.length} casos</h3>
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Inmobiliaria</th>
                  <th>Caso</th>
                  <th>Estado</th>
                  <th>Prioridad</th>
                  <th>Ingreso</th>
                  <th>Hace</th>
                </tr>
              </thead>
              <tbody>
                {recientes.map(c => {
                  const inmNombre = inmsMap[c._inmId] || '—';
                  const cerrado   = ESTADOS_CERRADOS.includes(c.estado);
                  return (
                    <tr key={c.id}>
                      <td className="td-strong">{inmNombre}</td>
                      <td style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.titulo || <span className="cell-empty">Sin título</span>}
                      </td>
                      <td>
                        <span className={`dash-estado-badge ${cerrado ? 'cerrado' : 'abierto'}`}>
                          {c.estado}
                        </span>
                      </td>
                      <td>
                        {c.prioridad === 'Crítica'
                          ? <span className="dash-pill critico" style={{ fontSize: 10.5 }}>{c.prioridad}</span>
                          : <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{c.prioridad || '—'}</span>}
                      </td>
                      <td className="td-date">{formatFecha(c.fecha_ingreso)}</td>
                      <td className="td-date">{haceN(c.fecha_ingreso)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ── Drawer detalle inmobiliaria ── */}
      {drawerInmId && (
        <AdminInmobiliariaDrawer
          inmId={drawerInmId}
          onClose={() => setDrawerInmId(null)}
          onNavegar={onNavegar}
        />
      )}
    </div>
  );
}

/* ── Sub-components ──────────────────────────────────────────────────────── */

function KpiCard({ icon, label, value, sub, accent, onClick }) {
  return (
    <button
      className={`dash-kpi-card${accent ? ` ${accent}` : ''}${onClick ? ' clickable' : ''}`}
      onClick={onClick}
      type="button"
    >
      <span className="dash-kpi-icon">{icon}</span>
      <span className="dash-kpi-value">{value}</span>
      <span className="dash-kpi-label">{label}</span>
      {sub && <span style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{sub}</span>}
    </button>
  );
}

function CoberturaBar({ pct }) {
  const color = pct >= 80 ? 'var(--sev-ok)' : pct >= 50 ? 'var(--sev-medio)' : 'var(--sev-critico)';
  return (
    <div className="dash-cob-wrap" title={`${pct}% con propietario`}>
      <div className="dash-cob-bar">
        <div className="dash-cob-fill" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="dash-cob-pct" style={{ color }}>{pct}%</span>
    </div>
  );
}

function SlaChip({ pct }) {
  const cls = pct >= 80 ? 'ok' : pct >= 50 ? 'warn' : 'critico';
  return <span className={`dash-sla-chip ${cls}`}>{pct}%</span>;
}
