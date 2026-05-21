// AdminInspecciones.jsx — Tablero de inspecciones: totales + por supervisor
import React, { useState, useEffect, useCallback } from 'react';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { supabase } from '../../lib/supabase';
import { PARTIDA_COLOR } from '../../lib/partidas';

/* ── helpers ─────────────────────────────────────────────────────────────── */
function pct(num, den) {
  if (!den) return 0;
  return Math.round((num / den) * 100);
}

const ESTADO_VISITA_COLOR = {
  'Confirmado': '#3b82f6',
  'Realizada':  '#16a34a',
  'Realizado':  '#16a34a',
  'En curso':   '#22c55e',
  'Pendiente':  '#f59e0b',
  'Reservado':  '#f59e0b',
  'Cancelada':  '#ef4444',
  'Cancelado':  '#ef4444',
};

const ESTADO_CASO_COLOR = {
  'Abierta':            '#94a3b8',
  'Asignada':           '#3b82f6',
  'Visita programada':  '#8b5cf6',
  'visita_en_curso':    '#22c55e',
  'En diagnóstico':     '#f59e0b',
  'OT emitida':         '#f97316',
  'En ejecución':       '#06b6d4',
  'QC pendiente':       '#a855f7',
  'QC rechazado':       '#ef4444',
  'Entrega pendiente':  '#eab308',
  'Resuelta':           '#16a34a',
  'Cerrada':            '#64748b',
};

const PARTIDA_ICON = {
  Estructura: '🧱', Radier: '🪨', Sanitario: '🚿', Eléctrico: '⚡',
  Pinturas: '🖌', Grifería: '🔧', Quincallería: '🔩', Gasfitería: '🚿',
  Gas: '🔥', Techumbre: '🏠', Cerámicas: '🪟', Pisos: '🪵',
  Puertas: '🚪', Muebles: '🪑',
};

