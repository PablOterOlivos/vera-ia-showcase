import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ResponsiveContainer,
  LineChart, Line,
  BarChart, Bar,
  PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine,
} from 'recharts';
import { supabase } from '../../lib/supabase';
import { ESTADOS_CERRADOS } from '../../lib/casos';
import InfoTip from '../shared/InfoTip';
import './GerenciaInicio.css';

const SLA_DIAS = { 'Crítica': 3, 'Alta': 7, 'Media': 15, 'Baja': 30 };
const SLA_OBJETIVO = 80; // % objetivo de cumplimiento

// Mapeo estado → etapa del flujo (5 grupos para el donut)
const ESTADO_A_ETAPA = {
  'Abierta':                 'Inicial',
  'Asignada':                'Inicial',
  'En revisión':             'Inicial',
  'Visita programada':       'Visita',
  'Visita en curso':         'Visita',
  'En diagnóstico':          'Visita',
  'OT emitida':              'OT',
  'En ejecución':            'Reparación',
  'Reparación en ejecución': 'Reparación',
  'QC pendiente':            'QC',
  'QC rechazado':            'QC',
  'Entrega pendiente':       'Entrega',
  'Evaluación':              'Entrega',
};
const ETAPAS_ORDEN = ['Inicial', 'Visita', 'OT', 'Reparación', 'QC', 'Entrega'];
const ETAPA_COLOR = {
  'Inicial':    '#6b7280',
  'Visita':     '#8b5cf6',
  'OT':         '#f97316',
  'Reparación': '#ef4444',
  'QC':         '#ec4899',
  'Entrega':    '#10b981',
};

const COLORES_LINEA = {
  ingresados: '#FF6428',
  cerrados:   '#10b981',
};

function formatCLP(n) {
  if (!n) return '—';
  return '$' + Math.round(n).toLocaleString('es-CL');
}

function startOfMonth(d = new Date()) { const r = new Date(d); r.setDate(1); r.setHours(0,0,0,0); return r; }
function diasEntre(a, b) { return (new Date(b) - new Date(a)) / 86400000; }
function inicioPeriodo(key) {
  const r = new Date();
  if (key === 'mes')  { r.setDate(1); r.setHours(0,0,0,0); return r; }
  if (key === 'trim') { r.setMonth(r.getMonth() - 2); r.setDate(1); r.setHours(0,0,0,0); return r; }
  if (key === 'anio') { r.setFullYear(r.getFullYear() - 1); r.setHours(0,0,0,0); return r; }
  return r;
}
const PERIODO_LABEL = { mes: 'Este mes', trim: 'Últimos 3 meses', anio: 'Últimos 12 meses' };
const MES_ABBR = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
function mesKey(d) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; }
function mesLabel(d) { return `${MES_ABBR[d.getMonth()]} '${String(d.getFullYear()).slice(2)}`; }

// ── KPIs ─────────────────────────────────────────────────────────────────
function Kpi({ icon, label, value, sub, accent, info }) {
  return (
    <div className={`gi-kpi${accent ? ` gi-kpi--${accent}` : ''}`}>
      <div className="gi-kpi-icon">{icon}</div>
      <div className="gi-kpi-body">
        <div className="gi-kpi-value">{value}</div>
        <div className="gi-kpi-label">
          {label}
          {info && <InfoTip text={info} />}
        </div>
        {sub && <div className="gi-kpi-sub">{sub}</div>}
      </div>
    </div>
  );
}

// ── Card contenedora (todos los charts viven dentro de una) ──────────────
function ChartCard({ titulo, subtitulo, children, full }) {
  return (
    <div className={`gi-chart-card${full ? ' gi-chart-card--full' : ''}`}>
      <div className="gi-chart-head">
        <span className="gi-chart-titulo">{titulo}</span>
        {subtitulo && <span className="gi-chart-sub">{subtitulo}</span>}
      </div>
      <div className="gi-chart-body">{children}</div>
    </div>
  );
}

