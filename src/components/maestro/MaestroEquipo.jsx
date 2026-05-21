import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import './MaestroEquipo.css';

const ESP_ICON = {
  'General':            '🔧',
  'Electricidad':       '⚡',
  'Gasfitería':         '🚿',
  'Pintura':            '🖌',
  'Carpintería':        '🪵',
  'Albañilería':        '🧱',
  'Climatización':      '❄️',
  'Impermeabilización': '💧',
  'Vidriería':          '🪟',
  'Jardinería':         '🌿',
};

function iniciales(nombre) {
  return (nombre ?? '?')
    .split(' ').map(s => s[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
}

export default function MaestroEquipo({ ejecutivo }) {
  const [supervisor, setSupervisor] = useState(null);
  const [colegas,    setColegas]    = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState(null);

  const cargar = useCallback(async () => {
    if (!ejecutivo) return;
    setLoading(true); setError(null);
    try {
      // 1. Encontrar el trabajador del maestro
      let trabajadorId = ejecutivo.trabajador_id ?? null;
      if (!trabajadorId) {
        const { data: trab } = await supabase
          .from('trabajadores')
          .select('id, supervisor_id')
          .ilike('nombre', ejecutivo.nombre)
          .limit(1)
          .single();
        trabajadorId = trab?.id ?? null;
      }
      if (!trabajadorId) { setSupervisor(null); setColegas([]); return; }

      // 2. Recuperar trabajador con supervisor_id
      const { data: trab } = await supabase
        .from('trabajadores')
        .select('id, supervisor_id')
        .eq('id', trabajadorId)
        .single();

      const supervisorId = trab?.supervisor_id ?? null;

      // 3. Cargar el supervisor (ejecutivo)
      if (supervisorId) {
        const { data: sup } = await supabase
          .from('ejecutivos')
          .select('id, nombre, email, telefono, especialidad')
          .eq('id', supervisorId)
          .single();
        setSupervisor(sup ?? null);

        // 4. Cargar colegas: otros trabajadores del mismo supervisor
        const { data: cols } = await supabase
          .from('trabajadores')
          .select('id, nombre, especialidad, telefono, activo')
          .eq('supervisor_id', supervisorId)
          .eq('activo', true)
          .neq('id', trabajadorId)
          .order('nombre');
        setColegas(cols ?? []);
      } else {
        setSupervisor(null);
        setColegas([]);
      }
    } catch (e) { setError(e.message); }
    finally     { setLoading(false); }
  }, [ejecutivo]);

  useEffect(() => { cargar(); }, [cargar]);

  if (loading) return <div className="me-loading">Cargando equipo…</div>;
  if (error)   return <div className="me-error">⚠ {error} <button type="button" onClick={cargar} style={{marginLeft:8}}>Reintentar</button></div>;

  return (
    <div className="me-root">
      {/* Mi supervisor (arriba, destacado) */}
      <section className="me-section">
        <div className="me-section-titulo">🧑‍💼 Mi supervisor</div>
        {!supervisor ? (
          <p className="me-empty">No tienes supervisor asignado todavía.</p>
        ) : (
          <div className="me-supervisor-card">
            <div className="me-sup-avatar">{iniciales(supervisor.nombre)}</div>
            <div className="me-sup-info">
              <div className="me-sup-nombre">{supervisor.nombre}</div>
              {supervisor.especialidad && (
                <div className="me-sup-esp">
                  {ESP_ICON[supervisor.especialidad] ?? '🔧'} {supervisor.especialidad}
                </div>
              )}
              <div className="me-sup-contactos">
                {supervisor.telefono && (
                  <a href={`tel:${supervisor.telefono}`} className="me-sup-link">
                    📞 {supervisor.telefono}
                  </a>
                )}
                {supervisor.email && (
                  <a href={`mailto:${supervisor.email}`} className="me-sup-link">
                    ✉ {supervisor.email}
                  </a>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Colegas (otros maestros bajo el mismo supervisor) */}
      <section className="me-section">
        <div className="me-section-titulo">👷 Colegas</div>
        {colegas.length === 0 ? (
          <p className="me-empty">
            {supervisor
              ? 'Eres el único maestro a cargo de este supervisor.'
              : 'No hay colegas para mostrar.'}
          </p>
        ) : (
          <div className="me-colegas-list">
            {colegas.map(c => (
              <div key={c.id} className="me-colega-card">
                <div className="me-col-avatar">{iniciales(c.nombre)}</div>
                <div className="me-col-info">
                  <div className="me-col-nombre">{c.nombre}</div>
                  <div className="me-col-esp">
                    {ESP_ICON[c.especialidad] ?? '🔧'} {c.especialidad}
                  </div>
                </div>
                {c.telefono && (
                  <a href={`tel:${c.telefono}`} className="me-col-tel" aria-label={`Llamar a ${c.nombre}`}>
                    📞
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
