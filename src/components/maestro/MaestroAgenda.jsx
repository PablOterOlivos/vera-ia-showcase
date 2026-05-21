import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import './MaestroAgenda.css';

const ESTADOS_VIGENTES = ['OT emitida', 'En ejecución', 'Reparación en ejecución', 'QC pendiente', 'QC rechazado', 'Entrega pendiente'];

function formatFechaCorta(d) {
  return d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', weekday: 'short' });
}
function formatHora(d) {
  return d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
}
function startOfDay(d) { const r = new Date(d); r.setHours(0,0,0,0); return r; }
function isHoy(d) { return startOfDay(d).getTime() === startOfDay(new Date()).getTime(); }
function isManana(d) {
  const m = new Date(); m.setDate(m.getDate() + 1);
  return startOfDay(d).getTime() === startOfDay(m).getTime();
}

function VisitaCard({ caso }) {
  const fecha = caso.fecha_visita_tecnica ? new Date(caso.fecha_visita_tecnica) : null;
  const cuando = !fecha ? '—'
    : isHoy(fecha)    ? 'Hoy'
    : isManana(fecha) ? 'Mañana'
    : formatFechaCorta(fecha);

  return (
    <div className="ma-visita-card">
      <div className="ma-visita-cuando">
        <span className={`ma-visita-dia${fecha && isHoy(fecha) ? ' ma-visita-dia--hoy' : ''}`}>
          {cuando}
        </span>
        {fecha && <span className="ma-visita-hora">{formatHora(fecha)}</span>}
      </div>
      <div className="ma-visita-info">
        <div className="ma-visita-ot">{caso.ot_numero || 'OT sin número'}</div>
        {caso.vivienda?.codigo_vivienda && (
          <div className="ma-visita-vivienda">
            🏠 {caso.vivienda.codigo_vivienda}
            {caso.vivienda.proyecto_edificio ? ` · ${caso.vivienda.proyecto_edificio}` : ''}
          </div>
        )}
        {caso.vivienda?.direccion && (
          <div className="ma-visita-dir">📍 {caso.vivienda.direccion}</div>
        )}
        {caso.propietario?.nombre_completo && (
          <div className="ma-visita-prop">👤 {caso.propietario.nombre_completo}</div>
        )}
      </div>
      <span className={`ma-visita-estado ma-visita-estado--${(caso.estado || '').toLowerCase().replace(/\s/g,'')}`}>
        {caso.estado}
      </span>
    </div>
  );
}

export default function MaestroAgenda({ ejecutivo }) {
  const [ots,     setOts]     = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  const cargar = useCallback(async () => {
    if (!ejecutivo) return;
    setLoading(true); setError(null);
    try {
      let trabajadorId = ejecutivo.trabajador_id ?? null;
      if (!trabajadorId) {
        const { data: trab } = await supabase
          .from('trabajadores')
          .select('id')
          .ilike('nombre', ejecutivo.nombre)
          .limit(1)
          .single();
        trabajadorId = trab?.id ?? null;
      }
      if (!trabajadorId) { setOts([]); return; }

      const { data, error: err } = await supabase
        .from('casos_postventa')
        .select(`
          id, estado, ot_numero, fecha_visita_tecnica,
          vivienda:viviendas(codigo_vivienda, proyecto_edificio, direccion),
          propietario:propietarios(nombre_completo)
        `)
        .eq('trabajador_id', trabajadorId)
        .in('estado', ESTADOS_VIGENTES)
        .not('fecha_visita_tecnica', 'is', null)
        .order('fecha_visita_tecnica', { ascending: true });
      if (err) throw err;
      setOts(data ?? []);
    } catch (e) { setError(e.message); }
    finally     { setLoading(false); }
  }, [ejecutivo]);

  useEffect(() => { cargar(); }, [cargar]);

  const ahora = new Date();
  const proximas = useMemo(
    () => ots.filter(o => new Date(o.fecha_visita_tecnica) >= startOfDay(ahora)),
    [ots, ahora]
  );
  const pasadas = useMemo(
    () => ots.filter(o => new Date(o.fecha_visita_tecnica) < startOfDay(ahora))
             .sort((a, b) => new Date(b.fecha_visita_tecnica) - new Date(a.fecha_visita_tecnica)),
    [ots, ahora]
  );

  if (loading) return <div className="ma-loading">Cargando agenda…</div>;
  if (error)   return <div className="ma-error">⚠ {error} <button type="button" onClick={cargar} style={{marginLeft:8}}>Reintentar</button></div>;

  return (
    <div className="ma-root">
      <section className="ma-section">
        <div className="ma-section-titulo">📅 Próximas visitas</div>
        {proximas.length === 0 ? (
          <p className="ma-empty">Sin visitas programadas.</p>
        ) : (
          <div className="ma-list">
            {proximas.map(o => <VisitaCard key={o.id} caso={o} />)}
          </div>
        )}
      </section>

      {pasadas.length > 0 && (
        <section className="ma-section">
          <div className="ma-section-titulo">📂 Visitas anteriores</div>
          <div className="ma-list ma-list--past">
            {pasadas.map(o => <VisitaCard key={o.id} caso={o} />)}
          </div>
        </section>
      )}
    </div>
  );
}
