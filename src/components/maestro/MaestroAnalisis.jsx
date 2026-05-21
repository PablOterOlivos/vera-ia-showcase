// src/components/maestro/MaestroAnalisis.jsx
//
// Análisis de los problemas que el maestro enfrenta más seguido:
// distribución de "origen_raíz" de los casos donde fue trabajador
// asignado. Le ayuda a anticipar qué se va a encontrar en próximas
// visitas y qué herramientas/materiales preparar.
//
// Idea rescatada del PremiumTab del flow legacy /app que mostraba
// el donut de origen raíz solo a admin/gerencia.

import React, { useEffect, useState, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import {
  ResponsiveContainer, PieChart, Pie, Cell, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid,
} from 'recharts';

const COLORS = ['#FF6428', '#6366F1', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6', '#94928D'];

export default function MaestroAnalisis() {
  const { ejecutivo } = useAuth();
  const [casos, setCasos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!ejecutivo?.id) return;
    let cancel = false;
    (async () => {
      setLoading(true); setError(null);
      try {
        // Resolver el trabajador del maestro (su id en `trabajadores` está
        // ligado a su nombre — el maestro usa rol='maestro' en `ejecutivos`
        // pero los casos lo referencian via `trabajador_id` en `trabajadores`).
        const { data: trab } = await supabase
          .from('trabajadores')
          .select('id')
          .eq('nombre', ejecutivo.nombre)
          .maybeSingle();
        if (!trab?.id) {
          if (!cancel) { setCasos([]); setLoading(false); }
          return;
        }
        const { data, error: err } = await supabase
          .from('casos_postventa')
          .select('id, estado, partida, especialidad, origen_raiz, fecha_cierre')
          .eq('trabajador_id', trab.id)
          .order('fecha_cierre', { ascending: false, nullsLast: true })
          .limit(500);
        if (err) throw err;
        if (!cancel) setCasos(data || []);
      } catch (e) {
        if (!cancel) setError(e.message);
      } finally {
        if (!cancel) setLoading(false);
      }
    })();
    return () => { cancel = true; };
  }, [ejecutivo?.id, ejecutivo?.nombre]);

  const stats = useMemo(() => {
    const total = casos.length;
    const cerrados = casos.filter(c =>
      c.estado === 'Cerrada' || c.estado === 'Resuelta'
    ).length;
    const enCurso = total - cerrados;

    const aggOrigen = aggBy(casos, 'origen_raiz', 'Por determinar');
    const aggPartida = aggBy(casos, 'partida', 'Sin partida');

    return { total, cerrados, enCurso, aggOrigen, aggPartida };
  }, [casos]);

  if (loading) return <div className="mp-loading-module">Cargando análisis…</div>;
  if (error)   return <div style={{padding:20, color:'#dc2626'}}>⚠ {error}</div>;

  if (casos.length === 0) {
    return (
      <div style={{
        padding: 40, textAlign: 'center', color: 'var(--text-muted)',
        background: 'var(--bg-card)', border: '0.5px solid var(--border-200)',
        borderRadius: 10, fontSize: 13, margin: 20,
      }}>
        📊 Aún no tienes casos asignados. Cuando empieces, aquí vas a ver
        qué tipo de problemas enfrentaste más.
      </div>
    );
  }

  return (
    <div style={{ padding: '12px 4px', maxWidth: 980 }}>
      <h2 style={{ margin: '0 0 6px', fontSize: 19, fontWeight: 700, color: 'var(--text-strong)' }}>
        Tus problemas más frecuentes
      </h2>
      <p style={{ margin: '0 0 18px', fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
        Análisis de tus últimos {stats.total} casos asignados ({stats.cerrados} cerrados, {stats.enCurso} en curso).
        Te ayuda a saber qué llevar al próximo viaje.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        {/* Origen raíz */}
        <Card titulo="Origen raíz de tus casos">
          <PieChartConLeyenda data={stats.aggOrigen} />
        </Card>

        {/* Partidas */}
        <Card titulo="Partidas que más enfrentaste">
          <div style={{ width: '100%', height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={stats.aggPartida.slice(0, 8)} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} horizontal={false} />
                <XAxis type="number" stroke="var(--text-muted)" fontSize={10} />
                <YAxis dataKey="name" type="category" stroke="var(--text-muted)" fontSize={11} width={120} />
                <Tooltip />
                <Bar dataKey="value" fill="#FF6428" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </div>
  );
}

function aggBy(items, key, fallback) {
  const map = new Map();
  for (const it of items) {
    const k = (it[key] && String(it[key]).trim()) || fallback;
    map.set(k, (map.get(k) || 0) + 1);
  }
  return [...map.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);
}

function Card({ titulo, children }) {
  return (
    <div style={{
      background: 'var(--bg-card)',
      border: '0.5px solid var(--border-200)',
      borderRadius: 12,
      padding: 16,
    }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-strong)', marginBottom: 10 }}>
        {titulo}
      </div>
      {children}
    </div>
  );
}

function PieChartConLeyenda({ data }) {
  if (!data.length) return <div style={{ padding: 20, color: 'var(--text-muted)' }}>Sin datos</div>;
  const total = data.reduce((acc, d) => acc + d.value, 0);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <div style={{ width: '60%', height: 220 }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name"
                 cx="50%" cy="50%" innerRadius="55%" outerRadius="85%"
                 paddingAngle={2} stroke="var(--bg-card)" strokeWidth={2}>
              {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
            </Pie>
            <Tooltip />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, flex: 1, fontSize: 12 }}>
        {data.slice(0, 6).map((d, i) => {
          const pct = total ? Math.round((d.value / total) * 100) : 0;
          return (
            <li key={d.name} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 0' }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: COLORS[i % COLORS.length], flexShrink: 0 }} />
              <span style={{ flex: 1, color: 'var(--text-soft)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</span>
              <strong style={{ color: 'var(--text-strong)' }}>{d.value}</strong>
              <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>· {pct}%</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
