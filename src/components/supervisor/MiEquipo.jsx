import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import './MiEquipo.css';

const ESPECIALIDADES = [
  'General',
  'Electricidad',
  'Gasfitería',
  'Pintura',
  'Carpintería',
  'Albañilería',
  'Climatización',
  'Impermeabilización',
  'Vidriería',
  'Jardinería',
];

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

const FORM_VACIO = { nombre: '', especialidad: 'General', telefono: '', notas: '' };

function FormTrabajador({ inicial, onGuardar, onCancelar, guardando }) {
  const [form, setForm] = useState(inicial ?? FORM_VACIO);
  const cambiar = (k, v) => setForm(f => ({ ...f, [k]: v }));

  return (
    <div className="sv-eq-form-overlay" onClick={e => e.target === e.currentTarget && onCancelar()}>
      <div className="sv-eq-form-panel">
        <div className="sv-eq-form-header">
          <h3 className="sv-eq-form-title">{inicial ? 'Editar trabajador' : 'Nuevo trabajador'}</h3>
          <button type="button" className="sv-eq-form-close" onClick={onCancelar}>✕</button>
        </div>

        <div className="sv-eq-form-body">
          <label className="sv-eq-label">
            Nombre completo *
            <input
              className="sv-eq-input"
              value={form.nombre}
              onChange={e => cambiar('nombre', e.target.value)}
              placeholder="Ej: Juan Pérez"
              autoFocus
            />
          </label>

          <label className="sv-eq-label">
            Especialidad
            <select
              className="sv-eq-input"
              value={form.especialidad}
              onChange={e => cambiar('especialidad', e.target.value)}
            >
              {ESPECIALIDADES.map(e => (
                <option key={e} value={e}>{ESP_ICON[e]} {e}</option>
              ))}
            </select>
          </label>

          <label className="sv-eq-label">
            Teléfono
            <input
              className="sv-eq-input"
              value={form.telefono}
              onChange={e => cambiar('telefono', e.target.value)}
              placeholder="+56 9 1234 5678"
              type="tel"
            />
          </label>

          <label className="sv-eq-label">
            Notas
            <textarea
              className="sv-eq-input sv-eq-textarea"
              value={form.notas}
              onChange={e => cambiar('notas', e.target.value)}
              placeholder="Observaciones, horario, habilidades adicionales…"
              rows={3}
            />
          </label>
        </div>

        <div className="sv-eq-form-footer">
          <button type="button" className="sv-eq-btn-cancel" onClick={onCancelar} disabled={guardando}>
            Cancelar
          </button>
          <button
            className="sv-eq-btn-save"
            onClick={() => onGuardar(form)}
            disabled={!form.nombre.trim() || guardando}
          >
            {guardando ? 'Guardando…' : (inicial ? 'Guardar cambios' : 'Agregar')}
          </button>
        </div>
      </div>
    </div>
  );
}

function EstrellasMini({ nota }) {
  const entero = Math.round(nota);
  return (
    <span className="sv-eq-rating" title={`${nota}/5 promedio`}>
      {[1,2,3,4,5].map(n => (
        <span key={n} style={{ color: n <= entero ? '#f59e0b' : 'var(--border-200)', fontSize: 12 }}>★</span>
      ))}
      <span className="sv-eq-rating-val">{nota}</span>
    </span>
  );
}

