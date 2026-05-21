// src/components/superadmin/SuperadminMetricas.jsx
//
// Dashboard del negocio Vera.ia para los dueños (Sprint C2).
// KPIs estratégicos: MRR, costo IA, margen, distribución de cuentas.
//
// Lee:
//  - inmobiliarias (plan + estado_cuenta + fecha_inicio + activo)
//  - planes_consumo (precio_usd_mensual)
//  - consumo_tokens (costo_usd + created_at + inmobiliaria_id + endpoint)
//  - casos_postventa (estado por inmobiliaria — vía vivienda)
//
// El "churn" hoy no se puede calcular — requeriría un log histórico de
// cambios de estado_cuenta que no existe. Se muestra como pendiente
// con plan claro.

import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, Legend, CartesianGrid,
} from 'recharts';
import InfoTip from '../shared/InfoTip';
import './SuperadminMetricas.css';

const COLOR_PRIMARY   = '#FF6428';
const COLOR_SECONDARY = '#6366F1';
const PIE_COLORS      = ['#FF6428', '#6366F1', '#10B981', '#F59E0B', '#EC4899'];

function fmtUSD(n) {
  return '$ ' + Math.round(Number(n) || 0).toLocaleString('en-US') + ' USD';
}
function fmtPct(n) {
  return (Number(n) * 100).toFixed(1) + '%';
}
function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
function monthLabel(d) {
  return d.toLocaleDateString('es-CL', { month: 'short', year: '2-digit' });
}

