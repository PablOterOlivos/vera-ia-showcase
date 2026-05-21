import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { ESTADOS_CERRADOS } from '../../lib/casos';
import './GerenciaCasos.css';

const PERIODO_LABEL = { mes: 'Este mes', trim: 'Últimos 3 meses', anio: 'Últimos 12 meses' };
function inicioPeriodo(key) {
  const r = new Date();
  if (key === 'mes')  { r.setDate(1); r.setHours(0,0,0,0); return r; }
  if (key === 'trim') { r.setMonth(r.getMonth() - 2); r.setDate(1); r.setHours(0,0,0,0); return r; }
  if (key === 'anio') { r.setFullYear(r.getFullYear() - 1); r.setHours(0,0,0,0); return r; }
  return r;
}
function dias(a, b = new Date()) {
  if (!a) return null;
  return Math.floor((new Date(b) - new Date(a)) / 86400000);
}
function formatFecha(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: '2-digit' });
}
function formatFechaLarga(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' });
}

const PRIO_CLASS = {
  'Crítica': 'gc-prio--critica',
  'Alta':    'gc-prio--alta',
  'Media':   'gc-prio--media',
  'Baja':    'gc-prio--baja',
};

const HITOS = [
  { key: 'fecha_ingreso',           label: 'Reportado'   },
  { key: 'fecha_visita_tecnica',    label: 'Visita'      },
  { key: 'ot_fecha',                label: 'OT emitida'  },
  { key: 'fecha_inicio_reparacion', label: 'Reparación inicia' },
  { key: 'fecha_fin_reparacion',    label: 'Reparación termina' },
  { key: 'qc_fecha',                label: 'Control QC'  },
  { key: 'fecha_cierre',            label: 'Cerrado'     },
];