/* ── sub-componentes ─────────────────────────────────────────────────────── */
function KpiCard({ valor, label, sub, accent }) {
  // accent: 'critico' (rojo si valor > 0), 'warn' (ámbar). Default: blanco neutral.
  const isAlert = (accent === 'critico' && valor > 0);
  const color   = isAlert ? 'var(--sev-critico, #b94545)' : 'var(--text-strong)';
  return (
    <div style={{
      background: 'var(--bg-card)', border: '0.5px solid var(--border-200)',
      borderRadius: 12, padding: '18px 22px', minWidth: 120,
    }}>
      <div style={{ fontSize: 28, fontWeight: 700, color }}>{valor}</div>
      <div style={{ fontSize: 12, color: 'var(--ink-400)', marginTop: 2 }}>{label}</div>
      {sub && <div style={{ fontSize: 11, color: 'var(--ink-300)', marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

function BarraHorizontal({ label, valor, total, color = 'var(--vera-orange)', icon }) {
  const p = pct(valor, total);
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
        <span style={{ color: 'var(--ink-500)' }}>{icon && `${icon} `}{label}</span>
        <span style={{ color: 'var(--ink-400)', fontVariantNumeric: 'tabular-nums' }}>
          {valor} <span style={{ color: 'var(--ink-300)' }}>({p}%)</span>
        </span>
      </div>
      <div style={{ height: 6, background: 'var(--bg-hover)', borderRadius: 99, overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${p}%`, background: color, borderRadius: 99, transition: 'width .4s' }} />
      </div>
    </div>
  );
}

function SeccionTitulo({ children }) {
  return (
    <h3 style={{
      fontSize: 13, fontWeight: 600, color: 'var(--ink-400)',
      textTransform: 'uppercase', letterSpacing: '.06em',
      margin: '28px 0 14px', paddingBottom: 8,
      borderBottom: '0.5px solid var(--border-200)',
    }}>{children}</h3>
  );
}

/* ── tarjeta por supervisor ──────────────────────────────────────────────── */
function SupervisorCard({ nombre, visitas }) {
  const total      = visitas.length;
  const realizadas = visitas.filter(v => v.estado === 'Realizada' || v.estado === 'Realizado').length;
  const confirmadas = visitas.filter(v => v.estado === 'Confirmado').length;
  const enCurso    = visitas.filter(v => v.estado === 'En curso').length;
  const canceladas = visitas.filter(v => v.estado === 'Cancelada' || v.estado === 'Cancelado').length;
  const tasaExito  = pct(realizadas, total);

  const tiposCount = visitas.reduce((acc, v) => {
    const t = v.tipo_visita || 'Sin tipo';
    acc[t] = (acc[t] || 0) + 1;
    return acc;
  }, {});
  const tipoTop = Object.entries(tiposCount).sort((a, b) => b[1] - a[1])[0];

  const proximas = visitas
    .filter(v => new Date(v.fecha_visita) > new Date() && v.estado !== 'Cancelada' && v.estado !== 'Cancelado')
    .sort((a, b) => new Date(a.fecha_visita) - new Date(b.fecha_visita));
  const siguienteVisita = proximas[0];

  return (
    <div style={{
      background: 'var(--bg-card)', border: '0.5px solid var(--border-200)',
      borderRadius: 12, padding: '18px 20px',
    }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <div style={{
          width: 36, height: 36, borderRadius: '50%',
          background: 'var(--bg-muted)', color: 'var(--ink-500)',
          border: '0.5px solid var(--border-200)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontWeight: 600, fontSize: 13, flexShrink: 0,
        }}>
          {nombre.split(' ').map(w => w[0]).slice(0, 2).join('')}
        </div>
        <div>
          <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-strong)' }}>{nombre}</div>
          <div style={{ fontSize: 11, color: 'var(--ink-400)' }}>{total} visitas en total</div>
        </div>
        <div style={{
          marginLeft: 'auto', textAlign: 'right',
          fontSize: 22, fontWeight: 700,
          color: 'var(--text-strong)',
        }}>
          {tasaExito}%
          <div style={{ fontSize: 10, fontWeight: 400, color: 'var(--ink-400)' }}>éxito</div>
        </div>
      </div>

      {/* Mini KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 14 }}>
        {[
          { label: 'Realizadas', val: realizadas },
          { label: 'Confirmadas', val: confirmadas },
          { label: 'En curso', val: enCurso },
          { label: 'Canceladas', val: canceladas, alertIfPositive: true },
        ].map(({ label, val, alertIfPositive }) => {
          const valColor = (alertIfPositive && val > 0) ? 'var(--sev-critico, #b94545)' : 'var(--text-strong)';
          return (
            <div key={label} style={{
              background: 'var(--bg-muted)', borderRadius: 8, padding: '8px 10px', textAlign: 'center',
            }}>
              <div style={{ fontSize: 18, fontWeight: 700, color: valColor }}>{val}</div>
              <div style={{ fontSize: 10, color: 'var(--ink-400)', marginTop: 1 }}>{label}</div>
            </div>
          );
        })}
      </div>

      {/* Barra de progreso unificada (% realizadas) */}
      <div style={{ marginBottom: 12 }}>
        <div style={{ height: 6, background: 'var(--bg-muted)', borderRadius: 99, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${tasaExito}%`, background: 'var(--vera-orange)', borderRadius: 99, transition: 'width .4s' }} />
        </div>
      </div>

      {/* Tipo top y próxima */}
      <div style={{ display: 'flex', gap: 10, fontSize: 11, color: 'var(--ink-400)' }}>
        {tipoTop && (
          <span style={{
            background: 'var(--bg-hover)', borderRadius: 6, padding: '3px 8px',
          }}>📋 {tipoTop[0]} ({tipoTop[1]})</span>
        )}
        {siguienteVisita && (
          <span style={{
            background: 'var(--bg-hover)', borderRadius: 6, padding: '3px 8px',
          }}>
            🗓 Próx: {new Date(siguienteVisita.fecha_visita).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })}
          </span>
        )}
      </div>
    </div>
  );
}

/* ── componente principal ────────────────────────────────────────────────── */
export default function AdminInspecciones() {
  const [visitas, setVisitas] = useState([]);
  const [casos,   setCasos]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);
  const [filtroSup, setFiltroSup] = useState('todos');

  const cargar = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [{ data: v, error: ev }, { data: c, error: ec }] = await Promise.all([
        supabase.from('agenda_supervisores')
          .select('id, supervisor, estado, tipo_visita, fecha_visita, confirmado_propietario, direccion')
          .order('fecha_visita', { ascending: false }),
        supabase.from('casos_postventa')
          .select('id, estado, partida, especialista_asignado, prioridad, fecha_ingreso')
          .order('fecha_ingreso', { ascending: false }),
      ]);
      if (ev) throw ev;
      if (ec) throw ec;
      setVisitas(v || []);
      setCasos(c || []);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  if (loading) return <div style={{ padding: 48, textAlign: 'center', color: 'var(--ink-400)', fontSize: 13 }}>Cargando datos…</div>;
  if (error)   return <div style={{ padding: 48, color: '#ef4444', fontSize: 13 }}>⚠ {error} <button type="button" onClick={cargar}>Reintentar</button></div>;

  /* ── cálculos globales ── */
  const supervisores = [...new Set(visitas.map(v => v.supervisor).filter(Boolean))].sort();
  const vFiltradas   = filtroSup === 'todos' ? visitas : visitas.filter(v => v.supervisor === filtroSup);

  const totalV      = vFiltradas.length;
  const realizadas  = vFiltradas.filter(v => v.estado === 'Realizada' || v.estado === 'Realizado').length;
  const confirmadas = vFiltradas.filter(v => v.estado === 'Confirmado').length;
  const enCurso     = vFiltradas.filter(v => v.estado === 'En curso').length;
  const canceladas  = vFiltradas.filter(v => v.estado === 'Cancelada' || v.estado === 'Cancelado').length;
  const pendientes  = vFiltradas.filter(v => v.estado === 'Pendiente' || v.estado === 'Reservado').length;
  const tasaGlobal  = pct(realizadas, totalV);

  // Próximas 7 días
  const ahora = new Date();
  const en7   = new Date(ahora.getTime() + 7 * 86400000);
  const proximas7 = vFiltradas.filter(v => {
    const f = new Date(v.fecha_visita);
    return f >= ahora && f <= en7 && v.estado !== 'Cancelada' && v.estado !== 'Cancelado';
  }).length;

  // Por estado de visita
  const porEstadoV = vFiltradas.reduce((acc, v) => {
    acc[v.estado] = (acc[v.estado] || 0) + 1; return acc;
  }, {});

  // Por tipo de visita
  const porTipoV = vFiltradas.reduce((acc, v) => {
    const t = v.tipo_visita || 'Sin tipo';
    acc[t] = (acc[t] || 0) + 1; return acc;
  }, {});

  // Por supervisor (siempre todos, para el comparativo)
  const porSupervisor = supervisores.map(sup => ({
    nombre: sup,
    visitas: visitas.filter(v => v.supervisor === sup),
  }));

  // Casos
  const porEstadoCaso = casos.reduce((acc, c) => {
    acc[c.estado] = (acc[c.estado] || 0) + 1; return acc;
  }, {});
  const porPartida = casos.reduce((acc, c) => {
    const p = c.partida || 'Sin partida';
    acc[p] = (acc[p] || 0) + 1; return acc;
  }, {});

  return (
    <div style={{ padding: '0 0 40px' }}>

      {/* ── Filtro de supervisor ── */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 24, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: 'var(--ink-400)', marginRight: 4 }}>Ver:</span>
        {['todos', ...supervisores].map(s => (
          <button
            key={s}
            onClick={() => setFiltroSup(s)}
            style={{
              padding: '5px 14px', borderRadius: 99, fontSize: 12, fontFamily: 'inherit',
              border: '0.5px solid var(--border-200)', cursor: 'pointer',
              background: filtroSup === s ? 'var(--vera-orange)' : 'var(--bg-card)',
              color:      filtroSup === s ? '#fff'               : 'var(--ink-500)',
              fontWeight: filtroSup === s ? 600 : 400,
            }}
          >
            {s === 'todos' ? 'Todos los supervisores' : s.split(' ').slice(-2).join(' ')}
          </button>
        ))}
        <button
          onClick={cargar}
          style={{
            marginLeft: 'auto', padding: '5px 12px', borderRadius: 6, fontSize: 12,
            border: '0.5px solid var(--border-200)', background: 'var(--bg-card)',
            color: 'var(--ink-400)', cursor: 'pointer', fontFamily: 'inherit',
          }}
        >↺ Actualizar</button>
      </div>

      {/* ── KPIs globales ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 12, marginBottom: 4 }}>
        <KpiCard valor={totalV}    label="Visitas totales" />
        <KpiCard valor={realizadas} label="Realizadas" sub={`${tasaGlobal}% tasa de éxito`} />
        <KpiCard valor={confirmadas} label="Confirmadas" />
        <KpiCard valor={enCurso}   label="En curso ahora" />
        <KpiCard valor={canceladas} label="Canceladas" accent="critico" />
        <KpiCard valor={proximas7} label="Próximas 7 días" />
      </div>

      {/* ── Por supervisor ── */}
      <SeccionTitulo>Por supervisor</SeccionTitulo>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
        {porSupervisor.map(s => (
          <SupervisorCard key={s.nombre} nombre={s.nombre} visitas={s.visitas} />
        ))}
      </div>

      {/* ── Distribución de visitas ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, marginTop: 4 }}>

        {/* Por estado */}
        <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 12, padding: '18px 20px' }}>
          <SeccionTitulo>Visitas por estado</SeccionTitulo>
          {Object.entries(porEstadoV)
            .sort((a, b) => b[1] - a[1])
            .map(([estado, n]) => (
              <BarraHorizontal
                key={estado} label={estado} valor={n} total={totalV}
                color={ESTADO_VISITA_COLOR[estado] || '#94a3b8'}
              />
            ))}
        </div>

        {/* Por tipo */}
        <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 12, padding: '18px 20px' }}>
          <SeccionTitulo>Visitas por tipo</SeccionTitulo>
          {Object.entries(porTipoV)
            .sort((a, b) => b[1] - a[1])
            .map(([tipo, n]) => (
              <BarraHorizontal
                key={tipo} label={tipo} valor={n} total={totalV}
                color="var(--vera-orange)"
              />
            ))}
        </div>
      </div>

      {/* ── Casos postventa ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, marginTop: 0 }}>

        {/* Por estado */}
        <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 12, padding: '18px 20px' }}>
          <SeccionTitulo>Casos por estado</SeccionTitulo>
          {Object.entries(porEstadoCaso)
            .sort((a, b) => b[1] - a[1])
            .map(([estado, n]) => (
              <BarraHorizontal
                key={estado} label={estado} valor={n} total={casos.length}
                color={ESTADO_CASO_COLOR[estado] || '#94a3b8'}
              />
            ))}
        </div>

        {/* Por partida */}
        <div style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 12, padding: '18px 20px' }}>
          <SeccionTitulo>Casos por partida</SeccionTitulo>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: 16, alignItems: 'center' }}>
            {/* Donut visual */}
            {Object.keys(porPartida).length > 0 && (
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie
                    data={Object.entries(porPartida)
                      .sort((a, b) => b[1] - a[1])
                      .map(([partida, n]) => ({ name: partida, value: n, color: PARTIDA_COLOR[partida] || '#94A3B8' }))}
                    dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius="55%" outerRadius="85%" paddingAngle={2} stroke="var(--bg-card)" strokeWidth={2}>
                    {Object.entries(porPartida)
                      .sort((a, b) => b[1] - a[1])
                      .map(([partida], i) => (
                        <Cell key={i} fill={PARTIDA_COLOR[partida] || '#94A3B8'} />
                      ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 6, fontSize: 12 }}
                    formatter={(v, n) => [`${v} casos`, n]}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}

            {/* Barras detalladas */}
            <div>
              {Object.entries(porPartida)
                .sort((a, b) => b[1] - a[1])
                .map(([partida, n]) => (
                  <BarraHorizontal
                    key={partida} label={partida} valor={n} total={casos.length}
                    color={PARTIDA_COLOR[partida] || '#8b5cf6'}
                    icon={PARTIDA_ICON[partida]}
                  />
                ))}
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}
