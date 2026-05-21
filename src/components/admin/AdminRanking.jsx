import React, { useState, useEffect, useMemo } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, Cell,
} from 'recharts';
import { supabase } from '../../lib/supabase';
import './AdminRanking.css';

function colorPorCsat(csat) {
  if (csat == null) return '#94A3B8';
  if (csat >= 4.5) return '#22C55E';
  if (csat >= 3.5) return '#84CC16';
  if (csat >= 2.5) return '#F59E0B';
  return '#EF4444';
}

const ESTADOS_CERRADOS = ['Resuelta', 'Cerrada', 'Rechazada'];

function avg(arr) {
  if (!arr.length) return null;
  return Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 10) / 10;
}

function dias(a, b) {
  if (!a || !b) return null;
  return Math.round((new Date(b) - new Date(a)) / 86400000);
}

function Estrellas({ nota }) {
  if (nota == null) return <span className="ar-sin-eval">—</span>;
  const entero = Math.round(nota);
  return (
    <span className="ar-estrellas">
      {[1,2,3,4,5].map(n => (
        <span key={n} style={{ color: n <= entero ? '#f59e0b' : 'var(--border-200)', fontSize: 13 }}>★</span>
      ))}
      <span className="ar-nota-val">{nota}</span>
    </span>
  );
}

function MedalIcon({ pos }) {
  if (pos === 1) return <span className="ar-medal ar-medal--1">🥇</span>;
  if (pos === 2) return <span className="ar-medal ar-medal--2">🥈</span>;
  if (pos === 3) return <span className="ar-medal ar-medal--3">🥉</span>;
  return <span className="ar-medal ar-medal--n">{pos}</span>;
}

