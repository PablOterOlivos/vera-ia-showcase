import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart, Bar, Cell,
  LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from 'recharts';
import { supabase } from '../../lib/supabase';
import { ESTADOS_CERRADOS } from '../../lib/casos';
import './GerenciaOperacion.css';

const PARTIDA_ICON = {
  'Estructural':        '🏗',
  'Terminaciones':      '🎨',
  'Instalaciones':      '⚡',
  'Impermeabilización': '💧',
  'Climatización':      '❄️',
  'Carpintería':        '🪵',
};

const PERIODO_LABEL = { mes: 'Este mes', trim: 'Últimos 3 meses', anio: 'Últimos 12 meses' };
function inicioPeriodo(key) {
  const r = new Date();
  if (key === 'mes')  { r.setDate(1); r.setHours(0,0,0,0); return r; }
  if (key === 'trim') { r.setMonth(r.getMonth() - 2); r.setDate(1); r.setHours(0,0,0,0); return r; }
  if (key === 'anio') { r.setFullYear(r.getFullYear() - 1); r.setHours(0,0,0,0); return r; }
  return r;
}
function dias(a, b) {
  if (!a || !b) return null;
  const d = (new Date(b) - new Date(a)) / 86400000;
  return d >= 0 ? d : null;
}
function avg(arr) {
  if (arr.length === 0) return null;
  return arr.reduce((s, n) => s + n, 0) / arr.length;
}

// Etapas del funnel — orden cronológico del flujo.
const FUNNEL_ETAPAS = [
  { key: 'reportado',  label: 'Reportado',  color: '#6b7280' },
  { key: 'visita',     label: 'Visita',     color: '#8b5cf6' },
  { key: 'ot',         label: 'OT',         color: '#f97316' },
  { key: 'reparacion', label: 'Reparación', color: '#ef4444' },
  { key: 'qc',         label: 'QC',         color: '#ec4899' },
  { key: 'cerrado',    label: 'Cerrado',    color: '#10b981' },
];

// Pares de etapas para "tiempo entre". El color de cada tramo matchea con
// la etapa de destino del funnel — visualmente conecta los dos charts.
const TRAMOS = [
  { key: 'r_v',  label: 'Reportado → Visita', from: 'fecha_ingreso',        to: 'fecha_visita_tecnica',    color: '#8b5cf6' /* Visita */ },
  { key: 'v_ot', label: 'Visita → OT',        from: 'fecha_visita_tecnica', to: 'ot_fecha',                color: '#f97316' /* OT */ },
  { key: 'ot_r', label: 'OT → Reparación',    from: 'ot_fecha',             to: 'fecha_inicio_reparacion', color: '#ef4444' /* Reparación */ },
  { key: 'r_qc', label: 'Reparación → QC',    from: 'fecha_fin_reparacion', to: 'qc_fecha',                color: '#ec4899' /* QC */ },
  { key: 'qc_c', label: 'QC → Cierre',        from: 'qc_fecha',             to: 'fecha_cierre',            color: '#10b981' /* Cerrado */ },
];

function ChartTooltip({ active, payload, label, formatter }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="go-tt">
      {label && <div className="go-tt-label">{label}</div>}
      {payload.map((entry, i) => (
        <div key={i} className="go-tt-row">
          <span className="go-tt-dot" style={{ background: entry.color || entry.payload?.color }} />
          <span className="go-tt-name">{entry.name}:</span>
          <span className="go-tt-val">{formatter ? formatter(entry.value) : entry.value}</span>
        </div>
      ))}
    </div>
  );
}

function ChartCard({ titulo, subtitulo, children }) {
  return (
    <div className="go-chart-card">
      <div className="go-chart-head">
        <span className="go-chart-titulo">{titulo}</span>
        {subtitulo && <span className="go-chart-sub">{subtitulo}</span>}
      </div>
      <div className="go-chart-body">{children}</div>
    </div>
  );
}

