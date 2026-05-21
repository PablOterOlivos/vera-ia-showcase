import React, { useState, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { buscarProcedimientos, COMPLEJIDAD_COLOR } from '../../lib/procedimientos';
import './ProcedimientoSelector.css';

/* ── Sub-componente: tarjeta de un procedimiento ─────────────────────────── */
function ProcCard({ proc, seleccionado, onSelect }) {
  const [expanded, setExpanded] = useState(false);
  const color = COMPLEJIDAD_COLOR[proc.complejidad] || '#6b7280';

  return (
    <div
      className={`ps-proc-card${seleccionado ? ' ps-proc-card--sel' : ''}`}
      onClick={() => onSelect(proc)}
    >
      <div className="ps-proc-top">
        <div className="ps-proc-nombre">{proc.nombre}</div>
        <div className="ps-proc-badges">
          <span className="ps-complejidad" style={{ color, borderColor: color + '55', background: color + '11' }}>
            {proc.complejidad}
          </span>
          <span className="ps-plazo">⏱ {proc.plazo_dias}d</span>
          <span className="ps-horas">👷 {proc.mano_obra_hrs}h</span>
        </div>
      </div>

      <button
        className="ps-proc-toggle"
        onClick={e => { e.stopPropagation(); setExpanded(x => !x); }}
        type="button"
      >
        {expanded ? 'Ocultar materiales ▲' : 'Ver materiales ▼'}
      </button>

      {expanded && (
        <ul className="ps-materiales">
          {proc.materiales.map((m, i) => (
            <li key={i} className="ps-material-item">
              <span className="ps-material-dot" />
              {m}
            </li>
          ))}
        </ul>
      )}

      {seleccionado && (
        <div className="ps-proc-check">✓ Seleccionado</div>
      )}
    </div>
  );
}

/* ── Formulario ad hoc ────────────────────────────────────────────────────── */
function FormAdHoc({ partida, onGuardar, guardando }) {
  const [nombre,     setNombre]     = useState('');
  const [materiales, setMateriales] = useState('');
  const [plazo,      setPlazo]      = useState('');

  function handleSubmit(e) {
    e.preventDefault();
    if (!nombre.trim()) return;
    onGuardar({
      id: 'adhoc',
      partida:        partida || 'Sin partida',
      nombre:         nombre.trim(),
      materiales:     materiales.split('\n').map(s => s.trim()).filter(Boolean),
      mano_obra_hrs:  null,
      plazo_dias:     plazo ? parseInt(plazo, 10) : null,
      complejidad:    'Ad hoc',
    });
  }

  return (
    <form className="ps-adhoc-form" onSubmit={handleSubmit}>
      <div className="ps-field">
        <label className="ps-field-label">Nombre del procedimiento *</label>
        <input
          className="ps-field-input"
          type="text"
          placeholder="Ej: Reparación de revoque exterior…"
          value={nombre}
          onChange={e => setNombre(e.target.value)}
          required
        />
      </div>
      <div className="ps-field">
        <label className="ps-field-label">Materiales (uno por línea)</label>
        <textarea
          className="ps-field-textarea"
          placeholder="Mortero de reparación&#10;Malla de fibra de vidrio&#10;…"
          rows={4}
          value={materiales}
          onChange={e => setMateriales(e.target.value)}
        />
      </div>
      <div className="ps-field ps-field--sm">
        <label className="ps-field-label">Plazo estimado (días)</label>
        <input
          className="ps-field-input"
          type="number"
          min="1"
          max="90"
          placeholder="5"
          value={plazo}
          onChange={e => setPlazo(e.target.value)}
        />
      </div>
      <button className="ps-btn-guardar" type="submit" disabled={!nombre.trim() || guardando}>
        {guardando ? 'Guardando…' : '✓ Guardar procedimiento ad hoc'}
      </button>
    </form>
  );
}

/* ── Componente principal ─────────────────────────────────────────────────── */
export default function ProcedimientoSelector({ caso, onGuardado }) {
  const [busqueda,   setBusqueda]   = useState('');
  const [modo,       setModo]       = useState('catalogo');   // 'catalogo' | 'adhoc'
  const [seleccion,  setSeleccion]  = useState(null);
  const [guardando,  setGuardando]  = useState(false);
  const [guardado,   setGuardado]   = useState(false);
  const [error,      setError]      = useState(null);

  const yaDefinido = caso.procedimiento_nombre;

  const resultados = useMemo(
    () => buscarProcedimientos(busqueda, caso.partida),
    [busqueda, caso.partida]
  );

  async function guardar(proc) {
    setGuardando(true);
    setError(null);
    const payload = {
      procedimiento_nombre:     proc.nombre,
      procedimiento_materiales: proc.materiales.join(' · '),
      procedimiento_plazo_dias: proc.plazo_dias ?? null,
    };
    try {
      const { error: err } = await supabase
        .from('casos_postventa')
        .update(payload)
        .eq('id', caso.id);
      if (err) throw err;
      setGuardado(true);
      onGuardado?.(payload);
    } catch (e) {
      setError(e.message ?? 'Error al guardar');
    } finally {
      setGuardando(false);
    }
  }

  async function limpiar() {
    setGuardando(true);
    try {
      await supabase
        .from('casos_postventa')
        .update({ procedimiento_nombre: null, procedimiento_materiales: null, procedimiento_plazo_dias: null })
        .eq('id', caso.id);
      setSeleccion(null);
      setGuardado(false);
      onGuardado?.({ procedimiento_nombre: null, procedimiento_materiales: null, procedimiento_plazo_dias: null });
    } catch (_) {}
    setGuardando(false);
  }

  /* ── Si ya hay procedimiento guardado ── */
  if (yaDefinido && !guardado) {
    return (
      <div className="ps-wrap">
        <div className="ps-label">🔧 Procedimiento de reparación</div>
        <div className="ps-ya-definido">
          <div className="ps-ya-nombre">{caso.procedimiento_nombre}</div>
          {caso.procedimiento_materiales && (
            <div className="ps-ya-materiales">{caso.procedimiento_materiales}</div>
          )}
          {caso.procedimiento_plazo_dias && (
            <span className="ps-ya-plazo">⏱ {caso.procedimiento_plazo_dias} días</span>
          )}
          <button type="button" className="ps-btn-cambiar" onClick={limpiar} disabled={guardando}>
            {guardando ? '…' : '↺ Cambiar'}
          </button>
        </div>
      </div>
    );
  }

  /* ── Confirmación tras guardar ── */
  if (guardado) {
    return (
      <div className="ps-wrap">
        <div className="ps-label">🔧 Procedimiento de reparación</div>
        <div className="ps-guardado-ok">
          <span className="ps-guardado-icon">✓</span>
          <div>
            <div className="ps-guardado-nombre">{seleccion?.nombre ?? caso.procedimiento_nombre}</div>
            {seleccion?.plazo_dias && (
              <div className="ps-guardado-sub">⏱ {seleccion.plazo_dias} días · 👷 {seleccion.mano_obra_hrs ?? '—'} h</div>
            )}
          </div>
          <button type="button" className="ps-btn-cambiar" onClick={limpiar} disabled={guardando}>↺ Cambiar</button>
        </div>
        {error && <p className="ps-error">{error}</p>}
      </div>
    );
  }

  /* ── Selector principal ── */
  return (
    <div className="ps-wrap">
      <div className="ps-label">🔧 Procedimiento de reparación</div>

      {/* Tabs modo */}
      <div className="ps-modo-tabs">
        <button
          className={`ps-modo-tab${modo === 'catalogo' ? ' active' : ''}`}
          onClick={() => setModo('catalogo')}
          type="button"
        >
          📋 Catálogo
        </button>
        <button
          className={`ps-modo-tab${modo === 'adhoc' ? ' active' : ''}`}
          onClick={() => setModo('adhoc')}
          type="button"
        >
          ✏️ Ad hoc
        </button>
      </div>

      {modo === 'catalogo' && (
        <>
          {/* Buscador */}
          <div className="ps-search-wrap">
            <span className="ps-search-icon">⌕</span>
            <input
              className="ps-search-input"
              type="text"
              placeholder={`Buscar en ${caso.partida ?? 'catálogo'}…`}
              value={busqueda}
              onChange={e => setBusqueda(e.target.value)}
            />
            {busqueda && (
              <button type="button" className="ps-search-clear" onClick={() => setBusqueda('')} type="button">✕</button>
            )}
          </div>

          {/* Partida hint */}
          {caso.partida && (
            <div className="ps-partida-hint">
              Mostrando procedimientos de <strong>{caso.partida}</strong>
              {busqueda && ` · "${busqueda}"`}
              {' '}({resultados.length})
            </div>
          )}

          {/* Lista */}
          <div className="ps-proc-list">
            {resultados.length === 0 ? (
              <div className="ps-empty">Sin resultados · prueba con otra búsqueda</div>
            ) : (
              resultados.map(proc => (
                <ProcCard
                  key={proc.id}
                  proc={proc}
                  seleccionado={seleccion?.id === proc.id}
                  onSelect={p => setSeleccion(prev => prev?.id === p.id ? null : p)}
                />
              ))
            )}
          </div>

          {/* Botón confirmar */}
          {seleccion && (
            <div className="ps-confirm-row">
              <button
                className="ps-btn-confirmar"
                onClick={() => guardar(seleccion)}
                disabled={guardando}
                type="button"
              >
                {guardando ? 'Guardando…' : `✓ Confirmar "${seleccion.nombre}"`}
              </button>
            </div>
          )}
        </>
      )}

      {modo === 'adhoc' && (
        <FormAdHoc
          partida={caso.partida}
          onGuardar={proc => { setSeleccion(proc); guardar(proc); }}
          guardando={guardando}
        />
      )}

      {error && <p className="ps-error">⚠ {error}</p>}
    </div>
  );
}
