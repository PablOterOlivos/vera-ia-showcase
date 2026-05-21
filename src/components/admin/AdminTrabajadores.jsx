import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { formatRUT } from '../../lib/rut';
import { capitalizarNombre } from '../../lib/nombre';
import './admin.css';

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

const FORM_VACIO = {
  nombre: '',
  especialidad: 'General',
  telefono: '',
  email: '',
  rut: '',
  empresa: '',
  foto_url: '',
  supervisor_id: '',
  notas: '',
};

function csvEscape(v) {
  const s = String(v ?? '');
  return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportarTrabajadores(trabajadores, supMap) {
  if (!trabajadores.length) return;
  const rows = [
    ['nombre', 'especialidad', 'supervisor', 'telefono', 'cerrados', 'activo', 'notas'],
    ...trabajadores.map(t => [
      t.nombre ?? '',
      t.especialidad ?? '',
      supMap[t.supervisor_id]?.nombre ?? '',
      t.telefono ?? '',
      t.cerrados ?? 0,
      t.activo ? 'sí' : 'no',
      t.notas ?? '',
    ]),
  ];
  const csv  = rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  const fecha = new Date().toISOString().slice(0, 10);
  a.href = url; a.download = `trabajadores_${fecha}.csv`; a.click();
  URL.revokeObjectURL(url);
}

export default function AdminTrabajadores() {
  const { ejecutivo } = useAuth();
  const [trabajadores, setTrabajadores] = useState([]);
  const [supervisores, setSupervisores] = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [error,        setError]        = useState(null);

  // Filtros
  const [busqueda,    setBusqueda]    = useState('');
  const [fEspecialidad, setFEspecialidad] = useState('todas');
  const [fSupervisor, setFSupervisor] = useState('todos');
  const [fActivo,     setFActivo]     = useState(true);

  // Modales
  const [creando,    setCreando]    = useState(false);
  const [editando,   setEditando]   = useState(null);
  const [confirmDes, setConfirmDes] = useState(null);

  // Form state
  const [form,    setForm]    = useState(FORM_VACIO);
  const [saving,  setSaving]  = useState(false);
  const [errForm, setErrForm] = useState(null);

  const inmId = ejecutivo?.inmobiliaria_id;

  const cargar = useCallback(async () => {
    if (!inmId) return;
    setLoading(true); setError(null);
    try {
      // Supervisores de la inmobiliaria del admin
      const { data: sups, error: errS } = await supabase
        .from('ejecutivos')
        .select('id, nombre, especialidad')
        .eq('inmobiliaria_id', inmId)
        .eq('rol', 'supervisor')
        .eq('activo', true)
        .order('nombre');
      if (errS) throw errS;
      setSupervisores(sups ?? []);

      const supIds = (sups ?? []).map(s => s.id);
      if (supIds.length === 0) { setTrabajadores([]); setLoading(false); return; }

      // Trabajadores asignados a estos supervisores
      const { data: trabs, error: errT } = await supabase
        .from('trabajadores')
        .select('id, nombre, especialidad, telefono, email, rut, empresa, foto_url, supervisor_id, activo, notas, created_at')
        .in('supervisor_id', supIds)
        .order('nombre');
      if (errT) throw errT;

      // Conteo de casos cerrados por trabajador (último año)
      const haceAnio = new Date(); haceAnio.setFullYear(haceAnio.getFullYear() - 1);
      const trabIds = (trabs ?? []).map(t => t.id);
      let conteos = {};
      if (trabIds.length > 0) {
        const { data: casos } = await supabase
          .from('casos_postventa')
          .select('trabajador_id')
          .in('trabajador_id', trabIds)
          .in('estado', ['Cerrada', 'Resuelta', 'Evaluación', 'En revisión'])
          .gte('fecha_cierre', haceAnio.toISOString());
        conteos = (casos ?? []).reduce((acc, c) => {
          if (c.trabajador_id) acc[c.trabajador_id] = (acc[c.trabajador_id] || 0) + 1;
          return acc;
        }, {});
      }

      setTrabajadores((trabs ?? []).map(t => ({ ...t, cerrados: conteos[t.id] || 0 })));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [inmId]);

  useEffect(() => { cargar(); }, [cargar]);

  const supMap = useMemo(() => {
    const m = {};
    supervisores.forEach(s => { m[s.id] = s; });
    return m;
  }, [supervisores]);

  const filtrados = useMemo(() => {
    return trabajadores.filter(t => {
      if (fActivo !== null && t.activo !== fActivo) return false;
      if (fEspecialidad !== 'todas' && t.especialidad !== fEspecialidad) return false;
      if (fSupervisor !== 'todos' && t.supervisor_id !== fSupervisor) return false;
      if (busqueda.trim()) {
        const q = busqueda.toLowerCase();
        if (!(`${t.nombre} ${t.telefono} ${t.especialidad}`.toLowerCase().includes(q))) return false;
      }
      return true;
    });
  }, [trabajadores, fActivo, fEspecialidad, fSupervisor, busqueda]);

  function abrirCrear() {
    setForm({ ...FORM_VACIO, supervisor_id: supervisores[0]?.id ?? '' });
    setErrForm(null);
    setCreando(true);
  }
  function abrirEditar(t) {
    setForm({
      nombre: t.nombre,
      especialidad: t.especialidad,
      telefono: t.telefono ?? '',
      email: t.email ?? '',
      rut: t.rut ?? '',
      empresa: t.empresa ?? '',
      foto_url: t.foto_url ?? '',
      supervisor_id: t.supervisor_id,
      notas: t.notas ?? '',
    });
    setErrForm(null);
    setEditando(t);
  }

  async function guardar(e) {
    e.preventDefault();
    setSaving(true); setErrForm(null);
    try {
      if (!form.nombre.trim()) throw new Error('El nombre es obligatorio');
      if (!form.supervisor_id) throw new Error('Debes seleccionar un supervisor');

      const payload = {
        nombre: form.nombre.trim(),
        especialidad: form.especialidad,
        telefono: form.telefono.trim() || null,
        email:    form.email.trim().toLowerCase() || null,
        rut:      form.rut.trim() || null,
        empresa:  form.empresa.trim() || null,
        foto_url: form.foto_url.trim() || null,
        supervisor_id: form.supervisor_id,
        notas: form.notas.trim() || null,
      };
      if (editando) {
        const { error: err } = await supabase
          .from('trabajadores')
          .update(payload)
          .eq('id', editando.id);
        if (err) throw err;
        setEditando(null);
      } else {
        const { error: err } = await supabase
          .from('trabajadores')
          .insert({ ...payload, activo: true });
        if (err) throw err;
        setCreando(false);
      }
      await cargar();
    } catch (err) {
      setErrForm(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleActivo(t) {
    setConfirmDes(null);
    const { error: err } = await supabase
      .from('trabajadores')
      .update({ activo: !t.activo })
      .eq('id', t.id);
    if (err) { alert('No se pudo actualizar: ' + err.message); return; }
    await cargar();
  }

  if (loading) return <div className="adm-loading">Cargando trabajadores…</div>;
  if (error)   return <div className="adm-error">⚠ {error} <button type="button" onClick={cargar} style={{marginLeft:8}}>Reintentar</button></div>;

  if (!inmId) {
    return <div className="adm-empty"><p>Tu cuenta no tiene una inmobiliaria asignada.</p></div>;
  }

  return (
    <div>
      {/* ── Toolbar ── */}
      <div className="adm-toolbar">
        <div className="adm-toolbar-left">
          <label className="adm-search">
            <input
              type="search"
              placeholder="Buscar por nombre, teléfono o especialidad…"
              value={busqueda}
              onChange={e => setBusqueda(e.target.value)}
            />
          </label>
          <select
            className="adm-select"
            value={fEspecialidad}
            onChange={e => setFEspecialidad(e.target.value)}
            aria-label="Filtrar por especialidad"
          >
            <option value="todas">Todas las especialidades</option>
            {ESPECIALIDADES.map(esp => (
              <option key={esp} value={esp}>{ESP_ICON[esp]} {esp}</option>
            ))}
          </select>
          <select
            className="adm-select"
            value={fSupervisor}
            onChange={e => setFSupervisor(e.target.value)}
            aria-label="Filtrar por supervisor"
          >
            <option value="todos">Todos los supervisores</option>
            {supervisores.map(s => (
              <option key={s.id} value={s.id}>{s.nombre}</option>
            ))}
          </select>
          <div className="adm-tabs">
            <button
              type="button"
              className={`adm-tab${fActivo === true ? ' active' : ''}`}
              onClick={() => setFActivo(true)}
            >
              Activos ({trabajadores.filter(t => t.activo).length})
            </button>
            <button
              type="button"
              className={`adm-tab${fActivo === false ? ' active' : ''}`}
              onClick={() => setFActivo(false)}
            >
              Inactivos ({trabajadores.filter(t => !t.activo).length})
            </button>
          </div>
        </div>
        <div className="adm-toolbar-right">
          <button type="button" className="btn-secondary" onClick={() => exportarTrabajadores(filtrados, supMap)}>
            ⬇ CSV
          </button>
          <button type="button" className="btn-primary" onClick={abrirCrear} disabled={supervisores.length === 0}>
            + Nuevo Trabajador
          </button>
        </div>
      </div>

      {supervisores.length === 0 && (
        <div className="adm-empty" style={{ padding: '20px 0' }}>
          <p>No hay supervisores activos en tu inmobiliaria. Crea uno primero en <strong>Ejecutivos</strong>.</p>
        </div>
      )}

      {/* ── Tabla ── */}
      {filtrados.length === 0 && supervisores.length > 0 ? (
        <div className="adm-empty" style={{ padding: '40px 0' }}>
          <p>{trabajadores.length === 0 ? 'Sin trabajadores registrados.' : 'Sin resultados con los filtros aplicados.'}</p>
        </div>
      ) : filtrados.length > 0 && (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Especialidad</th>
                <th>Supervisor</th>
                <th>Teléfono</th>
                <th className="adm-num">Cerrados</th>
                <th>Estado</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map(t => (
                <tr key={t.id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {t.foto_url ? (
                        <img
                          src={t.foto_url}
                          alt=""
                          style={{
                            width: 32, height: 32, borderRadius: '50%',
                            objectFit: 'cover', flexShrink: 0,
                            border: '0.5px solid var(--border-200)',
                          }}
                          onError={e => { e.currentTarget.style.display = 'none'; }}
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          style={{
                            width: 32, height: 32, borderRadius: '50%',
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            background: 'var(--bg-muted)', color: 'var(--text-muted)',
                            fontSize: 12, fontWeight: 700, flexShrink: 0,
                            border: '0.5px solid var(--border-200)',
                          }}
                        >
                          {(t.nombre || '?').split(' ').filter(Boolean).slice(0,2).map(s=>s[0]).join('').toUpperCase()}
                        </span>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <strong>{t.nombre}</strong>
                        {t.empresa && <div className="adm-meta">{t.empresa}</div>}
                        {t.notas && <div className="adm-meta">{t.notas}</div>}
                      </div>
                    </div>
                  </td>
                  <td>{ESP_ICON[t.especialidad] ?? '🔧'} {t.especialidad}</td>
                  <td>{supMap[t.supervisor_id]?.nombre ?? '—'}</td>
                  <td>{t.telefono ? <a href={`tel:${t.telefono}`}>{t.telefono}</a> : '—'}</td>
                  <td className="adm-num">{t.cerrados}</td>
                  <td>
                    <span className={`adm-badge ${t.activo ? 'activo' : 'inactivo'}`}>
                      {t.activo ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td className="adm-acciones">
                    <button type="button" className="btn-secondary btn-sm" onClick={() => abrirEditar(t)}>Editar</button>
                    {t.activo
                      ? <button type="button" className="btn-secondary btn-sm" onClick={() => setConfirmDes(t)}>Desactivar</button>
                      : <button type="button" className="btn-secondary btn-sm" onClick={() => toggleActivo(t)}>Reactivar</button>
                    }
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Modal: Crear / Editar ── */}
      {(creando || editando) && (
        <div className="adm-overlay" onClick={() => { setCreando(false); setEditando(null); }}>
          <div className="adm-modal sm" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>{editando ? 'Editar trabajador' : 'Nuevo trabajador'}</h2>
              <button type="button" className="btn-cerrar" onClick={() => { setCreando(false); setEditando(null); }}>✕</button>
            </div>
            <form className="adm-form" onSubmit={guardar}>
              <div className="form-group">
                <label>Nombre completo *</label>
                <input
                  value={form.nombre}
                  onChange={e => setForm(f => ({ ...f, nombre: capitalizarNombre(e.target.value) }))}
                  placeholder="Ej: Juan Pérez"
                  autoFocus
                />
              </div>
              <div className="form-grid">
                <div className="form-group">
                  <label>Especialidad</label>
                  <select value={form.especialidad} onChange={e => setForm(f => ({ ...f, especialidad: e.target.value }))}>
                    {ESPECIALIDADES.map(esp => (
                      <option key={esp} value={esp}>{ESP_ICON[esp]} {esp}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label>Teléfono</label>
                  <input
                    value={form.telefono}
                    onChange={e => setForm(f => ({ ...f, telefono: e.target.value }))}
                    placeholder="+56 9 1234 5678"
                    type="tel"
                  />
                </div>
              </div>
              <div className="form-grid">
                <div className="form-group">
                  <label>Email</label>
                  <input
                    value={form.email}
                    onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                    placeholder="maestro@empresa.cl"
                    type="email"
                  />
                  <small style={{fontSize:11, color:'var(--text-muted)'}}>
                    Necesario para que reciba notificaciones (ej: QC rechazado).
                  </small>
                </div>
                <div className="form-group">
                  <label>RUT</label>
                  <input
                    value={form.rut}
                    onChange={e => setForm(f => ({ ...f, rut: formatRUT(e.target.value) }))}
                    placeholder="12.345.678-9"
                  />
                </div>
              </div>
              <div className="form-grid">
                <div className="form-group">
                  <label>Empresa</label>
                  <input
                    value={form.empresa}
                    onChange={e => setForm(f => ({ ...f, empresa: e.target.value }))}
                    placeholder="Nombre de la empresa subcontratista"
                  />
                </div>
                <div className="form-group">
                  <label>Foto (URL)</label>
                  <input
                    value={form.foto_url}
                    onChange={e => setForm(f => ({ ...f, foto_url: e.target.value }))}
                    placeholder="https://..."
                    type="url"
                  />
                </div>
              </div>
              <div className="form-group">
                <label>Supervisor *</label>
                <select value={form.supervisor_id} onChange={e => setForm(f => ({ ...f, supervisor_id: e.target.value }))}>
                  <option value="">— Seleccionar —</option>
                  {supervisores.map(s => (
                    <option key={s.id} value={s.id}>{s.nombre} {s.especialidad ? `· ${s.especialidad}` : ''}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>Notas</label>
                <textarea
                  value={form.notas}
                  onChange={e => setForm(f => ({ ...f, notas: e.target.value }))}
                  placeholder="Observaciones, horario, habilidades adicionales…"
                  rows={3}
                />
              </div>

              {errForm && <div className="form-error">{errForm}</div>}

              <div className="form-actions">
                <button type="button" className="btn-secondary" onClick={() => { setCreando(false); setEditando(null); }}>Cancelar</button>
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving ? 'Guardando…' : (editando ? 'Guardar cambios' : 'Crear trabajador')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Confirm desactivar ── */}
      {confirmDes && (
        <div className="adm-overlay" onClick={() => setConfirmDes(null)}>
          <div className="adm-modal sm" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>Desactivar trabajador</h2>
              <button type="button" className="btn-cerrar" onClick={() => setConfirmDes(null)}>✕</button>
            </div>
            <div style={{ padding: 16 }}>
              <p>¿Desactivar a <strong>{confirmDes.nombre}</strong>?</p>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                No se eliminará. Sus casos cerrados quedan en el historial. Puedes reactivarlo en cualquier momento.
              </p>
              <div className="form-actions">
                <button type="button" className="btn-secondary" onClick={() => setConfirmDes(null)}>Cancelar</button>
                <button type="button" className="btn-primary" onClick={() => toggleActivo(confirmDes)}>Desactivar</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