export default function AdminRanking() {
  const [data,     setData]     = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error,    setError]    = useState(null);
  const [tab,      setTab]      = useState('supervisores'); // supervisores | maestros

  useEffect(() => {
    async function cargar() {
      setCargando(true);
      setError(null);
      try {
        // Cargar en paralelo: casos cerrados + todos los trabajadores activos
        const [{ data: casos, error: eCasos }, { data: trabsList, error: eTrabs }] = await Promise.all([
          supabase
            .from('casos_postventa')
            .select(`
              id, estado, fecha_ingreso, fecha_cierre,
              especialista_asignado, trabajador_id,
              eval_supervisor_nota, eval_maestro_nota,
              ot_fecha, procedimiento_plazo_dias,
              trabajador:trabajadores(id, nombre, especialidad)
            `)
            .in('estado', ESTADOS_CERRADOS)
            .order('fecha_cierre', { ascending: false }),
          supabase
            .from('trabajadores')
            .select('id, nombre, especialidad, activo')
            .eq('activo', true)
            .order('nombre'),
        ]);

        if (eCasos) throw eCasos;

        const cerrados = (casos ?? []).filter(c => c.estado !== 'Rechazada');

        // ── Ranking supervisores ──────────────────────────────────────
        const svMap = {};
        cerrados.forEach(c => {
          const sv = c.especialista_asignado ?? 'Sin asignar';
          if (!svMap[sv]) svMap[sv] = { nombre: sv, notas: [], tiempos: [], plazoOk: 0, plazoCnt: 0, total: 0 };
          const entry = svMap[sv];
          entry.total++;
          if (c.eval_supervisor_nota) entry.notas.push(c.eval_supervisor_nota);
          const t = dias(c.fecha_ingreso, c.fecha_cierre);
          if (t != null) entry.tiempos.push(t);
          if (c.ot_fecha && c.procedimiento_plazo_dias && c.fecha_cierre) {
            const limite = new Date(c.ot_fecha).getTime() + c.procedimiento_plazo_dias * 86400000;
            entry.plazoCnt++;
            if (new Date(c.fecha_cierre).getTime() <= limite) entry.plazoOk++;
          }
        });
        const supervisores = Object.values(svMap)
          .map(sv => ({
            ...sv,
            csat:       avg(sv.notas),
            tiempoMed:  avg(sv.tiempos),
            plazoPct:   sv.plazoCnt ? Math.round(sv.plazoOk / sv.plazoCnt * 100) : null,
          }))
          .sort((a, b) => (b.csat ?? 0) - (a.csat ?? 0) || b.total - a.total);

        // ── Ranking maestros ─────────────────────────────────────────
        // Inicializar con TODOS los trabajadores activos (aunque no tengan casos aún)
        const maMap = {};
        (trabsList ?? []).forEach(t => {
          maMap[t.id] = { nombre: t.nombre, especialidad: t.especialidad ?? '', notas: [], tiempos: [], plazoOk: 0, plazoCnt: 0, total: 0 };
        });
        // Acumular datos desde los casos cerrados
        cerrados.forEach(c => {
          if (!c.trabajador_id) return;
          const key = c.trabajador_id;
          // Si el trabajador no está en la tabla activa, agregarlo igual
          if (!maMap[key]) {
            const nombre = c.trabajador?.nombre ?? `ID ${key.slice(0,6)}`;
            const esp    = c.trabajador?.especialidad ?? '';
            maMap[key] = { nombre, especialidad: esp, notas: [], tiempos: [], plazoOk: 0, plazoCnt: 0, total: 0 };
          }
          const entry = maMap[key];
          entry.total++;
          if (c.eval_maestro_nota) entry.notas.push(c.eval_maestro_nota);
          const t = dias(c.fecha_ingreso, c.fecha_cierre);
          if (t != null) entry.tiempos.push(t);
          if (c.ot_fecha && c.procedimiento_plazo_dias && c.fecha_cierre) {
            const limite = new Date(c.ot_fecha).getTime() + c.procedimiento_plazo_dias * 86400000;
            entry.plazoCnt++;
            if (new Date(c.fecha_cierre).getTime() <= limite) entry.plazoOk++;
          }
        });
        const maestros = Object.values(maMap)
          .map(ma => ({
            ...ma,
            csat:      avg(ma.notas),
            tiempoMed: avg(ma.tiempos),
            plazoPct:  ma.plazoCnt ? Math.round(ma.plazoOk / ma.plazoCnt * 100) : null,
          }))
          .sort((a, b) => (b.csat ?? 0) - (a.csat ?? 0) || b.total - a.total);

        // ── KPIs globales ─────────────────────────────────────────────
        const todasNotas  = cerrados.flatMap(c => [c.eval_supervisor_nota, c.eval_maestro_nota].filter(Boolean));
        const todosTiempos = cerrados.map(c => dias(c.fecha_ingreso, c.fecha_cierre)).filter(v => v != null);
        let plazoOkTotal = 0, plazoCntTotal = 0;
        cerrados.forEach(c => {
          if (c.ot_fecha && c.procedimiento_plazo_dias && c.fecha_cierre) {
            plazoCntTotal++;
            const limite = new Date(c.ot_fecha).getTime() + c.procedimiento_plazo_dias * 86400000;
            if (new Date(c.fecha_cierre).getTime() <= limite) plazoOkTotal++;
          }
        });

        setData({
          supervisores,
          maestros,
          kpis: {
            totalCerrados:  cerrados.length,
            csatGlobal:     avg(todasNotas),
            tiempoMedGlobal: avg(todosTiempos),
            plazoPctGlobal: plazoCntTotal ? Math.round(plazoOkTotal / plazoCntTotal * 100) : null,
          },
        });
      } catch (err) {
        setError(err.message ?? 'Error al cargar ranking');
      } finally {
        setCargando(false);
      }
    }
    cargar();
  }, []);

  if (cargando) return <div className="ar-loading">Calculando KPIs…</div>;
  if (error)   return <div className="ar-error">⚠ {error}</div>;

  const { kpis, supervisores, maestros } = data;
  const lista = tab === 'supervisores' ? supervisores : maestros;

  return (
    <div className="ar-wrap">

      {/* ── KPIs globales ── */}
      <div className="ar-kpis">
        <div className="ar-kpi">
          <span className="ar-kpi-val">{kpis.totalCerrados}</span>
          <span className="ar-kpi-lbl">Casos cerrados</span>
        </div>
        <div className="ar-kpi">
          <span className="ar-kpi-val">
            {kpis.csatGlobal != null
              ? <>{kpis.csatGlobal} <span style={{ color: '#f59e0b', fontSize: 16 }}>★</span></>
              : '—'}
          </span>
          <span className="ar-kpi-lbl">CSAT promedio</span>
        </div>
        <div className="ar-kpi">
          <span className="ar-kpi-val">
            {kpis.tiempoMedGlobal != null ? `${kpis.tiempoMedGlobal}d` : '—'}
          </span>
          <span className="ar-kpi-lbl">Tiempo medio cierre</span>
        </div>
        <div className="ar-kpi">
          <span className={`ar-kpi-val${kpis.plazoPctGlobal != null && kpis.plazoPctGlobal >= 80 ? ' ar-kpi-val--ok' : kpis.plazoPctGlobal != null ? ' ar-kpi-val--warn' : ''}`}>
            {kpis.plazoPctGlobal != null ? `${kpis.plazoPctGlobal}%` : '—'}
          </span>
          <span className="ar-kpi-lbl">Cumpl. plazo OT</span>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div className="ar-tabs">
        <button type="button" className={`ar-tab${tab === 'supervisores' ? ' active' : ''}`} onClick={() => setTab('supervisores')}>
          👤 Supervisores ({supervisores.length})
        </button>
        <button type="button" className={`ar-tab${tab === 'maestros' ? ' active' : ''}`} onClick={() => setTab('maestros')}>
          👷 Maestros ({maestros.length})
        </button>
      </div>

      {/* ── Gráfico CSAT ── */}
      {lista.filter(i => i.csat != null).length > 0 && (
        <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 8, padding: 16, marginBottom: 16 }}>
          <h3 style={{ marginTop: 0, marginBottom: 4, fontSize: 14, color: 'var(--text-strong)' }}>
            ⭐ CSAT por {tab === 'maestros' ? 'maestro' : 'supervisor'}
          </h3>
          <p style={{ margin: '0 0 10px 0', fontSize: 11, color: 'var(--ink-400)' }}>
            Comparación visual · color según rango (≥4.5 verde · ≥3.5 lima · ≥2.5 ámbar · &lt;2.5 rojo)
          </p>
          <ResponsiveContainer width="100%" height={Math.max(180, lista.filter(i => i.csat != null).length * 32)}>
            <BarChart
              data={lista.filter(i => i.csat != null).slice(0, 15).map(i => ({
                nombre: i.nombre.length > 22 ? i.nombre.slice(0, 20) + '…' : i.nombre,
                csat: i.csat,
                casos: i.total,
              }))}
              layout="vertical"
              margin={{ top: 5, right: 30, left: 110, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-200)" />
              <XAxis type="number" domain={[0, 5]} ticks={[0,1,2,3,4,5]} tick={{ fontSize: 11, fill: 'var(--ink-400)' }} />
              <YAxis dataKey="nombre" type="category" tick={{ fontSize: 11, fill: 'var(--text-strong)' }} width={100} />
              <Tooltip
                contentStyle={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 6, fontSize: 12 }}
                formatter={(v, n) => n === 'csat' ? [`${v} ⭐`, 'CSAT'] : [v, 'Casos']}
              />
              <Bar dataKey="csat">
                {lista.filter(i => i.csat != null).slice(0, 15).map((i, idx) => (
                  <Cell key={idx} fill={colorPorCsat(i.csat)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* ── Tabla ranking ── */}
      {lista.length === 0 ? (
        <div className="ar-empty">
          <div className="ar-empty-icon">📊</div>
          <p className="ar-empty-txt">
            {tab === 'maestros'
              ? 'No hay trabajadores activos registrados. Agrega maestros desde Mi Equipo.'
              : 'Sin supervisores con casos cerrados aún.'}
          </p>
        </div>
      ) : (
        <div className="ar-tabla">
          <div className="ar-tabla-head">
            <span className="ar-col ar-col--pos">#</span>
            <span className="ar-col ar-col--nombre">Nombre</span>
            {tab === 'maestros' && <span className="ar-col ar-col--esp">Especialidad</span>}
            <span className="ar-col ar-col--csat">CSAT</span>
            <span className="ar-col ar-col--casos">Casos</span>
            <span className="ar-col ar-col--tiempo">Tiempo med.</span>
            <span className="ar-col ar-col--plazo">Plazo OT</span>
          </div>
          {lista.map((item, i) => (
            <div key={item.nombre} className={`ar-fila${i < 3 ? ' ar-fila--top' : ''}`}>
              <span className="ar-col ar-col--pos"><MedalIcon pos={i + 1} /></span>
              <span className="ar-col ar-col--nombre ar-nombre">{item.nombre}</span>
              {tab === 'maestros' && (
                <span className="ar-col ar-col--esp ar-esp">{item.especialidad || '—'}</span>
              )}
              <span className="ar-col ar-col--csat"><Estrellas nota={item.csat} /></span>
              <span className="ar-col ar-col--casos ar-num">{item.total}</span>
              <span className="ar-col ar-col--tiempo ar-num">
                {item.tiempoMed != null ? `${item.tiempoMed}d` : '—'}
              </span>
              <span className="ar-col ar-col--plazo">
                {item.plazoPct != null ? (
                  <span className={`ar-plazo-badge${item.plazoPct >= 80 ? ' ar-plazo--ok' : item.plazoPct >= 50 ? ' ar-plazo--med' : ' ar-plazo--low'}`}>
                    {item.plazoPct}%
                  </span>
                ) : '—'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
