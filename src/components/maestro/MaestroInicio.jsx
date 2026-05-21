import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { OTCard } from './MisOTs';
import './MaestroInicio.css';

// Categorías del flujo del maestro:
// - Activas:  lo que tiene que actuar (OT emitida, en ejecución, QC rechazado).
// - En QC:    lo que ya entregó y espera supervisor/cliente.
// - Cerradas: lo terminado (resuelta/cerrada/evaluación).
const ESTADOS_ACTIVAS  = ['OT emitida', 'En ejecución', 'Reparación en ejecución', 'QC rechazado'];
const ESTADOS_QC       = ['QC pendiente', 'Entrega pendiente'];
const ESTADOS_CERRADAS = ['Resuelta', 'Cerrada', 'Evaluación', 'En revisión'];

const ESTADOS_TODOS = [...ESTADOS_ACTIVAS, ...ESTADOS_QC, ...ESTADOS_CERRADAS];

const SEL = `
  id, estado, ot_numero, ot_fecha, partida, validation_token,
  procedimiento_nombre, procedimiento_materiales, procedimiento_plazo_dias,
  avance_notas, avance_fecha, termino_reportado_en,
  observaciones_qc, qc_aprobado,
  vivienda:viviendas(codigo_vivienda, proyecto_edificio, direccion),
  propietario:propietarios(nombre_completo),
  supervisor:ejecutivos!supervisor_id(id, nombre)
`;

export default function MaestroInicio({ ejecutivo }) {
  const [ots,     setOts]     = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);
  const [filtro,  setFiltro]  = useState('activas');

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
        .select(SEL)
        .eq('trabajador_id', trabajadorId)
        .in('estado', ESTADOS_TODOS)
        .order('ot_fecha', { ascending: false });
      if (err) throw err;
      setOts(data ?? []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [ejecutivo]);

  useEffect(() => { cargar(); }, [cargar]);

  const handleUpdate = (casoId, payload) => {
    setOts(prev => prev.map(o => o.id === casoId ? { ...o, ...payload } : o));
  };

  const activas  = useMemo(() => ots.filter(o => ESTADOS_ACTIVAS.includes(o.estado)),  [ots]);
  const enQc     = useMemo(() => ots.filter(o => ESTADOS_QC.includes(o.estado)),       [ots]);
  const cerradas = useMemo(() => ots.filter(o => ESTADOS_CERRADAS.includes(o.estado)), [ots]);

  const lista = filtro === 'qc' ? enQc : filtro === 'cerradas' ? cerradas : activas;

  if (loading) return <div className="mi-loading">Cargando OTs…</div>;
  if (error)   return <div className="mi-error">⚠ {error} <button type="button" onClick={cargar} style={{marginLeft:8}}>Reintentar</button></div>;

  return (
    <div className="mi-root">
      {/* Mini-dashboard: 3 cards de counters como filtros (paridad supervisor) */}
      <div className="mi-dash">
        <button
          type="button"
          className={`mi-dash-card${filtro === 'activas' ? ' mi-dash-card--on' : ''}`}
          onClick={() => setFiltro('activas')}
        >
          <div className="mi-dash-num">{activas.length}</div>
          <div className="mi-dash-lbl">{activas.length === 1 ? 'Activa' : 'Activas'}</div>
        </button>
        <button
          type="button"
          className={`mi-dash-card${filtro === 'qc' ? ' mi-dash-card--on' : ''}${enQc.length === 0 ? ' mi-dash-card--off' : ''}`}
          onClick={() => setFiltro('qc')}
          disabled={enQc.length === 0}
        >
          <div className="mi-dash-num">{enQc.length}</div>
          <div className="mi-dash-lbl">En QC</div>
        </button>
        <button
          type="button"
          className={`mi-dash-card${filtro === 'cerradas' ? ' mi-dash-card--on' : ''}${cerradas.length === 0 ? ' mi-dash-card--off' : ''}`}
          onClick={() => setFiltro('cerradas')}
          disabled={cerradas.length === 0}
        >
          <div className="mi-dash-num">{cerradas.length}</div>
          <div className="mi-dash-lbl">Cerradas</div>
        </button>
      </div>

      {/* Lista filtrada */}
      {lista.length === 0 ? (
        <div className="mi-empty">
          <div className="mi-empty-icon">
            {filtro === 'activas' ? '🔧' : filtro === 'qc' ? '⏳' : '📂'}
          </div>
          <div className="mi-empty-titulo">
            {filtro === 'activas' && 'Sin OTs activas'}
            {filtro === 'qc'      && 'Nada en revisión'}
            {filtro === 'cerradas' && 'Sin OTs cerradas'}
          </div>
          <div className="mi-empty-sub">
            {filtro === 'activas' && 'Cuando el supervisor emita una OT para ti, aparecerá aquí.'}
            {filtro === 'qc'      && 'No tienes trabajos esperando revisión del supervisor.'}
            {filtro === 'cerradas' && 'Las OTs completadas aparecerán aquí.'}
          </div>
        </div>
      ) : (
        <div className="mi-list">
          {lista.map(o => (
            <OTCard key={o.id} caso={o} ejecutivo={ejecutivo} onUpdate={handleUpdate} />
          ))}
        </div>
      )}
    </div>
  );
}