function TrabajadorCard({ t, casosCount, evalProm, onEditar, onToggleActivo, onEliminar }) {
  const [expandido, setExpandido] = useState(false);
  const [confirmElim, setConfirmElim] = useState(false);

  return (
    <div className={`sv-eq-card${t.activo ? '' : ' sv-eq-card--inactivo'}`}>
      <div className="sv-eq-card-main" onClick={() => setExpandido(x => !x)}>
        {/* Avatar */}
        <div className={`sv-eq-avatar${t.activo ? '' : ' sv-eq-avatar--inactivo'}`}>
          {iniciales(t.nombre)}
        </div>

        {/* Info */}
        <div className="sv-eq-card-info">
          <span className="sv-eq-card-nombre">{t.nombre}</span>
          <div className="sv-eq-card-meta">
            <span className="sv-eq-esp-tag">
              {ESP_ICON[t.especialidad] ?? '🔧'} {t.especialidad}
            </span>
            {t.telefono && (
              <span className="sv-eq-tel">📞 {t.telefono}</span>
            )}
          </div>
        </div>

        {/* Estado + casos */}
        <div className="sv-eq-card-right">
          <span className={`sv-eq-badge${t.activo ? ' sv-eq-badge--activo' : ' sv-eq-badge--inactivo'}`}>
            {t.activo ? 'Activo' : 'Inactivo'}
          </span>
          {evalProm && (
            <EstrellasMini nota={evalProm.nota} />
          )}
          {casosCount > 0 && (
            <span className="sv-eq-casos-pill" title="Casos asignados actualmente">
              {casosCount} caso{casosCount !== 1 ? 's' : ''}
            </span>
          )}
          <span className="sv-eq-chevron">{expandido ? '▲' : '▼'}</span>
        </div>
      </div>

      {/* Detalle expandible */}
      {expandido && (
        <div className="sv-eq-card-detail">
          {evalProm && (
            <p className="sv-eq-notas">
              ⭐ Evaluación promedio: <strong>{evalProm.nota}/5</strong> · {evalProm.count} caso{evalProm.count !== 1 ? 's' : ''} evaluado{evalProm.count !== 1 ? 's' : ''}
            </p>
          )}
          {t.notas && (
            <p className="sv-eq-notas">📝 {t.notas}</p>
          )}
          <div className="sv-eq-card-actions">
            <button type="button" className="sv-eq-action-btn" onClick={() => onEditar(t)}>
              ✏️ Editar
            </button>
            <button
              className={`sv-eq-action-btn${t.activo ? ' sv-eq-action-btn--warn' : ' sv-eq-action-btn--ok'}`}
              onClick={() => onToggleActivo(t)}
            >
              {t.activo ? '⏸ Desactivar' : '▶ Activar'}
            </button>
            {!confirmElim ? (
              <button type="button" className="sv-eq-action-btn sv-eq-action-btn--danger" onClick={() => setConfirmElim(true)}>
                🗑 Eliminar
              </button>
            ) : (
              <div className="sv-eq-confirm">
                <span>¿Eliminar definitivamente?</span>
                <button type="button" className="sv-eq-confirm-si" onClick={() => onEliminar(t.id)}>Sí</button>
                <button type="button" className="sv-eq-confirm-no" onClick={() => setConfirmElim(false)}>No</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function MiEquipo({ ejecutivo }) {
  const supervisorId = ejecutivo?.id;
  const [trabajadores, setTrabajadores] = useState([]);
  const [casosCount, setCasosCount]     = useState({});
  const [evalProm,   setEvalProm]       = useState({});   // { trabajador_id: { nota, count } }
  const [cargando, setCargando]         = useState(true);
  const [filtro, setFiltro]             = useState('todos'); // todos | activos | inactivos
  const [busqueda, setBusqueda]         = useState('');
  const [formData, setFormData]         = useState(null);   // null | {} | {id,...}
  const [guardando, setGuardando]       = useState(false);
  const [error, setError]               = useState(null);

  const cargar = useCallback(async () => {
    if (!supervisorId) return;
    setCargando(true);
    setError(null);
    const { data, error: e } = await supabase
      .from('trabajadores')
      .select('*')
      .eq('supervisor_id', supervisorId)
      .order('activo', { ascending: false })
      .order('nombre');
    if (e) { setError(e.message); setCargando(false); return; }
    setTrabajadores(data ?? []);

    // Contar casos activos por trabajador
    if (data?.length) {
      const ids = data.map(t => t.id);
      const { data: casos } = await supabase
        .from('casos_postventa')
        .select('trabajador_id')
        .in('trabajador_id', ids)
        .not('estado', 'in', '("Resuelta","Cerrada","Rechazada")');
      if (casos) {
        const cnt = {};
        casos.forEach(c => { cnt[c.trabajador_id] = (cnt[c.trabajador_id] ?? 0) + 1; });
        setCasosCount(cnt);
      }

      // Promedios de evaluación por trabajador
      const { data: evals } = await supabase
        .from('casos_postventa')
        .select('trabajador_id, eval_maestro_nota')
        .in('trabajador_id', ids)
        .not('eval_maestro_nota', 'is', null);
      if (evals) {
        const acc = {};
        evals.forEach(({ trabajador_id: tid, eval_maestro_nota: nota }) => {
          if (!acc[tid]) acc[tid] = { sum: 0, count: 0 };
          acc[tid].sum   += nota;
          acc[tid].count += 1;
        });
        const prom = {};
        Object.entries(acc).forEach(([tid, { sum, count }]) => {
          prom[tid] = { nota: Math.round((sum / count) * 10) / 10, count };
        });
        setEvalProm(prom);
      }
    }
    setCargando(false);
  }, [supervisorId]);

  useEffect(() => { cargar(); }, [cargar]);

  async function guardar(form) {
    setGuardando(true);
    setError(null);
    if (formData?.id) {
      // Editar
      const { error: e } = await supabase
        .from('trabajadores')
        .update({ nombre: form.nombre, especialidad: form.especialidad, telefono: form.telefono, notas: form.notas })
        .eq('id', formData.id);
      if (e) { setError(e.message); setGuardando(false); return; }
    } else {
      // Crear
      const { error: e } = await supabase
        .from('trabajadores')
        .insert({ supervisor_id: supervisorId, nombre: form.nombre, especialidad: form.especialidad, telefono: form.telefono, notas: form.notas });
      if (e) { setError(e.message); setGuardando(false); return; }
    }
    setGuardando(false);
    setFormData(null);
    cargar();
  }

  async function toggleActivo(t) {
    await supabase.from('trabajadores').update({ activo: !t.activo }).eq('id', t.id);
    cargar();
  }

  async function eliminar(id) {
    const { error: e } = await supabase.from('trabajadores').delete().eq('id', id);
    if (e) { setError(e.message); return; }
    cargar();
  }

  // Filtrado
  const lista = trabajadores.filter(t => {
    const matchFiltro = filtro === 'todos' || (filtro === 'activos' ? t.activo : !t.activo);
    const q = busqueda.toLowerCase();
    const matchBusq = !q || t.nombre.toLowerCase().includes(q) || t.especialidad.toLowerCase().includes(q);
    return matchFiltro && matchBusq;
  });

  const totalActivos   = trabajadores.filter(t => t.activo).length;
  const totalInactivos = trabajadores.filter(t => !t.activo).length;
  const totalConCasos  = Object.keys(casosCount).length;

  if (cargando) return <div className="sv-eq-loading">Cargando equipo…</div>;

  return (
    <div className="sv-equipo">
      {/* KPI strip */}
      <div className="sv-eq-kpis">
        <div className="sv-eq-kpi">
          <span className="sv-eq-kpi-val">{trabajadores.length}</span>
          <span className="sv-eq-kpi-lbl">Total equipo</span>
        </div>
        <div className="sv-eq-kpi">
          <span className="sv-eq-kpi-val sv-eq-kpi-val--ok">{totalActivos}</span>
          <span className="sv-eq-kpi-lbl">Activos</span>
        </div>
        <div className="sv-eq-kpi">
          <span className="sv-eq-kpi-val sv-eq-kpi-val--muted">{totalInactivos}</span>
          <span className="sv-eq-kpi-lbl">Inactivos</span>
        </div>
        <div className="sv-eq-kpi">
          <span className="sv-eq-kpi-val sv-eq-kpi-val--warn">{totalConCasos}</span>
          <span className="sv-eq-kpi-lbl">Con casos activos</span>
        </div>
      </div>

      {/* Toolbar */}
      <div className="sv-eq-toolbar">
        <input
          className="sv-eq-search"
          placeholder="Buscar por nombre o especialidad…"
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
        />
        <div className="sv-eq-filtros">
          {['todos', 'activos', 'inactivos'].map(f => (
            <button
              key={f}
              className={`sv-eq-filtro-btn${filtro === f ? ' active' : ''}`}
              onClick={() => setFiltro(f)}
            >
              {f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
        <button type="button" className="sv-eq-btn-nuevo" onClick={() => setFormData({})}>
          + Nuevo trabajador
        </button>
      </div>

      {error && <div className="sv-eq-error">⚠ {error}</div>}

      {/* Lista */}
      {lista.length === 0 ? (
        <div className="sv-eq-empty">
          {trabajadores.length === 0
            ? <><p>🧑‍🔧 Todavía no tienes trabajadores en tu equipo.</p><button type="button" className="sv-eq-btn-nuevo" onClick={() => setFormData({})}>+ Agregar el primero</button></>
            : <p>No hay resultados para la búsqueda actual.</p>
          }
        </div>
      ) : (
        <div className="sv-eq-list">
          {lista.map(t => (
            <TrabajadorCard
              key={t.id}
              t={t}
              casosCount={casosCount[t.id] ?? 0}
              evalProm={evalProm[t.id] ?? null}
              onEditar={t => setFormData(t)}
              onToggleActivo={toggleActivo}
              onEliminar={eliminar}
            />
          ))}
        </div>
      )}

      {/* Form overlay */}
      {formData !== null && (
        <FormTrabajador
          inicial={formData?.id ? formData : null}
          onGuardar={guardar}
          onCancelar={() => setFormData(null)}
          guardando={guardando}
        />
      )}
    </div>
  );
}
