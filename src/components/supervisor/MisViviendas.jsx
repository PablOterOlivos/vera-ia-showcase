// src/components/supervisor/MisViviendas.jsx
//
// Top viviendas problemáticas del supervisor: lista las viviendas
// donde están ASIGNADOS sus casos (especialista_asignado = nombre)
// agrupadas por vivienda_id, ordenadas por cantidad de casos
// descendente. Resalta en rojo las que tienen 3+ casos (señal de
// problema estructural o sistémico, no postventa puntual).
//
// Idea rescatada del PremiumTab del flow legacy /app que mostraba
// esta tabla solo a admin/gerencia. Para el supervisor es operativo:
// "esta vivienda volvió a aparecer, mejor revisar a fondo".

import React, { useEffect, useState, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';

const ESTADOS_CERRADOS = new Set(['Cerrada', 'Resuelta', 'No aplica', 'No aplica en terreno']);

export default function MisViviendas() {
  const { ejecutivo } = useAuth();
  const [casos, setCasos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!ejecutivo?.nombre) return;
    let cancel = false;
    (async () => {
      setLoading(true); setError(null);
      try {
        const { data, error: err } = await supabase
          .from('casos_postventa')
          .select(`
            id, folio, estado, partida, fecha_ingreso, fecha_visita_tecnica,
            vivienda_id,
            vivienda:viviendas(id, codigo_vivienda, proyecto_edificio, direccion)
          `)
          .eq('especialista_asignado', ejecutivo.nombre)
          .order('fecha_ingreso', { ascending: false });
        if (err) throw err;
        if (!cancel) setCasos(data || []);
      } catch (e) {
        if (!cancel) setError(e.message);
      } finally {
        if (!cancel) setLoading(false);
      }
    })();
    return () => { cancel = true; };
  }, [ejecutivo?.nombre]);

  const ranking = useMemo(() => {
    const map = new Map();
    for (const c of casos) {
      if (!c.vivienda_id) continue;
      if (!map.has(c.vivienda_id)) {
        map.set(c.vivienda_id, {
          id:       c.vivienda_id,
          codigo:   c.vivienda?.codigo_vivienda || '?',
          proyecto: c.vivienda?.proyecto_edificio || '',
          direccion: c.vivienda?.direccion || '',
          casos:    [],
          partidas: new Set(),
          ultimaVisita: null,
        });
      }
      const v = map.get(c.vivienda_id);
      v.casos.push(c);
      if (c.partida) v.partidas.add(c.partida);
      const f = c.fecha_visita_tecnica || c.fecha_ingreso;
      if (f && (!v.ultimaVisita || f > v.ultimaVisita)) v.ultimaVisita = f;
    }
    return [...map.values()]
      .map(v => ({
        ...v,
        partidas: [...v.partidas],
        abiertos: v.casos.filter(c => !ESTADOS_CERRADOS.has(c.estado)).length,
      }))
      .filter(v => v.casos.length >= 2) // solo 2+ casos
      .sort((a, b) => b.casos.length - a.casos.length);
  }, [casos]);

  if (loading) return <div className="sv-loading-module">Cargando viviendas…</div>;
  if (error)   return <div style={{padding:20, color:'#dc2626'}}>⚠ {error}</div>;

  return (
    <div style={{ padding: '12px 4px', maxWidth: 980 }}>
      <h2 style={{ margin: '0 0 6px', fontSize: 19, fontWeight: 700, color: 'var(--text-strong)' }}>
        Viviendas con más requerimientos
      </h2>
      <p style={{ margin: '0 0 18px', fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
        Ranking de tus viviendas asignadas con 2 o más casos.
        En rojo las que tienen <strong>3 o más</strong> — suelen indicar un problema estructural
        o sistémico, no un caso puntual de postventa.
      </p>

      {ranking.length === 0 ? (
        <div style={{
          padding: 40, textAlign: 'center', color: 'var(--text-muted)',
          background: 'var(--bg-card)', border: '0.5px solid var(--border-200)',
          borderRadius: 10, fontSize: 13,
        }}>
          📊 Ninguna de tus viviendas tiene aún 2 o más casos. Buena señal.
        </div>
      ) : (
        <div style={{
          background: 'var(--bg-card)', border: '0.5px solid var(--border-200)',
          borderRadius: 10, overflow: 'hidden',
        }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: 'var(--bg-muted)' }}>
                <th style={thStyle}>Vivienda</th>
                <th style={thStyle}>Proyecto</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Casos</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Abiertos</th>
                <th style={thStyle}>Partidas</th>
                <th style={thStyle}>Última visita</th>
              </tr>
            </thead>
            <tbody>
              {ranking.map(v => {
                const peligro = v.casos.length >= 3;
                return (
                  <tr key={v.id} style={{
                    borderTop: '0.5px solid var(--border-hairline)',
                    background: peligro ? 'rgba(220,38,38,0.04)' : 'transparent',
                  }}>
                    <td style={tdStyle}>
                      <strong>{v.codigo}</strong>
                      {v.direccion && <div style={metaStyle}>{v.direccion}</div>}
                    </td>
                    <td style={{ ...tdStyle, fontSize: 12, color: 'var(--text-muted)' }}>{v.proyecto || '—'}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>
                      <span style={{
                        padding: '2px 10px', borderRadius: 12,
                        background: peligro ? 'rgba(220,38,38,0.15)' : 'rgba(245,158,11,0.12)',
                        color: peligro ? '#dc2626' : '#b45309',
                        fontWeight: 700, fontSize: 12.5,
                      }}>
                        {v.casos.length}
                      </span>
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 600, color: v.abiertos > 0 ? 'var(--vera-orange)' : 'var(--text-muted)' }}>
                      {v.abiertos}
                    </td>
                    <td style={{ ...tdStyle, fontSize: 12 }}>{v.partidas.length ? v.partidas.join(', ') : '—'}</td>
                    <td style={{ ...tdStyle, fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      {v.ultimaVisita ? new Date(v.ultimaVisita).toLocaleDateString('es-CL', { day:'2-digit', month:'short', year:'2-digit' }) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const thStyle = {
  textAlign: 'left',
  padding: '10px 12px',
  fontSize: 10.5,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  color: 'var(--text-muted)',
  borderBottom: '0.5px solid var(--border-200)',
};
const tdStyle = {
  padding: '10px 12px',
  color: 'var(--text-soft)',
  verticalAlign: 'top',
};
const metaStyle = {
  fontSize: 11.5,
  color: 'var(--text-muted)',
  marginTop: 2,
};
