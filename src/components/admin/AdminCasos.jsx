import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { runQuery } from '../../lib/supabaseQuery';
import { ESTADOS_CERRADOS } from '../../lib/casos';
import './admin.css';
import './AdminCasos.css';

const SLA_HORAS = 48;

const PRIORIDADES = ['Crítica', 'Alta', 'Media', 'Baja'];

const ESTADO_COLORES = {
  'Abierta':                 'abierto',
  'Asignada':                'asignado',
  'Visita programada':       'visita',
  'Visita en curso':         'visita',
  'En diagnóstico':          'diagnostico',
  'OT emitida':              'diagnostico',
  'En ejecución':            'ejecucion',
  'Reparación en ejecución': 'ejecucion',
  'Evaluación':              'evaluacion',
  'QC pendiente':            'evaluacion',
  'QC rechazado':            'rechazado',
  'En revisión':             'revision',
  'Entrega pendiente':       'revision',
  'No aplica en terreno':    'rechazado',
  'Resuelta':                'cerrado',
  'Cerrada':                 'cerrado',
  'Rechazada':               'rechazado',
};

function csvEscape(v) {
  const s = String(v ?? '');
  return s.includes(',') || s.includes('"') || s.includes('\n')
    ? `"${s.replace(/"/g, '""')}"` : s;
}

function diasDesde(fechaISO) {
  if (!fechaISO) return null;
  return Math.floor((Date.now() - new Date(fechaISO).getTime()) / 86400000);
}

function formatFecha(fechaISO) {
  if (!fechaISO) return '—';
  return new Date(fechaISO).toLocaleDateString('es-CL', {
    day: 'numeric', month: 'short', year: '2-digit',
  });
}

// Carga con fallback casos_postventa → solicitudes.
// Bug histórico: el SELECT pedía la columna `titulo` que NO existe en
// casos_postventa (solo en solicitudes legacy). Eso hacía que el query
// fallara con error 400, caía al fallback de solicitudes (que hoy está
// vacío en producción) y mostraba 0 casos. Fix: usar SEL específico por
// tabla y construir el "título" en cliente para casos_postventa con
// folio + especialidad + recinto (mismo patrón que el supervisor en
// MisCasos.jsx).
async function cargarCasos() {
  const SEL_CP = `id, estado, prioridad, fecha_ingreso,
    folio, especialidad, recinto_afectado, descripcion_problema,
    vivienda_id, especialista_asignado,
    propietario:propietarios(nombre_completo),
    vivienda:viviendas(id, codigo_vivienda, proyecto_edificio, inmobiliaria_id)`;

  try {
    const { data, error } = await supabase
      .from('casos_postventa')
      .select(SEL_CP)
      .order('fecha_ingreso', { ascending: false });
    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map(c => ({
        ...c,
        // Construimos un título legible para mostrar en la lista y CSV.
        titulo: c.folio
          ? `${c.folio}${c.especialidad ? ' — ' + c.especialidad : ''}${c.recinto_afectado ? ' · ' + c.recinto_afectado : ''}`
          : (c.descripcion_problema?.slice(0, 60) ?? 'Sin título'),
      }));
    }
  } catch (_) {}

  // Fallback: solicitudes (legacy — esa tabla sí tiene `titulo`).
  const SEL_SOL = `id, estado, prioridad, fecha_ingreso, titulo,
    vivienda_id, especialista_asignado,
    propietario:propietarios(nombre_completo),
    vivienda:viviendas(id, codigo_vivienda, proyecto_edificio, inmobiliaria_id)`;
  try {
    const { data, error } = await supabase
      .from('solicitudes')
      .select(SEL_SOL)
      .order('fecha_ingreso', { ascending: false });
    if (!error && Array.isArray(data)) return data;
  } catch (_) {}

  return [];
}