// ── Tooltip custom (estilo neutro, theme-aware) ──────────────────────────
function ChartTooltip({ active, payload, label, formatter }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="gi-tt">
      {label && <div className="gi-tt-label">{label}</div>}
      {payload.map((entry, i) => (
        <div key={i} className="gi-tt-row">
          <span className="gi-tt-dot" style={{ background: entry.color }} />
          <span className="gi-tt-name">{entry.name}:</span>
          <span className="gi-tt-val">{formatter ? formatter(entry.value) : entry.value}</span>
        </div>
      ))}
    </div>
  );
}

export default function GerenciaInicio({ ejecutivo }) {
  const [casos,        setCasos]        = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [error,        setError]        = useState(null);
  const [periodo,      setPeriodo]      = useState('mes');
  const [actualizadoA, setActualizadoA] = useState(null);

  const cargar = useCallback(async () => {
    if (!ejecutivo?.inmobiliaria_id) return;
    setLoading(true); setError(null);
    try {
      // Trae los últimos 12 meses una sola vez. El periodo se aplica en cliente.
      const haceAnio = new Date(); haceAnio.setFullYear(haceAnio.getFullYear() - 1);
      const { data, error: err } = await supabase
        .from('casos_postventa')
        .select(`
          id, estado, prioridad, partida, fecha_ingreso, fecha_cierre, vivienda_id,
          especialista_asignado, trabajador_id, cotizacion_costo_clp, cotizacion_aprobada, csat,
          trabajador:trabajadores(nombre),
          vivienda:viviendas!inner(inmobiliaria_id, proyecto_edificio)
        `)
        .eq('viviendas.inmobiliaria_id', ejecutivo.inmobiliaria_id)
        .gte('fecha_ingreso', haceAnio.toISOString());
      if (err) throw err;
      setCasos(data ?? []);
      setActualizadoA(new Date());
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [ejecutivo?.inmobiliaria_id]);

  useEffect(() => { cargar(); }, [cargar]);

  // ── Métricas del periodo ───────────────────────────────────────────
  const m = useMemo(() => {
    const desde = inicioPeriodo(periodo);

    const abiertos    = casos.filter(c => !ESTADOS_CERRADOS.includes(c.estado));
    const criticos    = abiertos.filter(c => c.prioridad === 'Crítica');
    const ingresPer   = casos.filter(c => c.fecha_ingreso && new Date(c.fecha_ingreso) >= desde);
    const cerradosPer = casos.filter(c =>
      ESTADOS_CERRADOS.includes(c.estado) &&
      c.fecha_cierre && new Date(c.fecha_cierre) >= desde
    );

    const enPlazo = cerradosPer.filter(c => {
      const dias = diasEntre(c.fecha_ingreso, c.fecha_cierre);
      return dias <= (SLA_DIAS[c.prioridad] ?? SLA_DIAS.Media);
    });
    const slaPct = cerradosPer.length > 0
      ? Math.round((enPlazo.length / cerradosPer.length) * 100)
      : null;

    const costoPer = ingresPer
      .filter(c => c.cotizacion_aprobada && c.cotizacion_costo_clp)
      .reduce((acc, c) => acc + Number(c.cotizacion_costo_clp || 0), 0);

    // Tiempo promedio de cierre del periodo (días)
    const conTiempo = cerradosPer.filter(c => c.fecha_ingreso && c.fecha_cierre);
    const tiempoPromedio = conTiempo.length > 0
      ? (conTiempo.reduce((a, c) => a + diasEntre(c.fecha_ingreso, c.fecha_cierre), 0) / conTiempo.length)
      : null;

    // Tasa de reincidencia: viviendas con 2+ casos / viviendas con caso.
    // Indica problemas estructurales (rescatado del PremiumTab legacy).
    const casosPorViv = new Map();
    for (const c of casos) {
      if (!c.vivienda_id) continue;
      casosPorViv.set(c.vivienda_id, (casosPorViv.get(c.vivienda_id) || 0) + 1);
    }
    const vivsConCasos = casosPorViv.size;
    const vivsRecurrentes = [...casosPorViv.values()].filter(n => n >= 2).length;
    const tasaReincidencia = vivsConCasos > 0
      ? Math.round((vivsRecurrentes / vivsConCasos) * 100)
      : 0;

    const conCsat = cerradosPer.filter(c => c.csat != null);
    const csatPromedio = conCsat.length > 0
      ? (conCsat.reduce((a, c) => a + Number(c.csat), 0) / conCsat.length)
      : null;

    // Top supervisor del periodo (cerrados)
    const porSup = Object.entries(
      cerradosPer.reduce((acc, c) => {
        if (c.especialista_asignado) acc[c.especialista_asignado] = (acc[c.especialista_asignado] || 0) + 1;
        return acc;
      }, {})
    ).sort((a, b) => b[1] - a[1]);
    const topSup = porSup[0] || null;

    // ── Gráfico 1: Evolución mensual (12 meses, ingresados vs cerrados)
    const meses = [];
    const hoy = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
      meses.push({ key: mesKey(d), label: mesLabel(d), ingresados: 0, cerrados: 0, slaPct: null });
    }
    const mesIdx = Object.fromEntries(meses.map((m, i) => [m.key, i]));

    casos.forEach(c => {
      if (c.fecha_ingreso) {
        const k = mesKey(new Date(c.fecha_ingreso));
        if (k in mesIdx) meses[mesIdx[k]].ingresados += 1;
      }
      if (ESTADOS_CERRADOS.includes(c.estado) && c.fecha_cierre) {
        const k = mesKey(new Date(c.fecha_cierre));
        if (k in mesIdx) meses[mesIdx[k]].cerrados += 1;
      }
    });

    // SLA por mes (cerrados a tiempo / total cerrados del mes)
    const slaPorMes = meses.map(mm => ({ ...mm }));
    casos.forEach(c => {
      if (!ESTADOS_CERRADOS.includes(c.estado) || !c.fecha_cierre || !c.fecha_ingreso) return;
      const k = mesKey(new Date(c.fecha_cierre));
      if (!(k in mesIdx)) return;
      const idx = mesIdx[k];
      slaPorMes[idx]._totalSla = (slaPorMes[idx]._totalSla || 0) + 1;
      const dias = diasEntre(c.fecha_ingreso, c.fecha_cierre);
      if (dias <= (SLA_DIAS[c.prioridad] ?? SLA_DIAS.Media)) {
        slaPorMes[idx]._enPlazoSla = (slaPorMes[idx]._enPlazoSla || 0) + 1;
      }
    });
    const slaChart = slaPorMes.map(mm => ({
      label: mm.label,
      sla: mm._totalSla > 0 ? Math.round((mm._enPlazoSla || 0) / mm._totalSla * 100) : null,
      total: mm._totalSla || 0,
    }));

    // ── Gráfico 3: Distribución de casos abiertos por etapa
    const porEtapa = abiertos.reduce((acc, c) => {
      const e = ESTADO_A_ETAPA[c.estado] || 'Inicial';
      acc[e] = (acc[e] || 0) + 1;
      return acc;
    }, {});
    const donutData = ETAPAS_ORDEN
      .filter(e => porEtapa[e])
      .map(e => ({ name: e, value: porEtapa[e], color: ETAPA_COLOR[e] }));

    return {
      abiertos:    abiertos.length,
      criticos:    criticos.length,
      cerradosPer: cerradosPer.length,
      ingresPer:   ingresPer.length,
      slaPct,
      costoPer,
      tiempoPromedio,
      csatPromedio,
      tasaReincidencia,
      vivsRecurrentes,
      topSup,
      meses,
      slaChart,
      donutData,
    };
  }, [casos, periodo]);

  if (loading) return <div className="gi-loading">Cargando KPIs…</div>;
  if (error)   return <div className="gi-error">⚠ {error} <button type="button" onClick={cargar} style={{marginLeft:8}}>Reintentar</button></div>;

  if (casos.length === 0) {
    return (
      <div className="gi-empty">
        <div className="gi-empty-icon">📊</div>
        <div className="gi-empty-titulo">Sin datos para mostrar</div>
        <div className="gi-empty-sub">
          Cuando la inmobiliaria registre casos de postventa, los KPIs aparecerán aquí.
        </div>
      </div>
    );
  }

  const periodoLabel = PERIODO_LABEL[periodo].toLowerCase();
  const tooltipFmtNum = (v) => v ?? '—';
  const tooltipFmtPct = (v) => v != null ? `${v}%` : '—';

  return (
    <div className="gi-root">
      {/* ── Saludo ── */}
      <div className="gi-saludo">
        <h2 className="gi-saludo-titulo">
          {(() => {
            const h = new Date().getHours();
            return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
          })()}, {ejecutivo?.nombre?.split(' ')[0] ?? 'Gerente'} 👋
        </h2>
        <p className="gi-saludo-fecha">
          {new Date().toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })}
          {' · '}{ejecutivo?.inmobiliaria?.nombre_empresa || 'Tu inmobiliaria'}
        </p>
      </div>

      {/* ── Toolbar ── */}
      <div className="gi-toolbar">
        <div className="gi-periodo">
          {Object.entries(PERIODO_LABEL).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`gi-periodo-btn${periodo === key ? ' active' : ''}`}
              onClick={() => setPeriodo(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="gi-toolbar-right">
          {actualizadoA && (
            <span className="gi-actualizado">
              Actualizado {actualizadoA.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button
            type="button"
            className="gi-btn-refresh"
            onClick={cargar}
            disabled={loading}
            title="Recargar datos"
            aria-label="Recargar"
          >
            ↺
          </button>
        </div>
      </div>

      {/* ── KPIs (4 cards) ── Los esenciales para un gerente de inmobiliaria.
          Ingresados/cerrados se ven en el line chart de abajo, y top
          supervisor en el ranking — ambos eliminados de los KPIs por
          redundancia. */}
      <div className="gi-kpis">
        <Kpi
          icon="✅"
          label={`SLA cumplido (${periodoLabel})`}
          info="SLA (Service Level Agreement) — % de casos cerrados dentro del plazo comprometido según prioridad: Crítica 3 días, Alta 7, Media 15, Baja 30. Objetivo del negocio: ≥ 80%."
          value={m.slaPct != null ? `${m.slaPct}%` : '—'}
          sub={m.slaPct != null ? `${m.cerradosPer} cerrados` : 'Sin cerrados en el periodo'}
          accent={m.slaPct != null && m.slaPct < 70 ? 'warn' : 'ok'}
        />
        <Kpi
          icon="📂"
          label="Casos abiertos (hoy)"
          info="Casos en cualquier estado distinto de Cerrada/Resuelta/Rechazada. 'Críticos' son los marcados con prioridad Crítica — requieren respuesta en máximo 3 días."
          value={m.abiertos}
          sub={`${m.criticos} crítico${m.criticos === 1 ? '' : 's'}`}
          accent={m.criticos > 0 ? 'warn' : null}
        />
        <Kpi
          icon="⏱"
          label={`Tiempo prom. cierre (${periodoLabel})`}
          info="Promedio de días desde que ingresa el caso hasta que se cierra. Solo cuenta los casos cerrados en el periodo seleccionado. Indicador de eficiencia operativa."
          value={m.tiempoPromedio != null ? `${m.tiempoPromedio.toFixed(1)} d` : '—'}
          sub={m.tiempoPromedio != null ? `${m.cerradosPer} casos cerrados` : 'sin cerrados'}
        />
        <Kpi
          icon="⭐"
          label="CSAT promedio"
          info="CSAT (Customer Satisfaction Score) — nota promedio que el propietario le pone al servicio postventa al cierre del caso. Escala de 1 a 5. Refleja la calidad percibida del trabajo del equipo."
          value={m.csatPromedio != null ? m.csatPromedio.toFixed(1) : '—'}
          sub={m.csatPromedio != null ? 'sobre 5' : 'sin evaluaciones'}
        />
        <Kpi
          icon="🔁"
          label="Tasa de reincidencia"
          info="% de viviendas con 2 o más casos sobre las viviendas con casos. Indica problemas estructurales o sistémicos: cuando supera 20%, hay algo de fondo más allá de la postventa puntual."
          value={`${m.tasaReincidencia}%`}
          sub={`${m.vivsRecurrentes} vivienda${m.vivsRecurrentes === 1 ? '' : 's'} con 2+ casos`}
          accent={m.tasaReincidencia > 20 ? 'warn' : null}
        />
      </div>

      {/* ── Row 1: Evolución mensual + SLA por mes ── */}
      <div className="gi-grid-2">
        <ChartCard
          titulo="📈 Evolución mensual de casos"
          subtitulo="Últimos 12 meses · ingresados vs cerrados"
        >
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={m.meses} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
              <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={11} />
              <YAxis stroke="var(--text-muted)" fontSize={11} allowDecimals={false} />
              <Tooltip content={<ChartTooltip formatter={tooltipFmtNum} />} />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
              <Line type="monotone" dataKey="ingresados" name="Ingresados" stroke={COLORES_LINEA.ingresados} strokeWidth={2.2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
              <Line type="monotone" dataKey="cerrados"   name="Cerrados"   stroke={COLORES_LINEA.cerrados}   strokeWidth={2.2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          titulo="🎯 SLA cumplido mes a mes"
          subtitulo={`% cerrados a tiempo · objetivo ${SLA_OBJETIVO}%`}
        >
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={m.slaChart} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
              <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={11} />
              <YAxis stroke="var(--text-muted)" fontSize={11} domain={[0, 100]} tickFormatter={v => `${v}%`} />
              <Tooltip content={<ChartTooltip formatter={tooltipFmtPct} />} />
              <ReferenceLine y={SLA_OBJETIVO} stroke="var(--vera-orange)" strokeDasharray="4 3" />
              <Bar dataKey="sla" name="SLA" radius={[4, 4, 0, 0]}>
                {m.slaChart.map((entry, i) => (
                  <Cell key={i} fill={entry.sla == null ? 'var(--bg-muted)' : entry.sla >= SLA_OBJETIVO ? '#10b981' : entry.sla >= 60 ? '#f59e0b' : '#ef4444'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* ── Row 2: Distribución por etapa (donut) ── */}
      <ChartCard
        titulo="🍩 Casos abiertos por etapa del flujo"
        subtitulo="Identifica cuellos de botella"
        full
      >
        {m.donutData.length === 0 ? (
          <p className="gi-empty-text">Sin casos abiertos.</p>
        ) : (
          <div className="gi-donut-wrap">
            <ResponsiveContainer width="100%" height={240}>
              <PieChart>
                <Tooltip content={<ChartTooltip formatter={tooltipFmtNum} />} />
                <Pie
                  data={m.donutData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius="55%"
                  outerRadius="85%"
                  paddingAngle={2}
                  stroke="var(--bg-card)"
                >
                  {m.donutData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="gi-donut-legend">
              {m.donutData.map(d => (
                <div key={d.name} className="gi-donut-legend-row">
                  <span className="gi-donut-dot" style={{ background: d.color }} />
                  <span className="gi-donut-name">{d.name}</span>
                  <span className="gi-donut-val">{d.value}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </ChartCard>

    </div>
  );
}
