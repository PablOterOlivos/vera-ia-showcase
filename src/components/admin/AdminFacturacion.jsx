import React, { useEffect, useState, useMemo } from 'react';
import {
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, Legend, CartesianGrid, ResponsiveContainer,
} from 'recharts';
import { supabase } from '../../lib/supabase';
import './admin.css';

const ENDPOINT_COLOR = {
  'vera-reply':           '#FF6428',  // naranja Vera
  'clasificar':           '#3B82F6',  // azul
  'premium-sugerencias':  '#A855F7',  // violeta
  'otros':                '#94A3B8',  // gris
};

const ENDPOINT_LABEL = {
  'vera-reply':           'Chat Vera',
  'clasificar':           'Clasificación',
  'premium-sugerencias':  'Sugerencias premium',
};

const HOY = new Date();
const MES_ACTUAL = HOY.getMonth() + 1;
const ANIO_ACTUAL = HOY.getFullYear();
const NOMBRE_MES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

function fmtUSD(n) { return `$${(Number(n) || 0).toFixed(2)}`; }
function fmtCLP(n) { return `$${Math.round(Number(n) || 0).toLocaleString('es-CL')}`; }

export default function AdminFacturacion() {
  const [planes, setPlanes]                 = useState([]);
  const [inmobiliarias, setInmobiliarias]   = useState([]);
  const [tipoCambio, setTipoCambio]         = useState(null);
  const [consumo, setConsumo]               = useState([]);
  const [proyectos, setProyectos]           = useState([]);
  const [casoProyectoMap, setCasoProyectoMap] = useState(new Map());
  const [loading, setLoading]               = useState(true);
  const [error, setError]                   = useState(null);
  const [mes, setMes]                       = useState(MES_ACTUAL);
  const [anio, setAnio]                     = useState(ANIO_ACTUAL);

  // Edición de tipo de cambio
  const [editTipoCambio, setEditTipoCambio] = useState(false);
  const [nuevoTC, setNuevoTC]               = useState('');

  // Editar plan de inmobiliaria
  const [edicionInm, setEdicionInm]         = useState(null); // {id, plan_id}

  async function cargar() {
    setLoading(true);
    setError(null);
    try {
      const [pln, inm, tc, cons] = await Promise.all([
        supabase.from('planes_consumo').select('*').order('precio_usd_mensual'),
        supabase.from('inmobiliarias').select('id, nombre_empresa, plan_id, plan'),
        supabase.from('tipo_cambio_mensual').select('*').eq('anio', anio).eq('mes', mes).maybeSingle(),
        supabase.from('consumo_tokens').select('inmobiliaria_id, costo_usd, input_tokens, output_tokens, modelo, endpoint, caso_id, created_at')
          .gte('created_at', new Date(anio, mes - 1, 1).toISOString())
          .lt('created_at', new Date(anio, mes, 1).toISOString()),
      ]);
      if (pln.error) throw pln.error;
      setPlanes(pln.data || []);
      setInmobiliarias(inm.data || []);
      setTipoCambio(tc.data);
      setConsumo(cons.data || []);

      // Cargar mapping caso_id → proyecto (para vista por proyecto)
      const casoIds = (cons.data || []).map(c => c.caso_id).filter(Boolean);
      if (casoIds.length) {
        const { data: casos } = await supabase
          .from('casos_postventa')
          .select('id, vivienda:viviendas(proyecto:proyectos(id, nombre))')
          .in('id', casoIds);
        setCasoProyectoMap(new Map((casos || []).map(c => [c.id, c.vivienda?.proyecto || null])));
      } else {
        setCasoProyectoMap(new Map());
      }
      // Cargar todos los proyectos para mostrar también los sin consumo
      const { data: proys } = await supabase.from('proyectos').select('id, nombre, inmobiliaria_id');
      setProyectos(proys || []);
    } catch (e) {
      setError(e.message || 'Error cargando datos');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { cargar(); }, [mes, anio]);

  // Agrupar consumo por inmobiliaria
  const consumoPorInm = useMemo(() => {
    const map = new Map();
    for (const c of consumo) {
      const key = c.inmobiliaria_id || '__null__';
      const acc = map.get(key) || { tokens_in: 0, tokens_out: 0, costo_usd: 0, llamadas: 0 };
      acc.tokens_in  += c.input_tokens  || 0;
      acc.tokens_out += c.output_tokens || 0;
      acc.costo_usd  += Number(c.costo_usd) || 0;
      acc.llamadas   += 1;
      map.set(key, acc);
    }
    return map;
  }, [consumo]);

  // Agrupar consumo por proyecto (vía caso_id → vivienda → proyecto)
  const consumoPorProy = useMemo(() => {
    const map = new Map();
    let sinProyecto = { tokens_in: 0, tokens_out: 0, costo_usd: 0, llamadas: 0 };
    for (const c of consumo) {
      const proy = c.caso_id ? casoProyectoMap.get(c.caso_id) : null;
      if (!proy) {
        sinProyecto.tokens_in  += c.input_tokens  || 0;
        sinProyecto.tokens_out += c.output_tokens || 0;
        sinProyecto.costo_usd  += Number(c.costo_usd) || 0;
        sinProyecto.llamadas   += 1;
        continue;
      }
      const acc = map.get(proy.id) || { proyecto: proy, tokens_in: 0, tokens_out: 0, costo_usd: 0, llamadas: 0 };
      acc.tokens_in  += c.input_tokens  || 0;
      acc.tokens_out += c.output_tokens || 0;
      acc.costo_usd  += Number(c.costo_usd) || 0;
      acc.llamadas   += 1;
      map.set(proy.id, acc);
    }
    return { porProyecto: map, sinProyecto };
  }, [consumo, casoProyectoMap]);

  // Costo IA por día del mes (para gráfico de línea)
  const consumoPorDia = useMemo(() => {
    const diasEnMes = new Date(anio, mes, 0).getDate();
    const arr = Array.from({ length: diasEnMes }, (_, i) => ({
      dia: i + 1, costo_usd: 0, llamadas: 0,
    }));
    for (const c of consumo) {
      const d = new Date(c.created_at).getDate();
      if (arr[d - 1]) {
        arr[d - 1].costo_usd += Number(c.costo_usd) || 0;
        arr[d - 1].llamadas  += 1;
      }
    }
    return arr.map(r => ({ ...r, costo_usd: Number(r.costo_usd.toFixed(4)) }));
  }, [consumo, mes, anio]);

  // Distribución por endpoint (para donut)
  const consumoPorEndpoint = useMemo(() => {
    const map = new Map();
    for (const c of consumo) {
      const key = c.endpoint || 'otros';
      const acc = map.get(key) || { name: ENDPOINT_LABEL[key] || key, value: 0, llamadas: 0, color: ENDPOINT_COLOR[key] || ENDPOINT_COLOR.otros };
      acc.value    += Number(c.costo_usd) || 0;
      acc.llamadas += 1;
      map.set(key, acc);
    }
    return Array.from(map.values()).map(v => ({ ...v, value: Number(v.value.toFixed(4)) }));
  }, [consumo]);

  const totalCostoUSD     = useMemo(() => consumo.reduce((a, c) => a + (Number(c.costo_usd) || 0), 0), [consumo]);
  const totalLlamadas     = consumo.length;
  const totalTokensIn     = useMemo(() => consumo.reduce((a, c) => a + (c.input_tokens || 0), 0), [consumo]);
  const totalTokensOut    = useMemo(() => consumo.reduce((a, c) => a + (c.output_tokens || 0), 0), [consumo]);
  const tcVal             = Number(tipoCambio?.usd_a_clp) || 0;

  // Top inmobiliarias para gráfico de barras: ingreso vs costo
  const consumoBarras = useMemo(() => {
    return inmobiliarias
      .map(inm => {
        const plan = planes.find(p => p.id === inm.plan_id);
        const cons = consumoPorInm.get(inm.id) || { costo_usd: 0 };
        const ingreso = Number(plan?.precio_usd_mensual) || 0;
        const costo   = Number(cons.costo_usd) || 0;
        return {
          nombre: inm.nombre_empresa.length > 18 ? inm.nombre_empresa.slice(0, 16) + '…' : inm.nombre_empresa,
          ingreso: Number(ingreso.toFixed(2)),
          costo:   Number(costo.toFixed(4)),
          margen:  Number((ingreso - costo).toFixed(2)),
        };
      })
      .sort((a, b) => (b.ingreso + b.costo) - (a.ingreso + a.costo))
      .slice(0, 10);
  }, [inmobiliarias, planes, consumoPorInm]);

  const ingresoTotalUSD = useMemo(() => {
    return inmobiliarias.reduce((acc, inm) => {
      const p = planes.find(p => p.id === inm.plan_id);
      return acc + (Number(p?.precio_usd_mensual) || 0);
    }, 0);
  }, [inmobiliarias, planes]);

  const margenUSD = ingresoTotalUSD - totalCostoUSD;
  const margenPct = ingresoTotalUSD > 0 ? (margenUSD / ingresoTotalUSD * 100) : 0;

  async function guardarTipoCambio() {
    const val = parseFloat(nuevoTC);
    if (!val || val <= 0) return;
    const upsert = tipoCambio
      ? await supabase.from('tipo_cambio_mensual').update({ usd_a_clp: val }).eq('id', tipoCambio.id)
      : await supabase.from('tipo_cambio_mensual').insert({ anio, mes, usd_a_clp: val });
    if (upsert.error) { alert('Error: ' + upsert.error.message); return; }
    setEditTipoCambio(false);
    setNuevoTC('');
    cargar();
  }

  async function guardarPlanInm(inmId, planId) {
    const { error } = await supabase.from('inmobiliarias').update({ plan_id: planId }).eq('id', inmId);
    if (error) { alert('Error: ' + error.message); return; }
    setEdicionInm(null);
    cargar();
  }

  function exportCSV() {
    const rows = [
      ['Inmobiliaria', 'Tier', 'Precio USD/mes', 'Precio CLP/mes', 'Costo IA real (USD)', 'Costo IA real (CLP)', 'Margen USD', 'Llamadas IA', 'Tokens entrada', 'Tokens salida'],
      ...inmobiliarias.map(inm => {
        const plan = planes.find(p => p.id === inm.plan_id);
        const cons = consumoPorInm.get(inm.id) || { tokens_in: 0, tokens_out: 0, costo_usd: 0, llamadas: 0 };
        const precioUSD = Number(plan?.precio_usd_mensual) || 0;
        return [
          inm.nombre_empresa,
          plan?.nombre || '— sin plan',
          precioUSD.toFixed(2),
          Math.round(precioUSD * tcVal),
          cons.costo_usd.toFixed(4),
          Math.round(cons.costo_usd * tcVal),
          (precioUSD - cons.costo_usd).toFixed(2),
          cons.llamadas,
          cons.tokens_in,
          cons.tokens_out,
        ];
      }),
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `facturacion_${anio}_${String(mes).padStart(2,'0')}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) return <div className="adm-loading">Cargando facturación…</div>;
  if (error)   return <div className="adm-error">⚠ {error}</div>;

  return (
    <div className="adm-root">
      <div className="adm-header" style={{ marginBottom: 18 }}>
        <div>
          <h1 className="adm-title">💰 Facturación & Consumo IA</h1>
          <p className="adm-sub">
            Ingresos por tier mensual + costo real Claude. Edita tier por inmobiliaria y tipo de cambio del mes.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select value={mes} onChange={e => setMes(Number(e.target.value))}
            style={{ padding: '6px 10px', borderRadius: 6, border: '0.5px solid var(--border-200)', background: 'var(--bg-card)' }}>
            {NOMBRE_MES.map((m, i) => <option key={i+1} value={i+1}>{m}</option>)}
          </select>
          <select value={anio} onChange={e => setAnio(Number(e.target.value))}
            style={{ padding: '6px 10px', borderRadius: 6, border: '0.5px solid var(--border-200)', background: 'var(--bg-card)' }}>
            {[ANIO_ACTUAL - 1, ANIO_ACTUAL, ANIO_ACTUAL + 1].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button type="button" className="btn-secondary" onClick={exportCSV}>📥 Exportar CSV</button>
        </div>
      </div>

      {/* KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 20 }}>
        <div style={{ padding: 16, border: '0.5px solid var(--border-200)', borderRadius: 8, background: 'var(--bg-card)' }}>
          <div style={{ fontSize: 11, color: 'var(--ink-400)', marginBottom: 4 }}>INGRESOS DEL MES (USD)</div>
          <div style={{ fontSize: 24, fontWeight: 600, color: 'var(--text-strong)' }}>{fmtUSD(ingresoTotalUSD)}</div>
          <div style={{ fontSize: 12, color: 'var(--ink-400)', marginTop: 4 }}>{fmtCLP(ingresoTotalUSD * tcVal)} a {fmtCLP(tcVal)}/USD</div>
        </div>
        <div style={{ padding: 16, border: '0.5px solid var(--border-200)', borderRadius: 8, background: 'var(--bg-card)' }}>
          <div style={{ fontSize: 11, color: 'var(--ink-400)', marginBottom: 4 }}>COSTO REAL IA (USD)</div>
          <div style={{ fontSize: 24, fontWeight: 600, color: 'var(--text-strong)' }}>{fmtUSD(totalCostoUSD)}</div>
          <div style={{ fontSize: 12, color: 'var(--ink-400)', marginTop: 4 }}>{totalLlamadas.toLocaleString('es-CL')} llamadas · {(totalTokensIn + totalTokensOut).toLocaleString('es-CL')} tokens</div>
        </div>
        <div style={{ padding: 16, border: '0.5px solid var(--border-200)', borderRadius: 8, background: 'var(--bg-card)' }}>
          <div style={{ fontSize: 11, color: 'var(--ink-400)', marginBottom: 4 }}>MARGEN DEL MES</div>
          <div style={{ fontSize: 24, fontWeight: 600, color: margenUSD >= 0 ? 'var(--sev-ok, #15803d)' : 'var(--sev-critico, #b94545)' }}>
            {fmtUSD(margenUSD)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-400)', marginTop: 4 }}>{margenPct.toFixed(1)}% margen</div>
        </div>
        <div style={{ padding: 16, border: '0.5px solid var(--border-200)', borderRadius: 8, background: 'var(--bg-card)' }}>
          <div style={{ fontSize: 11, color: 'var(--ink-400)', marginBottom: 4 }}>TIPO DE CAMBIO {NOMBRE_MES[mes-1]}</div>
          {editTipoCambio ? (
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <input type="number" step="0.01" value={nuevoTC} onChange={e => setNuevoTC(e.target.value)}
                placeholder={tcVal || '950'}
                style={{ flex: 1, padding: '6px 8px', borderRadius: 4, border: '0.5px solid var(--border-200)', background: 'var(--bg-app)', color: 'var(--text-strong)', fontSize: 14 }} />
              <button type="button" className="btn-primary" onClick={guardarTipoCambio} style={{ padding: '4px 10px' }}>OK</button>
              <button type="button" className="btn-secondary" onClick={() => { setEditTipoCambio(false); setNuevoTC(''); }} style={{ padding: '4px 10px' }}>✕</button>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ fontSize: 24, fontWeight: 600, color: 'var(--text-strong)' }}>{tcVal ? fmtCLP(tcVal) : '— no definido'}</div>
              <button type="button" onClick={() => { setEditTipoCambio(true); setNuevoTC(tcVal || ''); }}
                style={{ padding: '4px 8px', border: '0.5px solid var(--border-200)', borderRadius: 4, background: 'transparent', color: 'var(--ink-400)', fontSize: 11, cursor: 'pointer' }}>editar</button>
            </div>
          )}
        </div>
      </div>

      {/* Gráficos */}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12, marginBottom: 20 }}>
        {/* Línea: costo IA por día */}
        <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 8, padding: 18 }}>
          <h2 style={{ margin: '0 0 4px 0', fontSize: 15, color: 'var(--text-strong)' }}>📈 Costo IA día a día</h2>
          <p style={{ margin: '0 0 12px 0', fontSize: 11, color: 'var(--ink-400)' }}>USD acumulado por día del mes</p>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={consumoPorDia} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-200)" />
              <XAxis dataKey="dia" tick={{ fontSize: 11, fill: 'var(--ink-400)' }} />
              <YAxis tick={{ fontSize: 11, fill: 'var(--ink-400)' }} tickFormatter={v => `$${v.toFixed(2)}`} />
              <Tooltip
                contentStyle={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 6, fontSize: 12 }}
                labelStyle={{ color: 'var(--text-strong)' }}
                formatter={(v, name) => name === 'costo_usd' ? [fmtUSD(v), 'Costo'] : [v, 'Llamadas']}
                labelFormatter={d => `Día ${d}`}
              />
              <Line type="monotone" dataKey="costo_usd" stroke="#FF6428" strokeWidth={2} dot={{ r: 3, fill: '#FF6428' }} activeDot={{ r: 5 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Donut: distribución por endpoint */}
        <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 8, padding: 18 }}>
          <h2 style={{ margin: '0 0 4px 0', fontSize: 15, color: 'var(--text-strong)' }}>🥧 Por función IA</h2>
          <p style={{ margin: '0 0 12px 0', fontSize: 11, color: 'var(--ink-400)' }}>Distribución del costo USD</p>
          {consumoPorEndpoint.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--ink-400)', fontSize: 12 }}>Sin consumo este mes</div>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={consumoPorEndpoint} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius="55%" outerRadius="85%" paddingAngle={2} stroke="var(--bg-card)" strokeWidth={2}>
                  {consumoPorEndpoint.map((e, i) => <Cell key={i} fill={e.color} />)}
                </Pie>
                <Tooltip
                  contentStyle={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 6, fontSize: 12 }}
                  formatter={(v, n, p) => [`${fmtUSD(v)} · ${p.payload.llamadas} llamadas`, n]}
                />
                <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} iconSize={9} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Barras: ingreso vs costo por inmobiliaria */}
      <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 8, padding: 18, marginBottom: 20 }}>
        <h2 style={{ margin: '0 0 4px 0', fontSize: 15, color: 'var(--text-strong)' }}>📊 Ingreso vs costo IA por inmobiliaria</h2>
        <p style={{ margin: '0 0 12px 0', fontSize: 11, color: 'var(--ink-400)' }}>Top 10 · USD del mes · márgenes en color</p>
        <ResponsiveContainer width="100%" height={Math.max(220, consumoBarras.length * 36)}>
          <BarChart data={consumoBarras} layout="vertical" margin={{ top: 5, right: 30, left: 110, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border-200)" />
            <XAxis type="number" tick={{ fontSize: 11, fill: 'var(--ink-400)' }} tickFormatter={v => `$${v}`} />
            <YAxis dataKey="nombre" type="category" tick={{ fontSize: 11, fill: 'var(--text-strong)' }} width={100} />
            <Tooltip
              contentStyle={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 6, fontSize: 12 }}
              formatter={(v, n) => [fmtUSD(v), n === 'ingreso' ? 'Ingreso' : n === 'costo' ? 'Costo IA' : 'Margen']}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} formatter={n => n === 'ingreso' ? 'Ingreso (cobro tier)' : n === 'costo' ? 'Costo IA real' : 'Margen'} />
            <Bar dataKey="ingreso" fill="#22C55E" />
            <Bar dataKey="costo"   fill="#EF4444" />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Tabla por inmobiliaria */}
      <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 8, padding: 18, marginBottom: 20 }}>
        <h2 style={{ margin: '0 0 12px 0', fontSize: 15, color: 'var(--text-strong)' }}>📊 Por inmobiliaria</h2>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-200)' }}>
                <th style={{ textAlign: 'left', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Inmobiliaria</th>
                <th style={{ textAlign: 'left', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Tier</th>
                <th style={{ textAlign: 'right', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Cobro USD</th>
                <th style={{ textAlign: 'right', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Cobro CLP</th>
                <th style={{ textAlign: 'right', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Costo IA real USD</th>
                <th style={{ textAlign: 'right', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Margen USD</th>
                <th style={{ textAlign: 'right', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Llamadas</th>
              </tr>
            </thead>
            <tbody>
              {inmobiliarias.map(inm => {
                const plan = planes.find(p => p.id === inm.plan_id);
                const cons = consumoPorInm.get(inm.id) || { tokens_in: 0, tokens_out: 0, costo_usd: 0, llamadas: 0 };
                const precioUSD = Number(plan?.precio_usd_mensual) || 0;
                const margen    = precioUSD - cons.costo_usd;
                const editing   = edicionInm?.id === inm.id;
                return (
                  <tr key={inm.id} style={{ borderBottom: '0.5px solid var(--border-100, #eee)' }}>
                    <td style={{ padding: '10px 6px', color: 'var(--text-strong)' }}>{inm.nombre_empresa}</td>
                    <td style={{ padding: '10px 6px' }}>
                      {editing ? (
                        <div style={{ display: 'flex', gap: 4 }}>
                          <select value={edicionInm.plan_id || ''} onChange={e => setEdicionInm({ ...edicionInm, plan_id: e.target.value || null })}
                            style={{ padding: '4px 8px', fontSize: 12, borderRadius: 4, border: '0.5px solid var(--border-200)', background: 'var(--bg-app)' }}>
                            <option value="">— sin plan —</option>
                            {planes.map(p => <option key={p.id} value={p.id}>{p.nombre} ({fmtUSD(p.precio_usd_mensual)})</option>)}
                          </select>
                          <button type="button" className="btn-row" onClick={() => guardarPlanInm(inm.id, edicionInm.plan_id)}>OK</button>
                          <button type="button" className="btn-row" onClick={() => setEdicionInm(null)}>✕</button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <span style={{ color: plan ? 'var(--text-strong)' : 'var(--ink-400)' }}>{plan?.nombre || '— sin plan —'}</span>
                          <button type="button" onClick={() => setEdicionInm({ id: inm.id, plan_id: inm.plan_id })}
                            style={{ padding: '2px 6px', border: '0.5px solid var(--border-200)', borderRadius: 4, background: 'transparent', color: 'var(--ink-400)', fontSize: 10, cursor: 'pointer' }}>editar</button>
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--text-strong)' }}>{fmtUSD(precioUSD)}</td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--text-strong)' }}>{fmtCLP(precioUSD * tcVal)}</td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)', fontVariantNumeric: 'tabular-nums' }}>{fmtUSD(cons.costo_usd)}</td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', fontWeight: 500, color: margen >= 0 ? 'var(--sev-ok, #15803d)' : 'var(--sev-critico, #b94545)' }}>{fmtUSD(margen)}</td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)' }}>{cons.llamadas.toLocaleString('es-CL')}</td>
                  </tr>
                );
              })}
              {/* Fila para consumo sin inmobiliaria asignada (chats públicos del propietario) */}
              {consumoPorInm.has('__null__') && (() => {
                const cons = consumoPorInm.get('__null__');
                return (
                  <tr style={{ borderBottom: '0.5px solid var(--border-100, #eee)', opacity: 0.7 }}>
                    <td style={{ padding: '10px 6px', color: 'var(--ink-400)', fontStyle: 'italic' }}>(Sin inmobiliaria — chat público propietarios)</td>
                    <td colSpan={3}></td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)' }}>{fmtUSD(cons.costo_usd)}</td>
                    <td colSpan={1}></td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)' }}>{cons.llamadas.toLocaleString('es-CL')}</td>
                  </tr>
                );
              })()}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tabla por proyecto */}
      <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 8, padding: 18, marginBottom: 20 }}>
        <h2 style={{ margin: '0 0 12px 0', fontSize: 15, color: 'var(--text-strong)' }}>🏘 Por proyecto</h2>
        <p style={{ fontSize: 11, color: 'var(--ink-400)', margin: '0 0 12px 0' }}>
          Solo se atribuyen al proyecto las llamadas IA que tienen un caso vinculado. Las clasificaciones iniciales del chat público y otras llamadas sin caso aún no se distribuyen — quedan en "Otros / sin proyecto".
        </p>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-200)' }}>
                <th style={{ textAlign: 'left',  padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Proyecto</th>
                <th style={{ textAlign: 'left',  padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Inmobiliaria</th>
                <th style={{ textAlign: 'right', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Costo IA USD</th>
                <th style={{ textAlign: 'right', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Costo IA CLP</th>
                <th style={{ textAlign: 'right', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Llamadas</th>
                <th style={{ textAlign: 'right', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Tokens total</th>
              </tr>
            </thead>
            <tbody>
              {Array.from(consumoPorProy.porProyecto.values())
                .sort((a, b) => b.costo_usd - a.costo_usd)
                .map(({ proyecto, costo_usd, llamadas, tokens_in, tokens_out }) => {
                  const inmDelProy = proyectos.find(p => p.id === proyecto.id);
                  const inmName = inmobiliarias.find(i => i.id === inmDelProy?.inmobiliaria_id)?.nombre_empresa || '—';
                  return (
                    <tr key={proyecto.id} style={{ borderBottom: '0.5px solid var(--border-100, #eee)' }}>
                      <td style={{ padding: '10px 6px', color: 'var(--text-strong)' }}>{proyecto.nombre}</td>
                      <td style={{ padding: '10px 6px', color: 'var(--ink-500)' }}>{inmName}</td>
                      <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--text-strong)', fontVariantNumeric: 'tabular-nums' }}>{fmtUSD(costo_usd)}</td>
                      <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)' }}>{fmtCLP(costo_usd * tcVal)}</td>
                      <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)' }}>{llamadas.toLocaleString('es-CL')}</td>
                      <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)' }}>{(tokens_in + tokens_out).toLocaleString('es-CL')}</td>
                    </tr>
                  );
              })}
              {/* Proyectos sin consumo este mes */}
              {proyectos.filter(p => !consumoPorProy.porProyecto.has(p.id)).map(p => {
                const inmName = inmobiliarias.find(i => i.id === p.inmobiliaria_id)?.nombre_empresa || '—';
                return (
                  <tr key={p.id} style={{ borderBottom: '0.5px solid var(--border-100, #eee)', opacity: 0.6 }}>
                    <td style={{ padding: '10px 6px', color: 'var(--ink-400)' }}>{p.nombre}</td>
                    <td style={{ padding: '10px 6px', color: 'var(--ink-400)' }}>{inmName}</td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-400)' }}>$0.00</td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-400)' }}>$0</td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-400)' }}>0</td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-400)' }}>0</td>
                  </tr>
                );
              })}
              {/* Sin proyecto */}
              {consumoPorProy.sinProyecto.llamadas > 0 && (
                <tr style={{ borderBottom: '0.5px solid var(--border-100, #eee)', opacity: 0.7, fontStyle: 'italic' }}>
                  <td style={{ padding: '10px 6px', color: 'var(--ink-400)' }} colSpan={2}>
                    Otros / sin proyecto (chats sin caso vinculado, sugerencias premium, etc.)
                  </td>
                  <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)' }}>{fmtUSD(consumoPorProy.sinProyecto.costo_usd)}</td>
                  <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)' }}>{fmtCLP(consumoPorProy.sinProyecto.costo_usd * tcVal)}</td>
                  <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)' }}>{consumoPorProy.sinProyecto.llamadas.toLocaleString('es-CL')}</td>
                  <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)' }}>{(consumoPorProy.sinProyecto.tokens_in + consumoPorProy.sinProyecto.tokens_out).toLocaleString('es-CL')}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tabla de planes/tiers (referencia) */}
      <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 8, padding: 18 }}>
        <h2 style={{ margin: '0 0 12px 0', fontSize: 15, color: 'var(--text-strong)' }}>📋 Tiers disponibles</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border-200)' }}>
              <th style={{ textAlign: 'left', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Tier</th>
              <th style={{ textAlign: 'right', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Max proyectos</th>
              <th style={{ textAlign: 'right', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Max unidades</th>
              <th style={{ textAlign: 'right', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Precio USD/mes</th>
              <th style={{ textAlign: 'left', padding: '8px 6px', color: 'var(--ink-400)', fontWeight: 500 }}>Descripción</th>
            </tr>
          </thead>
          <tbody>
            {planes.map(p => (
              <tr key={p.id} style={{ borderBottom: '0.5px solid var(--border-100, #eee)' }}>
                <td style={{ padding: '10px 6px', color: 'var(--text-strong)', fontWeight: 500 }}>{p.nombre}</td>
                <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)' }}>{p.max_proyectos ?? '∞'}</td>
                <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--ink-500)' }}>{p.max_unidades ?? '∞'}</td>
                <td style={{ padding: '10px 6px', textAlign: 'right', color: 'var(--text-strong)' }}>{fmtUSD(p.precio_usd_mensual)}</td>
                <td style={{ padding: '10px 6px', color: 'var(--ink-500)', fontSize: 12 }}>{p.descripcion}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p style={{ fontSize: 11, color: 'var(--ink-400)', marginTop: 10 }}>
          Para editar tiers, usa el SQL Editor de Supabase (tabla <code>planes_consumo</code>). UI de gestión de tiers queda para v2.
        </p>
      </div>
    </div>
  );
}
