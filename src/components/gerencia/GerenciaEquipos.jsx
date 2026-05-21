import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine, Cell,
} from 'recharts';
import { supabase } from '../../lib/supabase';
import { ESTADOS_CERRADOS } from '../../lib/casos';
import InfoTip from '../shared/InfoTip';
import './GerenciaEquipos.css';

const INFO = {
  csat: 'CSAT (Customer Satisfaction Score) — nota promedio que el propietario le pone al servicio postventa al cierre del caso. Escala de 1 a 5.',
  sla:  'SLA (Service Level Agreement) — % de casos cerrados dentro del plazo comprometido según prioridad: Crítica 3 días, Alta 7, Media 15, Baja 30.',
  qc:   'QC OK (Quality Control) — % de OTs aprobadas en el control de calidad del supervisor sin necesidad de re-trabajo.',
  evalSup: 'Evaluación interna — nota promedio que el cierre del caso le pone al supervisor por la gestión integral. Escala 1 a 5.',
  evalMae: 'Evaluación supervisor — nota promedio que el supervisor le pone al maestro por calidad del trabajo en obra. Escala 1 a 5.',
};

const SLA_DIAS = { 'Crítica': 3, 'Alta': 7, 'Media': 15, 'Baja': 30 };

const PERIODO_LABEL = { mes: 'Este mes', trim: 'Últimos 3 meses', anio: 'Últimos 12 meses' };
function inicioPeriodo(key) {
  const r = new Date();
  if (key === 'mes')  { r.setDate(1); r.setHours(0,0,0,0); return r; }
  if (key === 'trim') { r.setMonth(r.getMonth() - 2); r.setDate(1); r.setHours(0,0,0,0); return r; }
  if (key === 'anio') { r.setFullYear(r.getFullYear() - 1); r.setHours(0,0,0,0); return r; }
  return r;
}
function dias(a, b) { return (new Date(b) - new Date(a)) / 86400000; }
function avg(arr) { return arr.length === 0 ? null : arr.reduce((s, n) => s + n, 0) / arr.length; }