function exportarCasos(casos, inmsMap) {
  if (!casos.length) return;
  const rows = [
    ['inmobiliaria', 'vivienda', 'proyecto', 'propietario', 'titulo',
     'estado', 'prioridad', 'fecha_ingreso', 'dias_abierto', 'ejecutivo'],
    ...casos.map(c => {
      const inm = inmsMap[c.vivienda?.inmobiliaria_id] || '';
      const dias = !ESTADOS_CERRADOS.includes(c.estado) ? (diasDesde(c.fecha_ingreso) ?? '') : '';
      return [
        inm,
        c.vivienda?.codigo_vivienda   ?? '',
        c.vivienda?.proyecto_edificio ?? '',
        c.propietario?.nombre_completo ?? '',
        c.titulo                       ?? '',
        c.estado                       ?? '',
        c.prioridad                    ?? '',
        c.fecha_ingreso                ?? '',
        dias,
        c.especialista_asignado        ?? '',
      ];
    }),
  ];
  const csv  = rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `casos_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function AdminCasos() {
  const [casos,    setCasos]    = useState([]);
  const [inms,     setInms]     = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState(null);

  // Filtros
  const [tab,        setTab]        = useState('Abiertos'); // Todos | Abiertos | Cerrados
  const [inmFiltro,  setInmFiltro]  = useState('');
  const [prioFiltro, setPrioFiltro] = useState('');
  const [busqueda,   setBusqueda]   = useState('');

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [casosData, inmsData] = await Promise.all([
        cargarCasos(),
        runQuery('admin-casos-inms', supabase
          .from('inmobiliarias')
          .select('id, nombre_empresa')
          .eq('activo', true)
          .order('nombre_empresa')
        ),
      ]);
      setCasos(casosData || []);
      setInms(inmsData  || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const inmsMap = useMemo(() =>
    Object.fromEntries((inms || []).map(i => [i.id, i.nombre_empresa]))
  , [inms]);

  // Conteos para tabs
  const totalAbiertos = useMemo(() =>
    casos.filter(c => !ESTADOS_CERRADOS.includes(c.estado)).length
  , [casos]);
  const totalCerrados = useMemo(() =>
    casos.filter(c => ESTADOS_CERRADOS.includes(c.estado)).length
  , [casos]);

  const filtrados = useMemo(() => {
    let list = casos;

    // Tab
    if (tab === 'Abiertos')  list = list.filter(c => !ESTADOS_CERRADOS.includes(c.estado));
    if (tab === 'Cerrados')  list = list.filter(c =>  ESTADOS_CERRADOS.includes(c.estado));

    // Inmobiliaria
    if (inmFiltro)  list = list.filter(c => c.vivienda?.inmobiliaria_id === inmFiltro);

    // Prioridad
    if (prioFiltro) list = list.filter(c => c.prioridad === prioFiltro);

    // Búsqueda
    if (busqueda.trim()) {
      const q = busqueda.toLowerCase();
      list = list.filter(c =>
        c.titulo?.toLowerCase().includes(q) ||
        c.estado?.toLowerCase().includes(q) ||
        c.vivienda?.codigo_vivienda?.toLowerCase().includes(q) ||
        c.vivienda?.proyecto_edificio?.toLowerCase().includes(q) ||
        c.propietario?.nombre_completo?.toLowerCase().includes(q) ||
        c.especialista_asignado?.toLowerCase().includes(q) ||
        inmsMap[c.vivienda?.inmobiliaria_id]?.toLowerCase().includes(q)
      );
    }

    return list;
  }, [casos, tab, inmFiltro, prioFiltro, busqueda, inmsMap]);

  const ahora = Date.now();

  return (
    <div>
      {/* ── Toolbar ── */}
      <div className="adm-toolbar">
        <div className="adm-toolbar-left">
          {/* Tabs */}
          <div className="adm-tabs">
            {[
              { id: 'Todos',    label: `Todos (${casos.length})` },
              { id: 'Abiertos', label: `Abiertos (${totalAbiertos})` },
              { id: 'Cerrados', label: `Cerrados (${totalCerrados})` },
            ].map(t => (
              <button key={t.id}
                className={`adm-tab${tab === t.id ? ' active' : ''}`}
                onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>

          {/* Filtro inmobiliaria */}
          <select
            className="adm-select"
            value={inmFiltro}
            onChange={e => setInmFiltro(e.target.value)}
          >
            <option value="">Todas las inmobiliarias</option>
            {inms.map(i => (
              <option key={i.id} value={i.id}>{i.nombre_empresa}</option>
            ))}
          </select>

          {/* Filtro prioridad */}
          <select
            className="adm-select"
            value={prioFiltro}
            onChange={e => setPrioFiltro(e.target.value)}
          >
            <option value="">Todas las prioridades</option>
            {PRIORIDADES.map(p => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>

          {/* Buscador */}
          <label className="adm-search">
            <span style={{ color: 'var(--ink-400)', fontSize: 13 }}>⌕</span>
            <input
              type="text"
              placeholder="Buscar caso, vivienda, propietario…"
              value={busqueda}
              onChange={e => setBusqueda(e.target.value)}
            />
          </label>
        </div>

        <div className="adm-toolbar-right">
          <button
            className="btn-secondary"
            onClick={() => exportarCasos(filtrados, inmsMap)}
            disabled={!filtrados.length}
            title={`Exportar ${filtrados.length} casos a CSV`}
          >
            ↓ Exportar{filtrados.length ? ` (${filtrados.length})` : ''}
          </button>
          <button type="button" className="btn-secondary" onClick={cargar}>↺ Actualizar</button>
        </div>
      </div>

      {error && (
        <div className="adm-error">
          ⚠ {error}
          <button type="button" onClick={() => { setError(null); cargar(); }}>Reintentar</button>
        </div>
      )}

      {loading ? (
        <div className="adm-loading">Cargando casos…</div>
      ) : filtrados.length === 0 ? (
        <div className="adm-empty">No hay casos con los filtros seleccionados.</div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Inmobiliaria</th>
                <th>Vivienda / Proyecto</th>
                <th>Propietario</th>
                <th>Título</th>
                <th>Estado</th>
                <th>Prioridad</th>
                <th>Ingreso</th>
                <th style={{ textAlign: 'right' }}>Días</th>
                <th>Ejecutivo</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map(c => {
                const cerrado   = ESTADOS_CERRADOS.includes(c.estado);
                const dias      = diasDesde(c.fecha_ingreso);
                const slaRojo   = !cerrado && dias != null && (Date.now() - new Date(c.fecha_ingreso).getTime()) / 3600000 > SLA_HORAS;
                const inmNombre = inmsMap[c.vivienda?.inmobiliaria_id] || <span className="cell-empty">—</span>;

                return (
                  <tr key={c.id}>
                    <td className="td-strong" style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {inmNombre}
                    </td>
                    <td>
                      <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text-strong)' }}>
                        {c.vivienda?.codigo_vivienda || <span className="cell-empty">—</span>}
                      </div>
                      {c.vivienda?.proyecto_edificio && (
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {c.vivienda.proyecto_edificio}
                        </div>
                      )}
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--text-soft)', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {c.propietario?.nombre_completo || <span className="cell-empty">—</span>}
                    </td>
                    <td style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5, color: 'var(--text-soft)' }}>
                      {c.titulo || <span className="cell-empty">Sin título</span>}
                    </td>
                    <td>
                      <span className={`casos-estado casos-estado--${ESTADO_COLORES[c.estado] || 'default'}`}>
                        {c.estado || '—'}
                      </span>
                    </td>
                    <td>
                      {c.prioridad ? (
                        <span className={`casos-prio casos-prio--${c.prioridad.toLowerCase().replace('í','i')}`}>
                          {c.prioridad}
                        </span>
                      ) : <span className="cell-empty">—</span>}
                    </td>
                    <td className="td-date">{formatFecha(c.fecha_ingreso)}</td>
                    <td className="td-num">
                      {dias != null ? (
                        <span className={slaRojo ? 'casos-dias-vencido' : ''}>
                          {cerrado ? <span style={{ color: 'var(--text-muted)' }}>{dias}d</span> : `${dias}d`}
                        </span>
                      ) : <span className="cell-empty">—</span>}
                    </td>
                    <td style={{ fontSize: 11.5, color: 'var(--text-muted)', maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {c.especialista_asignado || <span className="cell-empty">Sin asignar</span>}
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