// CSV helper — escapa valores con comas/comillas/saltos de línea
function csvCell(v) {
  if (v == null) return '';
  const s = String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function descargarCSV(filas, headers, nombre = 'casos.csv') {
  const head = headers.map(h => csvCell(h.label)).join(',');
  const body = filas.map(r => headers.map(h => csvCell(typeof h.val === 'function' ? h.val(r) : r[h.key])).join(',')).join('\n');
  const blob = new Blob(['﻿' + head + '\n' + body], { type: 'text/csv;charset=utf-8' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// ── Modal de detalle ─────────────────────────────────────────────────────
function ModalDetalle({ caso, onClose }) {
  if (!caso) return null;

  const fechasOrdenadas = HITOS
    .map(h => ({ ...h, fecha: caso[h.key] }))
    .filter(h => h.fecha);

  return (
    <div className="gc-modal-overlay" onClick={onClose} role="dialog">
      <div className="gc-modal" onClick={e => e.stopPropagation()}>
        <div className="gc-modal-header">
          <div>
            <span className="gc-modal-folio">{caso.folio || '—'}</span>
            <span className={`gc-prio ${PRIO_CLASS[caso.prioridad] || ''}`}>{caso.prioridad}</span>
          </div>
          <button type="button" className="gc-modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>

        <div className="gc-modal-body">
          {/* Resumen */}
          <div className="gc-detalle-grid">
            <div><span className="gc-det-key">Vivienda</span><span className="gc-det-val">{caso.vivienda?.codigo_vivienda || '—'}{caso.vivienda?.proyecto_edificio ? ` · ${caso.vivienda.proyecto_edificio}` : ''}</span></div>
            <div><span className="gc-det-key">Propietario</span><span className="gc-det-val">{caso.propietario?.nombre_completo || '—'}</span></div>
            <div><span className="gc-det-key">Partida</span><span className="gc-det-val">{caso.partida || '—'}</span></div>
            <div><span className="gc-det-key">Estado</span><span className="gc-det-val">{caso.estado || '—'}</span></div>
            <div><span className="gc-det-key">Supervisor</span><span className="gc-det-val">{caso.especialista_asignado || '—'}</span></div>
            <div><span className="gc-det-key">Maestro</span><span className="gc-det-val">{caso.trabajador?.nombre || '—'}</span></div>
          </div>

          {/* Descripción */}
          {caso.descripcion_problema && (
            <div className="gc-section">
              <div className="gc-section-titulo">📝 Descripción del problema</div>
              <p className="gc-section-text">{caso.descripcion_problema}</p>
            </div>
          )}

          {/* Timeline de fechas */}
          <div className="gc-section">
            <div className="gc-section-titulo">📅 Línea de tiempo</div>
            <div className="gc-timeline">
              {fechasOrdenadas.length === 0 ? (
                <p className="gc-empty-text">Sin fechas registradas.</p>
              ) : (
                fechasOrdenadas.map((h, i) => (
                  <div key={h.key} className="gc-tl-row">
                    <div className="gc-tl-marker">
                      <div className="gc-tl-dot" />
                      {i < fechasOrdenadas.length - 1 && <div className="gc-tl-line" />}
                    </div>
                    <div className="gc-tl-content">
                      <span className="gc-tl-label">{h.label}</span>
                      <span className="gc-tl-fecha">{formatFechaLarga(h.fecha)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Evaluaciones */}
          <div className="gc-section">
            <div className="gc-section-titulo">⭐ Evaluaciones</div>
            <div className="gc-eval-grid">
              <div>
                <span className="gc-det-key">CSAT cliente</span>
                <span className="gc-det-val">{caso.csat != null ? `${caso.csat} / 5` : '—'}</span>
              </div>
              <div>
                <span className="gc-det-key">Eval. interna (supervisor)</span>
                <span className="gc-det-val">{caso.eval_supervisor_nota != null ? `${caso.eval_supervisor_nota} / 5` : '—'}</span>
              </div>
              <div>
                <span className="gc-det-key">Eval. supervisor a maestro</span>
                <span className="gc-det-val">{caso.eval_maestro_nota != null ? `${caso.eval_maestro_nota} / 5` : '—'}</span>
              </div>
              <div>
                <span className="gc-det-key">QC aprobado</span>
                <span className="gc-det-val">{caso.qc_aprobado === true ? 'Sí' : caso.qc_aprobado === false ? 'No' : '—'}</span>
              </div>
            </div>
          </div>

          {/* Cotización (Premium — visible solo si tiene info) */}
          {caso.cotizacion_aprobada && caso.cotizacion_costo_clp != null && (
            <div className="gc-section">
              <div className="gc-section-titulo">💰 Cotización</div>
              <div className="gc-eval-grid">
                <div>
                  <span className="gc-det-key">Estado</span>
                  <span className="gc-det-val">Aprobada</span>
                </div>
                <div>
                  <span className="gc-det-key">Costo aprobado</span>
                  <span className="gc-det-val gc-premium">${Math.round(caso.cotizacion_costo_clp).toLocaleString('es-CL')} CLP</span>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="gc-modal-footer">
          <button type="button" className="gc-btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}

export default function GerenciaCasos({ ejecutivo }) {
  const [casos,        setCasos]        = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [error,        setError]        = useState(null);
  const [periodo,      setPeriodo]      = useState('mes');
  const [actualizadoA, setActualizadoA] = useState(null);
  const [seleccionado, setSeleccionado] = useState(null);

  // Filtros
  const [fProyecto,  setFProyecto]  = useState('todos');
  const [fPartida,   setFPartida]   = useState('todas');
  const [fPrioridad, setFPrioridad] = useState('todas');
  const [fEstado,    setFEstado]    = useState('todos');
  const [busqueda,   setBusqueda]   = useState('');

  const cargar = useCallback(async () => {
    if (!ejecutivo?.inmobiliaria_id) return;
    setLoading(true); setError(null);
    try {
      const haceAnio = new Date(); haceAnio.setFullYear(haceAnio.getFullYear() - 1);
      const { data, error: err } = await supabase
        .from('casos_postventa')
        .select(`
          id, folio, estado, prioridad, partida, descripcion_problema,
          fecha_ingreso, fecha_visita_tecnica, ot_fecha, ot_numero,
          fecha_inicio_reparacion, fecha_fin_reparacion, qc_fecha, qc_aprobado,
          fecha_cierre, especialista_asignado,
          csat, eval_supervisor_nota, eval_maestro_nota,
          cotizacion_aprobada, cotizacion_costo_clp,
          trabajador:trabajadores(id, nombre, especialidad),
          propietario:propietarios(nombre_completo),
          vivienda:viviendas!inner(codigo_vivienda, proyecto_edificio, inmobiliaria_id)
        `)
        .eq('viviendas.inmobiliaria_id', ejecutivo.inmobiliaria_id)
        .gte('fecha_ingreso', haceAnio.toISOString())
        .order('fecha_ingreso', { ascending: false });
      if (err) throw err;
      setCasos(data ?? []);
      setActualizadoA(new Date());
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [ejecutivo?.inmobiliaria_id]);

  useEffect(() => { cargar(); }, [cargar]);

  // Listas únicas para los dropdowns
  const opciones = useMemo(() => {
    const proy = new Set(), part = new Set(), est = new Set();
    casos.forEach(c => {
      if (c.vivienda?.proyecto_edificio) proy.add(c.vivienda.proyecto_edificio);
      if (c.partida) part.add(c.partida);
      if (c.estado) est.add(c.estado);
    });
    return {
      proyectos: ['todos', ...[...proy].sort()],
      partidas:  ['todas', ...[...part].sort()],
      estados:   ['todos', 'abiertos_grupo', 'cerrados_grupo', ...[...est].sort()],
    };
  }, [casos]);

  // Filtrado
  const filtrados = useMemo(() => {
    const desde = inicioPeriodo(periodo);
    return casos.filter(c => {
      if (!c.fecha_ingreso || new Date(c.fecha_ingreso) < desde) return false;
      if (fProyecto  !== 'todos' && c.vivienda?.proyecto_edificio !== fProyecto) return false;
      if (fPartida   !== 'todas' && c.partida   !== fPartida)   return false;
      if (fPrioridad !== 'todas' && c.prioridad !== fPrioridad) return false;
      if (fEstado === 'abiertos_grupo' && ESTADOS_CERRADOS.includes(c.estado)) return false;
      if (fEstado === 'cerrados_grupo' && !ESTADOS_CERRADOS.includes(c.estado)) return false;
      if (fEstado !== 'todos' && fEstado !== 'abiertos_grupo' && fEstado !== 'cerrados_grupo' && c.estado !== fEstado) return false;
      if (busqueda.trim()) {
        const q = busqueda.toLowerCase();
        const haystack = [
          c.folio, c.vivienda?.codigo_vivienda, c.vivienda?.proyecto_edificio,
          c.propietario?.nombre_completo, c.especialista_asignado, c.partida,
        ].filter(Boolean).join(' ').toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [casos, periodo, fProyecto, fPartida, fPrioridad, fEstado, busqueda]);

  // KPIs se calculan sobre el universo del periodo (con proyecto/partida/búsqueda
  // aplicados, pero IGNORANDO estado y prioridad). Así las cards muestran totales
  // estables y al click filtran la tabla — patrón de mini-dashboard.
  const universoKpi = useMemo(() => {
    const desde = inicioPeriodo(periodo);
    return casos.filter(c => {
      if (!c.fecha_ingreso || new Date(c.fecha_ingreso) < desde) return false;
      if (fProyecto !== 'todos' && c.vivienda?.proyecto_edificio !== fProyecto) return false;
      if (fPartida  !== 'todas' && c.partida !== fPartida) return false;
      if (busqueda.trim()) {
        const q = busqueda.toLowerCase();
        const haystack = [
          c.folio, c.vivienda?.codigo_vivienda, c.vivienda?.proyecto_edificio,
          c.propietario?.nombre_completo, c.especialista_asignado, c.partida,
        ].filter(Boolean).join(' ').toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [casos, periodo, fProyecto, fPartida, busqueda]);

  const kpis = useMemo(() => {
    const cerrados = universoKpi.filter(c => ESTADOS_CERRADOS.includes(c.estado));
    const abiertos = universoKpi.filter(c => !ESTADOS_CERRADOS.includes(c.estado));
    const criticos = abiertos.filter(c => c.prioridad === 'Crítica');
    return {
      total:    universoKpi.length,
      abiertos: abiertos.length,
      cerrados: cerrados.length,
      criticos: criticos.length,
    };
  }, [universoKpi]);

  function exportar() {
    const headers = [
      { label: 'Folio',       val: c => c.folio },
      { label: 'Fecha ingreso', val: c => c.fecha_ingreso ? new Date(c.fecha_ingreso).toISOString().slice(0, 10) : '' },
      { label: 'Vivienda',    val: c => c.vivienda?.codigo_vivienda },
      { label: 'Proyecto',    val: c => c.vivienda?.proyecto_edificio },
      { label: 'Propietario', val: c => c.propietario?.nombre_completo },
      { label: 'Partida',     val: c => c.partida },
      { label: 'Prioridad',   val: c => c.prioridad },
      { label: 'Estado',      val: c => c.estado },
      { label: 'Días',        val: c => dias(c.fecha_ingreso, c.fecha_cierre || new Date()) },
      { label: 'Supervisor',  val: c => c.especialista_asignado },
      { label: 'Maestro',     val: c => c.trabajador?.nombre },
      { label: 'CSAT',        val: c => c.csat ?? '' },
      { label: 'Fecha cierre', val: c => c.fecha_cierre ? new Date(c.fecha_cierre).toISOString().slice(0, 10) : '' },
    ];
    const ts = new Date().toISOString().slice(0, 10);
    descargarCSV(filtrados, headers, `casos_${ts}.csv`);
  }

  if (loading) return <div className="gc-loading">Cargando casos…</div>;
  if (error)   return <div className="gc-error">⚠ {error} <button type="button" onClick={cargar} style={{marginLeft:8}}>Reintentar</button></div>;

  return (
    <div className="gc-root">
      {/* ── Saludo ── */}
      <div className="gc-saludo">
        <h2 className="gc-saludo-titulo">Casos</h2>
        <p className="gc-saludo-sub">
          {ejecutivo?.inmobiliaria?.nombre_empresa || 'Tu inmobiliaria'}
          {' · vista gerencial · solo lectura'}
        </p>
      </div>

      {/* ── Toolbar: periodo + refresh + exportar ── */}
      <div className="gc-toolbar">
        <div className="gc-periodo">
          {Object.entries(PERIODO_LABEL).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`gc-periodo-btn${periodo === key ? ' active' : ''}`}
              onClick={() => setPeriodo(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="gc-toolbar-right">
          {actualizadoA && (
            <span className="gc-actualizado">
              {actualizadoA.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button
            type="button"
            className="gc-btn-refresh"
            onClick={cargar}
            disabled={loading}
            title="Recargar"
            aria-label="Recargar"
          >↺</button>
          <button
            type="button"
            className="gc-btn-export"
            onClick={exportar}
            disabled={filtrados.length === 0}
            title="Exportar a CSV"
          >
            ⬇ Exportar CSV
          </button>
        </div>
      </div>

      {/* ── KPIs como filtros ── */}
      {(() => {
        // Identificamos cuál card está activa según el estado actual de los
        // filtros: si pri=Crítica + estado=abiertos → 'criticos'; si solo
        // estado='cerrados_grupo' → 'cerrados'; si solo estado='abiertos_grupo'
        // → 'abiertos'; sino → 'total'.
        const kpiActivo = (fPrioridad === 'Crítica' && fEstado === 'abiertos_grupo')
          ? 'criticos'
          : fEstado === 'cerrados_grupo' && fPrioridad === 'todas' ? 'cerrados'
          : fEstado === 'abiertos_grupo' && fPrioridad === 'todas' ? 'abiertos'
          : (fEstado === 'todos' && fPrioridad === 'todas') ? 'total'
          : null;
        const setFiltroKpi = (key) => {
          if (key === 'total')    { setFEstado('todos');           setFPrioridad('todas'); }
          if (key === 'abiertos') { setFEstado('abiertos_grupo');  setFPrioridad('todas'); }
          if (key === 'cerrados') { setFEstado('cerrados_grupo');  setFPrioridad('todas'); }
          if (key === 'criticos') { setFEstado('abiertos_grupo');  setFPrioridad('Crítica'); }
        };
        return (
          <div className="gc-kpis">
            <button type="button" className={`gc-kpi gc-kpi--btn${kpiActivo === 'total' ? ' gc-kpi--on' : ''}`} onClick={() => setFiltroKpi('total')}>
              <span className="gc-kpi-val">{kpis.total}</span>
              <span className="gc-kpi-lbl">Total</span>
            </button>
            <button type="button" className={`gc-kpi gc-kpi--btn${kpiActivo === 'abiertos' ? ' gc-kpi--on' : ''}`} onClick={() => setFiltroKpi('abiertos')}>
              <span className="gc-kpi-val">{kpis.abiertos}</span>
              <span className="gc-kpi-lbl">Abiertos</span>
            </button>
            <button type="button" className={`gc-kpi gc-kpi--btn gc-kpi--ok${kpiActivo === 'cerrados' ? ' gc-kpi--on' : ''}`} onClick={() => setFiltroKpi('cerrados')}>
              <span className="gc-kpi-val">{kpis.cerrados}</span>
              <span className="gc-kpi-lbl">Cerrados</span>
            </button>
            <button type="button" className={`gc-kpi gc-kpi--btn${kpis.criticos > 0 ? ' gc-kpi--warn' : ''}${kpiActivo === 'criticos' ? ' gc-kpi--on' : ''}`} onClick={() => setFiltroKpi('criticos')} disabled={kpis.criticos === 0}>
              <span className="gc-kpi-val">{kpis.criticos}</span>
              <span className="gc-kpi-lbl">Críticos</span>
            </button>
          </div>
        );
      })()}

      {/* ── Filtros ── */}
      <div className="gc-filtros">
        <select className="gc-select" value={fProyecto} onChange={e => setFProyecto(e.target.value)} aria-label="Proyecto">
          {opciones.proyectos.map(p => (
            <option key={p} value={p}>{p === 'todos' ? 'Todos los proyectos' : p}</option>
          ))}
        </select>
        <select className="gc-select" value={fPartida} onChange={e => setFPartida(e.target.value)} aria-label="Partida">
          {opciones.partidas.map(p => (
            <option key={p} value={p}>{p === 'todas' ? 'Todas las partidas' : p}</option>
          ))}
        </select>
        <select className="gc-select" value={fPrioridad} onChange={e => setFPrioridad(e.target.value)} aria-label="Prioridad">
          {['todas', 'Crítica', 'Alta', 'Media', 'Baja'].map(p => (
            <option key={p} value={p}>{p === 'todas' ? 'Todas las prioridades' : p}</option>
          ))}
        </select>
        <select className="gc-select" value={fEstado} onChange={e => setFEstado(e.target.value)} aria-label="Estado">
          <option value="todos">Todos los estados</option>
          <option value="abiertos_grupo">— Solo abiertos</option>
          <option value="cerrados_grupo">— Solo cerrados</option>
          {opciones.estados.filter(e => !['todos', 'abiertos_grupo', 'cerrados_grupo'].includes(e)).map(e => (
            <option key={e} value={e}>{e}</option>
          ))}
        </select>
        <input
          type="search"
          className="gc-search"
          placeholder="Buscar folio, vivienda, propietario…"
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
        />
      </div>

      {/* ── Tabla ── */}
      <div className="gc-tabla-wrap">
        {filtrados.length === 0 ? (
          <div className="gc-empty">
            <div className="gc-empty-icon">📋</div>
            <div className="gc-empty-titulo">Sin casos para los filtros aplicados</div>
            <div className="gc-empty-sub">Ajustá los filtros o ampliá el periodo.</div>
          </div>
        ) : (
          <table className="gc-tabla">
            <thead>
              <tr>
                <th>Folio</th>
                <th>Ingreso</th>
                <th>Vivienda</th>
                <th>Propietario</th>
                <th>Partida</th>
                <th>Prioridad</th>
                <th>Estado</th>
                <th className="gc-num">Días</th>
                <th>Supervisor</th>
                <th>Maestro</th>
                <th className="gc-num">CSAT</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.slice(0, 200).map(c => {
                const cerrado = ESTADOS_CERRADOS.includes(c.estado);
                const d = dias(c.fecha_ingreso, c.fecha_cierre || new Date());
                return (
                  <tr key={c.id} onClick={() => setSeleccionado(c)} tabIndex={0} className="gc-row">
                    <td><span className="gc-folio">{c.folio || '—'}</span></td>
                    <td>{formatFecha(c.fecha_ingreso)}</td>
                    <td>{c.vivienda?.codigo_vivienda || '—'}</td>
                    <td>{c.propietario?.nombre_completo || '—'}</td>
                    <td>{c.partida || '—'}</td>
                    <td>
                      {c.prioridad && (
                        <span className={`gc-prio ${PRIO_CLASS[c.prioridad] || ''}`}>{c.prioridad}</span>
                      )}
                    </td>
                    <td>{c.estado || '—'}</td>
                    <td className="gc-num">{d != null ? d : '—'}</td>
                    <td>{c.especialista_asignado || '—'}</td>
                    <td>{c.trabajador?.nombre || '—'}</td>
                    <td className="gc-num">{c.csat != null ? c.csat : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {filtrados.length > 200 && (
          <div className="gc-tabla-foot">
            Mostrando los primeros 200 de {filtrados.length} — usa los filtros o exportá a CSV para ver todo.
          </div>
        )}
      </div>

      {/* ── Modal de detalle ── */}
      {seleccionado && <ModalDetalle caso={seleccionado} onClose={() => setSeleccionado(null)} />}
    </div>
  );
}