export default function SuperadminMetricas() {
  const [inmobiliarias, setInm]    = useState([]);
  const [planes,        setPlanes] = useState([]);
  const [tokens,        setTokens] = useState([]);
  const [casos,         setCasos]  = useState([]);
  const [ejecutivos,    setEj]     = useState([]);
  const [logCambios,    setLogCambios] = useState([]); // inmobiliarias_log para churn real
  const [loading,       setLoading] = useState(true);
  const [error,         setError]   = useState(null);

  useEffect(() => {
    (async () => {
      setLoading(true); setError(null);
      try {
        const seisMeses = new Date();
        seisMeses.setMonth(seisMeses.getMonth() - 5);
        seisMeses.setDate(1); seisMeses.setHours(0,0,0,0);

        const [inmRes, plnRes, tknRes, casRes, ejRes, logRes] = await Promise.all([
          supabase.from('inmobiliarias')
            .select('id, nombre_empresa, plan, plan_id, estado_cuenta, activo, fecha_inicio, created_at'),
          supabase.from('planes_consumo')
            .select('id, nombre, precio_usd_mensual, max_proyectos, max_unidades, activo'),
          supabase.from('consumo_tokens')
            .select('inmobiliaria_id, endpoint, costo_usd, input_tokens, output_tokens, created_at')
            .gte('created_at', seisMeses.toISOString()),
          supabase.from('casos_postventa')
            .select('id, estado, vivienda:viviendas(inmobiliaria_id)'),
          supabase.from('ejecutivos')
            .select('id, inmobiliaria_id, rol, activo'),
          supabase.from('inmobiliarias_log')
            .select('inmobiliaria_id, evento, valor_anterior, valor_nuevo, created_at')
            .eq('evento', 'estado_cuenta')
            .gte('created_at', seisMeses.toISOString()),
        ]);
        if (inmRes.error) throw inmRes.error;
        if (plnRes.error) throw plnRes.error;
        if (tknRes.error) throw tknRes.error;
        if (casRes.error) throw casRes.error;
        if (ejRes.error)  throw ejRes.error;
        // logRes puede fallar si la tabla aún no existe en algún ambiente; no fatal.
        setInm(inmRes.data || []);
        setPlanes(plnRes.data || []);
        setTokens(tknRes.data || []);
        setCasos(casRes.data || []);
        setEj(ejRes.data || []);
        setLogCambios(logRes.error ? [] : (logRes.data || []));
      } catch (e) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // ── KPIs derivados ──────────────────────────────────────────────────
  const kpis = useMemo(() => {
    const activas   = inmobiliarias.filter(i => i.estado_cuenta === 'Activa').length;
    const trial     = inmobiliarias.filter(i => i.estado_cuenta === 'Trial').length;
    const total     = inmobiliarias.length;
    const inactivas = total - activas - trial;

    const planById   = new Map(planes.map(p => [p.id, p]));
    const planByName = new Map(planes.map(p => [p.nombre, p]));
    const precioInm = (inm) => {
      const p = planById.get(inm.plan_id) || planByName.get(inm.plan);
      return Number(p?.precio_usd_mensual || 0);
    };

    const mrr = inmobiliarias
      .filter(i => i.estado_cuenta === 'Activa')
      .reduce((acc, i) => acc + precioInm(i), 0);
    const arr = mrr * 12;

    const inicioMes = startOfMonth(new Date());
    const tokensMes = tokens.filter(t => new Date(t.created_at) >= inicioMes);
    const costoIaMes = tokensMes.reduce((acc, t) => acc + Number(t.costo_usd || 0), 0);

    const margenMes = mrr - costoIaMes;
    const margenPct = mrr > 0 ? margenMes / mrr : 0;

    // Churn mensual real: % de cuentas que pasaron de Activa → no-Activa
    // (Pausada / Cancelada) en los últimos 30 días sobre las activas a inicio del periodo.
    const hace30 = new Date(); hace30.setDate(hace30.getDate() - 30);
    const cancelaciones = logCambios.filter(l =>
      l.valor_anterior === 'Activa'
      && l.valor_nuevo !== 'Activa'
      && new Date(l.created_at) >= hace30
    );
    // Aproximación: activas hoy + las que cancelaron en el periodo = base.
    const baseActivasInicio = activas + cancelaciones.length;
    const churnPct = baseActivasInicio > 0 ? cancelaciones.length / baseActivasInicio : null;

    return { activas, trial, inactivas, total, mrr, arr, costoIaMes, margenMes, margenPct, precioInm,
             churnPct, churnCount: cancelaciones.length, churnHasData: logCambios.length > 0 };
  }, [inmobiliarias, planes, tokens, logCambios]);

  // ── Tendencia 6 meses: MRR y costo IA por mes ───────────────────────
  const tendencia = useMemo(() => {
    const meses = [];
    const hoy = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
      meses.push({ start: d, label: monthLabel(d) });
    }
    return meses.map(({ start, label }) => {
      const fin = new Date(start.getFullYear(), start.getMonth() + 1, 1);
      const costo = tokens
        .filter(t => {
          const ts = new Date(t.created_at);
          return ts >= start && ts < fin;
        })
        .reduce((acc, t) => acc + Number(t.costo_usd || 0), 0);
      // MRR del mes: cuentas activas creadas a más tardar al fin del mes.
      const mrrMes = inmobiliarias
        .filter(i => i.estado_cuenta === 'Activa' && new Date(i.created_at) <= fin)
        .reduce((acc, i) => acc + kpis.precioInm(i), 0);
      return { mes: label, MRR: Math.round(mrrMes), 'Costo IA': Math.round(costo * 100) / 100 };
    });
  }, [tokens, inmobiliarias, kpis]);

  // ── Distribución por plan (donut) ───────────────────────────────────
  const porPlan = useMemo(() => {
    const map = new Map();
    inmobiliarias.forEach(i => {
      const k = i.plan || 'Sin plan';
      map.set(k, (map.get(k) || 0) + 1);
    });
    return [...map.entries()].map(([name, value]) => ({ name, value }));
  }, [inmobiliarias]);

  // ── Costo IA por inmobiliaria mes actual (top 5) ────────────────────
  const costoPorInm = useMemo(() => {
    const inicioMes = startOfMonth(new Date());
    const tokensMes = tokens.filter(t => new Date(t.created_at) >= inicioMes);
    const map = new Map();
    tokensMes.forEach(t => {
      map.set(t.inmobiliaria_id, (map.get(t.inmobiliaria_id) || 0) + Number(t.costo_usd || 0));
    });
    const inmById = new Map(inmobiliarias.map(i => [i.id, i]));
    return [...map.entries()]
      .map(([id, val]) => ({
        nombre: inmById.get(id)?.nombre_empresa || '(desconocida)',
        costo:  Math.round(val * 100) / 100,
      }))
      .sort((a, b) => b.costo - a.costo)
      .slice(0, 5);
  }, [tokens, inmobiliarias]);

  // ── Tabla por inmobiliaria ──────────────────────────────────────────
  const filas = useMemo(() => {
    const inicioMes = startOfMonth(new Date());
    const tokensMes = tokens.filter(t => new Date(t.created_at) >= inicioMes);
    const costoMap = new Map();
    tokensMes.forEach(t => {
      costoMap.set(t.inmobiliaria_id, (costoMap.get(t.inmobiliaria_id) || 0) + Number(t.costo_usd || 0));
    });
    const casosByInm = new Map();
    casos.forEach(c => {
      const inmId = c.vivienda?.inmobiliaria_id;
      if (!inmId) return;
      const isAbierto = c.estado !== 'Cerrada' && c.estado !== 'Resuelta';
      if (!isAbierto) return;
      casosByInm.set(inmId, (casosByInm.get(inmId) || 0) + 1);
    });
    const ejByInm = new Map();
    ejecutivos.filter(e => e.activo).forEach(e => {
      ejByInm.set(e.inmobiliaria_id, (ejByInm.get(e.inmobiliaria_id) || 0) + 1);
    });

    return inmobiliarias.map(i => {
      const precio = kpis.precioInm(i);
      const cobrable = i.estado_cuenta === 'Activa';
      const ingreso = cobrable ? precio : 0;
      const costo   = costoMap.get(i.id) || 0;
      const margen  = ingreso - costo;
      return {
        id: i.id,
        nombre: i.nombre_empresa,
        plan:   i.plan || '—',
        estado: i.estado_cuenta,
        precio: cobrable ? precio : 0,
        costoIa: Math.round(costo * 100) / 100,
        margen: Math.round(margen * 100) / 100,
        casosAbiertos: casosByInm.get(i.id) || 0,
        ejecutivos:    ejByInm.get(i.id) || 0,
      };
    }).sort((a, b) => b.precio - a.precio);
  }, [inmobiliarias, tokens, casos, ejecutivos, kpis]);

  if (loading) return <div className="sm-loading">Cargando métricas…</div>;
  if (error)   return <div className="sm-error">⚠ {error}</div>;

  return (
    <div className="sm-root">
      {/* ── Cards superior ── */}
      <div className="sm-cards">
        <Card label="Cuentas" value={kpis.total} sub={`${kpis.activas} activas · ${kpis.trial} trial`} />
        <Card label="MRR" term="mrr" value={fmtUSD(kpis.mrr)} sub={`ARR: ${fmtUSD(kpis.arr)}`} accent />
        <Card label="Costo IA · mes" value={fmtUSD(kpis.costoIaMes)} sub="Tokens consumidos" />
        <Card
          label="Margen · mes"
          value={fmtUSD(kpis.margenMes)}
          sub={kpis.mrr > 0 ? `${fmtPct(kpis.margenPct)} sobre MRR` : 'Sin MRR'}
          accent={kpis.margenMes > 0}
          warn={kpis.margenMes < 0}
        />
      </div>

      <div className="sm-cards">
        <Card
          label="Churn · 30 días"
          term="churn"
          value={kpis.churnPct === null ? '—' : fmtPct(kpis.churnPct)}
          sub={kpis.churnHasData
            ? `${kpis.churnCount} cancelación${kpis.churnCount === 1 ? '' : 'es'} en los últimos 30 días`
            : 'Sin movimientos registrados todavía'}
          warn={kpis.churnPct !== null && kpis.churnPct > 0.05}
        />
        <Card
          label="Cuentas inactivas"
          value={kpis.inactivas}
          sub={kpis.inactivas === 0 ? 'Ninguna pausada/cancelada' : 'Pausadas o canceladas'}
        />
        <Card
          label="Tasa de conversión Trial→Activa"
          term="trial"
          value={kpis.activas + kpis.trial > 0 ? fmtPct(kpis.activas / (kpis.activas + kpis.trial)) : '—'}
          sub="Activas sobre el total de cuentas captadas"
        />
        <Card
          label="ARPU"
          term="arpu"
          value={kpis.activas > 0 ? fmtUSD(kpis.mrr / kpis.activas) : '—'}
          sub="Revenue promedio por cuenta activa"
        />
      </div>

      {/* ── Tendencia 6 meses ── */}
      <div className="sm-card sm-card--full">
        <div className="sm-card-titulo">
          MRR y costo IA · últimos 6 meses
          <span className="sm-card-sub">Snapshot mensual; el MRR del mes actual incluye solo cuentas activas a hoy.</span>
        </div>
        <div style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer>
            <LineChart data={tendencia} margin={{ top: 10, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
              <XAxis dataKey="mes" stroke="var(--text-muted)" fontSize={11} />
              <YAxis stroke="var(--text-muted)" fontSize={11} tickFormatter={v => '$' + v} />
              <Tooltip formatter={(v, n) => [fmtUSD(v), n]} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="MRR" stroke={COLOR_PRIMARY} strokeWidth={2} dot={{ r: 4 }} />
              <Line type="monotone" dataKey="Costo IA" stroke={COLOR_SECONDARY} strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* ── Distribución por plan + Top costo IA ── */}
      <div className="sm-grid-2">
        <div className="sm-card">
          <div className="sm-card-titulo">Distribución de cuentas por plan</div>
          {porPlan.length === 0 ? (
            <div className="sm-empty">Sin datos</div>
          ) : (
            <div className="sm-donut-wrap">
              <div style={{ width: '60%', height: 220 }}>
                <ResponsiveContainer>
                  <PieChart>
                    <Pie
                      data={porPlan}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius="55%"
                      outerRadius="85%"
                      paddingAngle={2}
                      stroke="var(--bg-card)"
                      strokeWidth={2}
                    >
                      {porPlan.map((_, i) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="sm-donut-legend">
                {porPlan.map((d, i) => {
                  const totalVal = porPlan.reduce((acc, p) => acc + p.value, 0);
                  const pct = totalVal ? Math.round((d.value / totalVal) * 100) : 0;
                  return (
                    <li key={d.name}>
                      <span className="sm-donut-dot" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                      <span className="sm-donut-name">{d.name}</span>
                      <span className="sm-donut-val">{d.value} <span className="sm-donut-pct">· {pct}%</span></span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        <div className="sm-card">
          <div className="sm-card-titulo">
            Top costo IA · mes actual
            <span className="sm-card-sub">Top 5 inmobiliarias por gasto en tokens este mes.</span>
          </div>
          {costoPorInm.length === 0 ? (
            <div className="sm-empty">Sin consumo este mes</div>
          ) : (
            <div style={{ width: '100%', height: 220 }}>
              <ResponsiveContainer>
                <BarChart data={costoPorInm} layout="vertical" margin={{ top: 6, right: 16, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} horizontal={false} />
                  <XAxis type="number" stroke="var(--text-muted)" fontSize={10} tickFormatter={v => '$' + v} />
                  <YAxis dataKey="nombre" type="category" stroke="var(--text-muted)" fontSize={11} width={110} />
                  <Tooltip formatter={v => fmtUSD(v)} />
                  <Bar dataKey="costo" fill={COLOR_SECONDARY} radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* ── Tabla detallada ── */}
      <div className="sm-card sm-card--full">
        <div className="sm-card-titulo">Detalle por inmobiliaria</div>
        <div className="sm-table-wrap">
          <table className="sm-table">
            <thead>
              <tr>
                <th>Inmobiliaria</th>
                <th>Plan</th>
                <th>Estado</th>
                <th style={{textAlign:'right'}}>Ingreso</th>
                <th style={{textAlign:'right'}}>Costo IA mes</th>
                <th style={{textAlign:'right'}}>Margen</th>
                <th style={{textAlign:'right'}}>Casos abiertos</th>
                <th style={{textAlign:'right'}}>Ejecutivos</th>
              </tr>
            </thead>
            <tbody>
              {filas.map(f => (
                <tr key={f.id}>
                  <td><strong>{f.nombre}</strong></td>
                  <td>{f.plan}</td>
                  <td>
                    <span className={`sm-pill sm-pill--${f.estado === 'Activa' ? 'ok' : f.estado === 'Trial' ? 'trial' : 'mut'}`}>
                      {f.estado || '—'}
                    </span>
                  </td>
                  <td style={{textAlign:'right'}}>{f.precio > 0 ? fmtUSD(f.precio) : '—'}</td>
                  <td style={{textAlign:'right'}}>{f.costoIa > 0 ? fmtUSD(f.costoIa) : '—'}</td>
                  <td style={{textAlign:'right', color: f.margen < 0 ? 'var(--sev-critico, #dc2626)' : 'var(--text-strong)'}}>
                    {f.precio > 0 ? fmtUSD(f.margen) : '—'}
                  </td>
                  <td style={{textAlign:'right'}}>{f.casosAbiertos}</td>
                  <td style={{textAlign:'right'}}>{f.ejecutivos}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Pendientes ── */}
      <div className="sm-card sm-card--note">
        <div className="sm-card-titulo">Pendiente — métricas que requieren instrumentación adicional</div>
        <ul className="sm-pendientes">
          <li>
            <strong>Motivo del churn:</strong> el log <code>inmobiliarias_log</code> ya está
            instrumentado (trigger automático sobre <code>inmobiliarias</code>) y el churn de los
            últimos 30 días aparece en las cards de arriba. Falta una columna <code>motivo</code>
            obligatoria al cancelar una cuenta y un breakdown del churn por causa
            (precio / mala atención / cierre del negocio / otro).
          </li>
          <li>
            <strong>Adopción por rol (% usuarios activos):</strong> los logs de <code>consumo_tokens</code>
            ya separan por <code>endpoint</code> (vera-reply / vera-staff:supervisor / etc.), pero falta
            cruzar con <code>auth.users.last_sign_in_at</code> para distinguir "registrado" de "activo".
          </li>
          <li>
            <strong>Predicción de uso vs. límite del plan:</strong> el plan tiene
            <code>max_proyectos</code> y <code>max_unidades</code>. Falta UI que avise cuando una
            inmobiliaria está al 80% de su tope (oportunidad de upsell).
          </li>
        </ul>
      </div>
    </div>
  );
}

function Card({ label, value, sub, accent, warn, info, term }) {
  return (
    <div className={`sm-kpi${accent ? ' sm-kpi--accent' : ''}${warn ? ' sm-kpi--warn' : ''}`}>
      <div className="sm-kpi-label">
        {label}
        {(info || term) && <InfoTip text={info} term={term} />}
      </div>
      <div className="sm-kpi-value">{value}</div>
      {sub && <div className="sm-kpi-sub">{sub}</div>}
    </div>
  );
}