function iniciales(nombre) {
  return (nombre ?? '?')
    .split(' ').map(s => s[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
}

// ── Card resumen ────────────────────────────────────────────────────────
function ResumenKpi({ icon, label, value, sub, info }) {
  return (
    <div className="ge-kpi">
      <div className="ge-kpi-icon">{icon}</div>
      <div className="ge-kpi-body">
        <div className="ge-kpi-value">{value}</div>
        <div className="ge-kpi-label">
          {label}
          {info && <InfoTip text={info} />}
        </div>
        {sub && <div className="ge-kpi-sub">{sub}</div>}
      </div>
    </div>
  );
}

// ── Estrellas de evaluación ─────────────────────────────────────────────
function Estrellas({ valor }) {
  if (valor == null) return <span className="ge-eval-none">—</span>;
  const llenas = Math.round(valor);
  return (
    <span className="ge-stars" title={`${valor.toFixed(1)} sobre 5`}>
      {[1, 2, 3, 4, 5].map(i => (
        <span key={i} className={i <= llenas ? 'ge-star ge-star--on' : 'ge-star'}>★</span>
      ))}
      <span className="ge-stars-num">{valor.toFixed(1)}</span>
    </span>
  );
}

// ── Chip de eficiencia (verde/ambar/rojo) ───────────────────────────────
function Chip({ value, suffix = '', goodAbove = 80, midAbove = 60 }) {
  if (value == null) return <span className="ge-chip ge-chip--none">—</span>;
  const cls = value >= goodAbove ? 'ge-chip--ok'
    : value >= midAbove ? 'ge-chip--mid'
    : 'ge-chip--low';
  return <span className={`ge-chip ${cls}`}>{value}{suffix}</span>;
}

export default function GerenciaEquipos({ ejecutivo }) {
  const [casos,        setCasos]        = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [error,        setError]        = useState(null);
  const [periodo,      setPeriodo]      = useState('mes');
  const [actualizadoA, setActualizadoA] = useState(null);

  const cargar = useCallback(async () => {
    if (!ejecutivo?.inmobiliaria_id) return;
    setLoading(true); setError(null);
    try {
      const haceAnio = new Date(); haceAnio.setFullYear(haceAnio.getFullYear() - 1);
      const { data, error: err } = await supabase
        .from('casos_postventa')
        .select(`
          id, estado, prioridad, fecha_ingreso, fecha_cierre,
          especialista_asignado, trabajador_id,
          qc_aprobado, csat,
          eval_supervisor_nota, eval_maestro_nota,
          trabajador:trabajadores(id, nombre, especialidad),
          vivienda:viviendas!inner(inmobiliaria_id)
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

  const m = useMemo(() => {
    const desde = inicioPeriodo(periodo);
    const filtrados = casos.filter(c => c.fecha_ingreso && new Date(c.fecha_ingreso) >= desde);
    const cerrados  = filtrados.filter(c => ESTADOS_CERRADOS.includes(c.estado));

    // ── Agrupar por supervisor (especialista_asignado es string)
    const supMap = {};
    cerrados.forEach(c => {
      const k = c.especialista_asignado;
      if (!k) return;
      if (!supMap[k]) supMap[k] = {
        nombre: k, casos: [], cerrados: 0, enPlazo: 0,
        csatNotas: [], evalNotas: [], tiempos: [],
      };
      supMap[k].casos.push(c);
      supMap[k].cerrados += 1;
      if (c.fecha_cierre && c.fecha_ingreso) {
        const d = dias(c.fecha_ingreso, c.fecha_cierre);
        supMap[k].tiempos.push(d);
        const sla = SLA_DIAS[c.prioridad] ?? SLA_DIAS.Media;
        if (d <= sla) supMap[k].enPlazo += 1;
      }
      if (c.csat != null) supMap[k].csatNotas.push(Number(c.csat));
      if (c.eval_supervisor_nota != null) supMap[k].evalNotas.push(Number(c.eval_supervisor_nota));
    });

    const supervisores = Object.values(supMap).map(s => ({
      nombre: s.nombre,
      cerrados: s.cerrados,
      slaPct: s.cerrados > 0 ? Math.round(s.enPlazo / s.cerrados * 100) : null,
      tiempoProm: avg(s.tiempos),
      csat: avg(s.csatNotas),
      evalProm: avg(s.evalNotas),
    })).sort((a, b) => b.cerrados - a.cerrados);

    // ── Agrupar por maestro (trabajador_id)
    const maeMap = {};
    cerrados.forEach(c => {
      if (!c.trabajador_id) return;
      const k = c.trabajador_id;
      if (!maeMap[k]) maeMap[k] = {
        id: k,
        nombre: c.trabajador?.nombre || `Maestro ${k.slice(0, 6)}`,
        especialidad: c.trabajador?.especialidad || '—',
        casos: [], cerrados: 0, qcOk: 0, qcRev: 0,
        csatNotas: [], evalNotas: [], tiempos: [],
      };
      maeMap[k].casos.push(c);
      maeMap[k].cerrados += 1;
      if (c.qc_aprobado === true) maeMap[k].qcOk += 1;
      if (c.qc_aprobado != null) maeMap[k].qcRev += 1;
      if (c.fecha_cierre && c.fecha_ingreso) {
        maeMap[k].tiempos.push(dias(c.fecha_ingreso, c.fecha_cierre));
      }
      if (c.csat != null) maeMap[k].csatNotas.push(Number(c.csat));
      if (c.eval_maestro_nota != null) maeMap[k].evalNotas.push(Number(c.eval_maestro_nota));
    });

    const maestros = Object.values(maeMap).map(mae => ({
      id: mae.id,
      nombre: mae.nombre,
      especialidad: mae.especialidad,
      cerrados: mae.cerrados,
      qcOkPct: mae.qcRev > 0 ? Math.round(mae.qcOk / mae.qcRev * 100) : null,
      tiempoProm: avg(mae.tiempos),
      csat: avg(mae.csatNotas),
      evalProm: avg(mae.evalNotas),
    })).sort((a, b) => b.cerrados - a.cerrados);

    // ── KPIs resumen
    const csatGlobal = avg(cerrados.filter(c => c.csat != null).map(c => Number(c.csat)));
    const tiempoGlobal = avg(cerrados.filter(c => c.fecha_cierre && c.fecha_ingreso)
      .map(c => dias(c.fecha_ingreso, c.fecha_cierre)));

    // Helper: nombre corto para etiquetas (4 supervisores + ~12 maestros caben
    // mejor con primer nombre + inicial del apellido).
    const nombreCorto = (nombre) => {
      const parts = nombre.split(' ').filter(Boolean);
      if (parts.length === 1) return parts[0];
      return `${parts[0]} ${parts[parts.length - 1][0]}.`;
    };

    // ── Gráfico 1: CSAT por persona (vertical, supervisores + maestros)
    const csatPorPersona = [
      ...supervisores
        .filter(s => s.csat != null)
        .map(s => ({ nombre: s.nombre, label: nombreCorto(s.nombre), rol: 'sup', csat: Number(s.csat.toFixed(2)), n: s.cerrados })),
      ...maestros
        .filter(mm => mm.csat != null)
        .map(mm => ({ nombre: mm.nombre, label: nombreCorto(mm.nombre), rol: 'mae', csat: Number(mm.csat.toFixed(2)), n: mm.cerrados })),
    ].sort((a, b) => b.csat - a.csat);

    // ── Gráfico 2: Carga de trabajo por persona (vertical apilada, supervisores + maestros).
    // Casos del periodo según fecha_ingreso (no fecha_cierre) para incluir abiertos.
    // Supervisores cuentan por especialista_asignado, maestros por trabajador_id.
    const cargaSupMap = {};
    filtrados.forEach(c => {
      const k = c.especialista_asignado;
      if (!k) return;
      if (!cargaSupMap[k]) cargaSupMap[k] = { nombre: k, label: nombreCorto(k), rol: 'sup', cerrados: 0, abiertos: 0, criticos: 0 };
      const cerrado = ESTADOS_CERRADOS.includes(c.estado);
      if (cerrado) cargaSupMap[k].cerrados += 1;
      else if (c.prioridad === 'Crítica') cargaSupMap[k].criticos += 1;
      else cargaSupMap[k].abiertos += 1;
    });
    const cargaMaeMap = {};
    filtrados.forEach(c => {
      if (!c.trabajador_id) return;
      const k = c.trabajador_id;
      const nombre = c.trabajador?.nombre || `Maestro ${k.slice(0, 6)}`;
      if (!cargaMaeMap[k]) cargaMaeMap[k] = { nombre, label: nombreCorto(nombre), rol: 'mae', cerrados: 0, abiertos: 0, criticos: 0 };
      const cerrado = ESTADOS_CERRADOS.includes(c.estado);
      if (cerrado) cargaMaeMap[k].cerrados += 1;
      else if (c.prioridad === 'Crítica') cargaMaeMap[k].criticos += 1;
      else cargaMaeMap[k].abiertos += 1;
    });
    const cargaPersona = [
      ...Object.values(cargaSupMap),
      ...Object.values(cargaMaeMap),
    ].sort((a, b) => (b.cerrados + b.abiertos + b.criticos) - (a.cerrados + a.abiertos + a.criticos));

    return {
      supervisores,
      maestros,
      kpis: {
        nSup: supervisores.length,
        nMae: maestros.length,
        csatGlobal,
        tiempoGlobal,
      },
      csatPorPersona,
      cargaPersona,
    };
  }, [casos, periodo]);

  if (loading) return <div className="ge-loading">Cargando equipos…</div>;
  if (error)   return <div className="ge-error">⚠ {error} <button type="button" onClick={cargar} style={{marginLeft:8}}>Reintentar</button></div>;

  if (casos.length === 0) {
    return (
      <div className="ge-empty">
        <div className="ge-empty-icon">🏆</div>
        <div className="ge-empty-titulo">Sin datos para mostrar</div>
        <div className="ge-empty-sub">
          Cuando se registren casos cerrados, las métricas de los equipos aparecerán aquí.
        </div>
      </div>
    );
  }

  return (
    <div className="ge-root">
      {/* ── Saludo ── */}
      <div className="ge-saludo">
        <h2 className="ge-saludo-titulo">Equipos</h2>
        <p className="ge-saludo-sub">
          {ejecutivo?.inmobiliaria?.nombre_empresa || 'Tu inmobiliaria'}
          {' · evaluaciones y eficiencia del periodo'}
        </p>
      </div>

      {/* ── Toolbar: periodo + refresh ── */}
      <div className="ge-toolbar">
        <div className="ge-periodo">
          {Object.entries(PERIODO_LABEL).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`ge-periodo-btn${periodo === key ? ' active' : ''}`}
              onClick={() => setPeriodo(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="ge-toolbar-right">
          {actualizadoA && (
            <span className="ge-actualizado">
              {actualizadoA.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button
            type="button"
            className="ge-btn-refresh"
            onClick={cargar}
            disabled={loading}
            title="Recargar datos"
            aria-label="Recargar"
          >
            ↺
          </button>
        </div>
      </div>

      {/* ── KPIs resumen ── */}
      <div className="ge-kpis">
        <ResumenKpi icon="🧑‍💼" label="Supervisores activos" info="Supervisores con al menos un caso cerrado o un cierre de OT en el periodo seleccionado. Mide carga real, no headcount." value={m.kpis.nSup} sub="con cierres en el periodo" />
        <ResumenKpi icon="👷"   label="Maestros activos" info="Maestros (OT = Orden de Trabajo) con al menos una OT cerrada en el periodo. Indica disponibilidad real del equipo en obra." value={m.kpis.nMae} sub="con OTs cerradas" />
        <ResumenKpi icon="⭐"   label="CSAT global" info={INFO.csat} value={m.kpis.csatGlobal != null ? m.kpis.csatGlobal.toFixed(1) : '—'} sub={m.kpis.csatGlobal != null ? 'sobre 5' : 'sin evaluaciones'} />
        <ResumenKpi icon="⏱"   label="Tiempo prom. cierre" info="Promedio de días desde que ingresa el caso hasta que se cierra, sobre todos los casos cerrados del equipo en el periodo." value={m.kpis.tiempoGlobal != null ? `${m.kpis.tiempoGlobal.toFixed(1)} d` : '—'} sub="promedio del equipo" />
      </div>

      {/* ── Gráficos: 2 vistas verticales lado a lado — antes del detalle ── */}
      <div className="ge-charts-row">
      <div className="ge-chart-card">
        <div className="ge-chart-head">
          <span className="ge-chart-titulo">
            🎯 CSAT por persona
            <InfoTip text={INFO.csat} />
          </span>
          <span className="ge-chart-sub">Calidad percibida del cliente · objetivo 4.0</span>
        </div>
        {m.csatPorPersona.length === 0 ? (
          <p className="ge-empty-text">Sin evaluaciones de cliente en el periodo.</p>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={m.csatPorPersona} margin={{ top: 16, right: 16, bottom: 60, left: 0 }}>
              <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                stroke="var(--text-muted)"
                fontSize={10}
                interval={0}
                angle={-30}
                textAnchor="end"
                height={70}
              />
              <YAxis domain={[0, 5]} ticks={[0, 1, 2, 3, 4, 5]} stroke="var(--text-muted)" fontSize={11} />
              <Tooltip content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload;
                return (
                  <div className="ge-tt">
                    <div className="ge-tt-label">{p.nombre} <span className="ge-tt-rol">{p.rol === 'sup' ? 'Supervisor' : 'Maestro'}</span></div>
                    <div className="ge-tt-row"><span className="ge-tt-name">CSAT:</span><span className="ge-tt-val">{p.csat.toFixed(1)} / 5</span></div>
                    <div className="ge-tt-row"><span className="ge-tt-name">Casos:</span><span className="ge-tt-val">{p.n}</span></div>
                  </div>
                );
              }} />
              <ReferenceLine y={4} stroke="var(--vera-orange)" strokeDasharray="4 3" />
              <Bar dataKey="csat" name="CSAT" maxBarSize={36} radius={[4, 4, 0, 0]}>
                {m.csatPorPersona.map((entry, i) => (
                  <Cell key={i} fill={entry.csat >= 4 ? '#10b981' : entry.csat >= 3 ? '#f59e0b' : '#ef4444'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="ge-chart-card">
        <div className="ge-chart-head">
          <span className="ge-chart-titulo">⚖️ Carga de trabajo por persona</span>
          <span className="ge-chart-sub">Casos del periodo · cerrados · abiertos · críticos</span>
        </div>
        {m.cargaPersona.length === 0 ? (
          <p className="ge-empty-text">Sin casos asignados en el periodo.</p>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={m.cargaPersona} margin={{ top: 16, right: 16, bottom: 60, left: 0 }}>
              <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                stroke="var(--text-muted)"
                fontSize={10}
                interval={0}
                angle={-30}
                textAnchor="end"
                height={70}
              />
              <YAxis stroke="var(--text-muted)" fontSize={11} allowDecimals={false} />
              <Tooltip content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload;
                return (
                  <div className="ge-tt">
                    <div className="ge-tt-label">{p.nombre} <span className="ge-tt-rol">{p.rol === 'sup' ? 'Supervisor' : 'Maestro'}</span></div>
                    {payload.map((e, i) => (
                      <div key={i} className="ge-tt-row">
                        <span className="ge-tt-dot" style={{ background: e.color }} />
                        <span className="ge-tt-name">{e.name}:</span>
                        <span className="ge-tt-val">{e.value}</span>
                      </div>
                    ))}
                  </div>
                );
              }} />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
              <Bar dataKey="cerrados" name="Cerrados" stackId="c" fill="#10b981" maxBarSize={36} />
              <Bar dataKey="abiertos" name="Abiertos" stackId="c" fill="#FF6428" maxBarSize={36} />
              <Bar dataKey="criticos" name="Críticos" stackId="c" fill="#ef4444" maxBarSize={36} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
      </div>

      {/* ── Tabla de supervisores ── */}
      <div className="ge-tabla-card">
        <div className="ge-tabla-head">
          <span className="ge-tabla-titulo">🧑‍💼 Supervisores</span>
          <span className="ge-tabla-sub">{m.supervisores.length} con casos cerrados</span>
        </div>
        {m.supervisores.length === 0 ? (
          <p className="ge-empty-text">Sin supervisores con cierres en el periodo.</p>
        ) : (
          <div className="ge-tabla-wrap">
            <table className="ge-tabla">
              <thead>
                <tr>
                  <th>Supervisor</th>
                  <th className="ge-num">Cerrados</th>
                  <th className="ge-num">SLA <InfoTip text={INFO.sla} align="right" /></th>
                  <th className="ge-num">Tiempo prom.</th>
                  <th className="ge-num">CSAT <InfoTip text={INFO.csat} align="right" /></th>
                  <th className="ge-num">Eval. interna <InfoTip text={INFO.evalSup} align="right" /></th>
                </tr>
              </thead>
              <tbody>
                {m.supervisores.map(s => (
                  <tr key={s.nombre}>
                    <td>
                      <div className="ge-persona">
                        <div className="ge-persona-avatar">{iniciales(s.nombre)}</div>
                        <span className="ge-persona-nombre">{s.nombre}</span>
                      </div>
                    </td>
                    <td className="ge-num"><span className="ge-num-strong">{s.cerrados}</span></td>
                    <td className="ge-num"><Chip value={s.slaPct} suffix="%" /></td>
                    <td className="ge-num">{s.tiempoProm != null ? `${s.tiempoProm.toFixed(1)} d` : '—'}</td>
                    <td className="ge-num"><Estrellas valor={s.csat} /></td>
                    <td className="ge-num"><Estrellas valor={s.evalProm} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Tabla de maestros ── */}
      <div className="ge-tabla-card">
        <div className="ge-tabla-head">
          <span className="ge-tabla-titulo">👷 Maestros</span>
          <span className="ge-tabla-sub">{m.maestros.length} con OTs cerradas</span>
        </div>
        {m.maestros.length === 0 ? (
          <p className="ge-empty-text">Sin maestros con cierres en el periodo.</p>
        ) : (
          <div className="ge-tabla-wrap">
            <table className="ge-tabla">
              <thead>
                <tr>
                  <th>Maestro</th>
                  <th>Especialidad</th>
                  <th className="ge-num">Cerradas</th>
                  <th className="ge-num">QC OK <InfoTip text={INFO.qc} align="right" /></th>
                  <th className="ge-num">Tiempo prom.</th>
                  <th className="ge-num">CSAT <InfoTip text={INFO.csat} align="right" /></th>
                  <th className="ge-num">Eval. supervisor <InfoTip text={INFO.evalMae} align="right" /></th>
                </tr>
              </thead>
              <tbody>
                {m.maestros.map(mae => (
                  <tr key={mae.id}>
                    <td>
                      <div className="ge-persona">
                        <div className="ge-persona-avatar">{iniciales(mae.nombre)}</div>
                        <span className="ge-persona-nombre">{mae.nombre}</span>
                      </div>
                    </td>
                    <td className="ge-esp">{mae.especialidad}</td>
                    <td className="ge-num"><span className="ge-num-strong">{mae.cerrados}</span></td>
                    <td className="ge-num"><Chip value={mae.qcOkPct} suffix="%" /></td>
                    <td className="ge-num">{mae.tiempoProm != null ? `${mae.tiempoProm.toFixed(1)} d` : '—'}</td>
                    <td className="ge-num"><Estrellas valor={mae.csat} /></td>
                    <td className="ge-num"><Estrellas valor={mae.evalProm} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