export default function GerenciaOperacion({ ejecutivo }) {
  const [casos,        setCasos]        = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [error,        setError]        = useState(null);
  const [periodo,      setPeriodo]      = useState('mes');
  const [proyecto,     setProyecto]     = useState('todos');
  const [actualizadoA, setActualizadoA] = useState(null);

  const cargar = useCallback(async () => {
    if (!ejecutivo?.inmobiliaria_id) return;
    setLoading(true); setError(null);
    try {
      const haceAnio = new Date(); haceAnio.setFullYear(haceAnio.getFullYear() - 1);
      const { data, error: err } = await supabase
        .from('casos_postventa')
        .select(`
          id, estado, prioridad, partida, vivienda_id,
          fecha_ingreso, fecha_visita_tecnica, ot_fecha, ot_numero,
          fecha_inicio_reparacion, avance_fecha, fecha_fin_reparacion,
          termino_reportado_en, qc_fecha, fecha_entrega, recepcion_fecha,
          fecha_cierre,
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

  // Lista de proyectos disponibles (para el filtro)
  const proyectos = useMemo(() => {
    const set = new Set();
    casos.forEach(c => { if (c.vivienda?.proyecto_edificio) set.add(c.vivienda.proyecto_edificio); });
    return ['todos', ...[...set].sort()];
  }, [casos]);

  const m = useMemo(() => {
    const desde = inicioPeriodo(periodo);
    const filtrados = casos.filter(c => {
      if (!c.fecha_ingreso || new Date(c.fecha_ingreso) < desde) return false;
      if (proyecto !== 'todos' && c.vivienda?.proyecto_edificio !== proyecto) return false;
      return true;
    });

    // ── Funnel: cuántos casos pasaron por cada etapa
    const funnel = {
      reportado:  filtrados.length,
      visita:     filtrados.filter(c => c.fecha_visita_tecnica).length,
      ot:         filtrados.filter(c => c.ot_fecha || c.ot_numero).length,
      reparacion: filtrados.filter(c => c.fecha_inicio_reparacion || c.avance_fecha).length,
      qc:         filtrados.filter(c => c.qc_fecha).length,
      cerrado:    filtrados.filter(c => ESTADOS_CERRADOS.includes(c.estado) && c.fecha_cierre).length,
    };
    const funnelData = FUNNEL_ETAPAS.map(et => ({
      label: et.label,
      value: funnel[et.key],
      color: et.color,
      pct: funnel.reportado > 0 ? Math.round(funnel[et.key] / funnel.reportado * 100) : 0,
    }));

    // ── Tiempos promedio entre etapas (días)
    const tramosData = TRAMOS.map(t => {
      const valores = filtrados
        .map(c => dias(c[t.from], c[t.to]))
        .filter(v => v != null);
      const promedio = avg(valores);
      return {
        label: t.label,
        promedio: promedio != null ? Math.round(promedio * 10) / 10 : null,
        n: valores.length,
        color: t.color,
      };
    });

    // ── Reincidencia por partida (viviendas con 2+ casos cerrados en la misma partida)
    const cerradosPorVivPartida = filtrados
      .filter(c => ESTADOS_CERRADOS.includes(c.estado) && c.vivienda_id && c.partida)
      .reduce((acc, c) => {
        const k = `${c.vivienda_id}|${c.partida}`;
        acc[k] = (acc[k] || 0) + 1;
        return acc;
      }, {});
    // Solo combinaciones reincidentes (count > 1)
    const reincidPorPartida = {};
    Object.entries(cerradosPorVivPartida).forEach(([k, n]) => {
      if (n < 2) return;
      const partida = k.split('|')[1];
      reincidPorPartida[partida] = (reincidPorPartida[partida] || 0) + 1;
    });
    const reincidData = Object.entries(reincidPorPartida)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([partida, n]) => ({ partida, n }));

    // ── Top partidas del periodo (volumen de casos ingresados por partida)
    const porPartida = Object.entries(
      filtrados.reduce((acc, c) => {
        if (c.partida) acc[c.partida] = (acc[c.partida] || 0) + 1;
        return acc;
      }, {})
    ).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([partida, n]) => ({ partida, n }));

    return { filtrados: filtrados.length, funnelData, tramosData, reincidData, porPartida };
  }, [casos, periodo, proyecto]);

  if (loading) return <div className="go-loading">Cargando operación…</div>;
  if (error)   return <div className="go-error">⚠ {error} <button type="button" onClick={cargar} style={{marginLeft:8}}>Reintentar</button></div>;

  if (casos.length === 0) {
    return (
      <div className="go-empty">
        <div className="go-empty-icon">📊</div>
        <div className="go-empty-titulo">Sin datos para mostrar</div>
        <div className="go-empty-sub">
          Cuando la inmobiliaria registre casos, los indicadores de operación aparecerán aquí.
        </div>
      </div>
    );
  }

  const fmtDias = (v) => v == null ? '—' : `${v} d`;
  const fmtN    = (v) => v ?? '—';

  return (
    <div className="go-root">
      {/* ── Saludo / contexto ── */}
      <div className="go-saludo">
        <h2 className="go-saludo-titulo">Operación postventa</h2>
        <p className="go-saludo-sub">
          {ejecutivo?.inmobiliaria?.nombre_empresa || 'Tu inmobiliaria'}
          {' · '}{m.filtrados} caso{m.filtrados === 1 ? '' : 's'} en el periodo
        </p>
      </div>

      {/* ── Toolbar: periodo + proyecto + refresh ── */}
      <div className="go-toolbar">
        <div className="go-periodo">
          {Object.entries(PERIODO_LABEL).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`go-periodo-btn${periodo === key ? ' active' : ''}`}
              onClick={() => setPeriodo(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="go-toolbar-right">
          <select
            className="go-select"
            value={proyecto}
            onChange={e => setProyecto(e.target.value)}
            aria-label="Filtrar por proyecto"
          >
            {proyectos.map(p => (
              <option key={p} value={p}>{p === 'todos' ? 'Todos los proyectos' : p}</option>
            ))}
          </select>
          {actualizadoA && (
            <span className="go-actualizado">
              {actualizadoA.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button
            type="button"
            className="go-btn-refresh"
            onClick={cargar}
            disabled={loading}
            title="Recargar datos"
            aria-label="Recargar"
          >
            ↺
          </button>
        </div>
      </div>

      {/* ── 1. Funnel del flujo ── */}
      <ChartCard
        titulo="🚪 Funnel del flujo"
        subtitulo="Cuántos casos llegaron a cada etapa en el periodo"
      >
        {m.filtrados === 0 ? (
          <p className="go-empty-text">Sin casos en el periodo seleccionado.</p>
        ) : (
          <ResponsiveContainer width="100%" height={Math.max(180, m.funnelData.length * 36)}>
            <BarChart data={m.funnelData} layout="vertical" barCategoryGap={4} margin={{ top: 4, right: 40, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" stroke="var(--text-muted)" fontSize={11} allowDecimals={false} />
              <YAxis type="category" dataKey="label" stroke="var(--text-muted)" fontSize={11} width={90} />
              <Tooltip content={<ChartTooltip formatter={fmtN} />} />
              <Bar dataKey="value" name="Casos" maxBarSize={20} radius={[0, 4, 4, 0]} label={{ position: 'right', fill: 'var(--text-muted)', fontSize: 11, formatter: (v) => `${v}` }}>
                {m.funnelData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </ChartCard>

      {/* ── 2. Tiempo promedio entre etapas ── */}
      <ChartCard
        titulo="⏱ Tiempo promedio entre etapas"
        subtitulo="Días que tarda un caso en pasar de una etapa a la siguiente"
      >
        {m.tramosData.every(t => t.promedio == null) ? (
          <p className="go-empty-text">Sin suficientes casos cerrados para calcular tiempos.</p>
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={m.tramosData} margin={{ top: 16, right: 24, bottom: 8, left: 0 }}>
              <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={10} interval={0} angle={-15} textAnchor="end" height={60} />
              <YAxis stroke="var(--text-muted)" fontSize={11} tickFormatter={v => `${v}d`} />
              <Tooltip content={<ChartTooltip formatter={fmtDias} />} />
              <Line
                type="monotone"
                dataKey="promedio"
                name="Días promedio"
                stroke="var(--vera-orange)"
                strokeWidth={2.5}
                dot={(props) => {
                  const { cx, cy, index } = props;
                  const color = m.tramosData[index]?.color || 'var(--vera-orange)';
                  return <circle cx={cx} cy={cy} r={6} fill={color} stroke="var(--bg-card)" strokeWidth={2} />;
                }}
                activeDot={{ r: 8 }}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </ChartCard>

      {/* ── Top partidas del periodo (volumen) ── */}
      <ChartCard
        titulo="🏗 Top partidas del periodo"
        subtitulo="Concentración de casos ingresados por partida — dónde está el volumen del trabajo"
      >
        {m.porPartida.length === 0 ? (
          <p className="go-empty-text">Sin casos en el periodo seleccionado.</p>
        ) : (
          <div className="go-reincid-list">
            {m.porPartida.map(r => {
              const max = m.porPartida[0].n || 1;
              const pct = Math.round(r.n / max * 100);
              return (
                <div key={r.partida} className="go-reincid-row">
                  <div className="go-reincid-label">
                    {PARTIDA_ICON[r.partida] && <span>{PARTIDA_ICON[r.partida]}</span>}
                    <span>{r.partida}</span>
                  </div>
                  <div className="go-reincid-bar">
                    <div className="go-reincid-fill go-reincid-fill--volumen" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="go-reincid-val">
                    <span className="go-reincid-num">{r.n}</span>
                    <span className="go-reincid-unit">caso{r.n === 1 ? '' : 's'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ChartCard>

      {/* ── 3. Reincidencia por partida ── */}
      <ChartCard
        titulo="🔁 Reincidencia por partida"
        subtitulo="Viviendas con 2+ casos cerrados en la misma partida — indica problemas estructurales de obra"
      >
        {m.reincidData.length === 0 ? (
          <p className="go-empty-text">Sin reincidencia en el periodo. 🎉</p>
        ) : (
          <div className="go-reincid-list">
            {m.reincidData.map(r => {
              const max = m.reincidData[0].n || 1;
              const pct = Math.round(r.n / max * 100);
              return (
                <div key={r.partida} className="go-reincid-row">
                  <div className="go-reincid-label">
                    {PARTIDA_ICON[r.partida] && <span>{PARTIDA_ICON[r.partida]}</span>}
                    <span>{r.partida}</span>
                  </div>
                  <div className="go-reincid-bar">
                    <div className="go-reincid-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="go-reincid-val">
                    <span className="go-reincid-num">{r.n}</span>
                    <span className="go-reincid-unit">vivienda{r.n === 1 ? '' : 's'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ChartCard>
    </div>
  );
}
