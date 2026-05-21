import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { runQuery } from '../../lib/supabaseQuery';
import { capitalizarNombre } from '../../lib/nombre';
import CopiarBoton from '../shared/CopiarBoton';
import './admin.css';

const FORM_VACIO_NUEVO  = { nombre: '', email: '', inmobiliaria_id: '', rol: 'ejecutivo' };
const FORM_VACIO_EDITAR = { nombre: '', inmobiliaria_id: '', rol: 'ejecutivo' };

function csvEscape(v) {
  const s = String(v ?? '');
  return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportarEjecutivos(ejecutivos) {
  if (!ejecutivos.length) return;
  const rows = [
    ['nombre', 'email', 'inmobiliaria', 'rol', 'activo'],
    ...ejecutivos.map(e => [
      e.nombre                       ?? '',
      e.email                        ?? '',
      e.inmobiliaria?.nombre_empresa ?? '',
      e.rol                          ?? '',
      e.activo !== false ? 'sí' : 'no',
    ]),
  ];
  const csv  = rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  const fecha = new Date().toISOString().slice(0, 10);
  a.href = url; a.download = `ejecutivos_${fecha}.csv`; a.click();
  URL.revokeObjectURL(url);
}

export default function AdminEjecutivos({ inmInicialId = null }) {
  const [inms,       setInms]       = useState([]);
  const [inmFiltro,  setInmFiltro]  = useState('');   // '' = todas
  const [ejecutivos, setEjecutivos] = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState(null);

  // Filtros
  const [busqueda,    setBusqueda]    = useState('');
  const [filtroActivo, setFiltroActivo] = useState(true);

  // Formulario crear
  const [showCrear,  setShowCrear]  = useState(false);
  const [formNuevo,  setFormNuevo]  = useState(FORM_VACIO_NUEVO);
  const [saving,     setSaving]     = useState(false);
  const [formError,  setFormError]  = useState(null);
  // Resultado de la creación: { invite_sent, magic_link, expires_at }
  // Reemplaza el patrón legacy de passwordTemp; ahora invitamos con magic
  // link en vez de password en plaintext (G4 audit fix B3.4).
  const [inviteResult, setInviteResult] = useState(null);

  // Formulario editar
  const [editando,   setEditando]   = useState(null);
  const [formEdit,   setFormEdit]   = useState(FORM_VACIO_EDITAR);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError,  setEditError]  = useState(null);

  // Confirmar desactivar
  const [confirmarDesact, setConfirmarDesact] = useState(null);

  // Reset password
  const [confirmarReset, setConfirmarReset] = useState(null);
  const [resettingPwd, setResettingPwd]     = useState(false);
  const [resetResult, setResetResult]       = useState(null); // { email, password }
  const [resetError, setResetError]         = useState(null);

  async function resetPassword(ej) {
    setResettingPwd(true);
    setResetError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const resp = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({ action: 'send-magic-link', user_id: ej.id }),
      });
      const result = await resp.json();
      if (!resp.ok) throw new Error(result.error || `Error ${resp.status}`);
      setResetResult({
        email: ej.email,
        password: result.password_temp,
        magic_link: result.magic_link, // si llega del flujo nuevo send-magic-link
      });
      setConfirmarReset(null);
    } catch (err) {
      setResetError(err.message);
    } finally {
      setResettingPwd(false);
    }
  }

  // ── Load data ─────────────────────────────────────────────────────────
  useEffect(() => {
    runQuery('inmobiliarias', supabase
      .from('inmobiliarias')
      .select('id, nombre_empresa')
      .eq('activo', true)
      .order('nombre_empresa')
    )
      .then(data => {
        setInms(data || []);
        if (inmInicialId && data?.some(i => i.id === inmInicialId)) {
          setInmFiltro(inmInicialId);
        }
      })
      .catch(e => setError(e.message));
  }, []); // eslint-disable-line

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await runQuery('ejecutivos', supabase
        .from('ejecutivos')
        .select('*, inmobiliaria:inmobiliarias(nombre_empresa)')
        .order('nombre', { ascending: true })
      );
      setEjecutivos(data || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  // ── Derived ───────────────────────────────────────────────────────────
  const filtrados = useMemo(() => {
    let list = ejecutivos.filter(e =>
      filtroActivo ? e.activo !== false : e.activo === false
    );
    if (inmFiltro) list = list.filter(e => e.inmobiliaria_id === inmFiltro);
    if (busqueda.trim()) {
      const q = busqueda.toLowerCase();
      list = list.filter(e =>
        e.nombre?.toLowerCase().includes(q) ||
        e.email?.toLowerCase().includes(q) ||
        e.inmobiliaria?.nombre_empresa?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [ejecutivos, filtroActivo, inmFiltro, busqueda]);

  const totActivos   = ejecutivos.filter(e => e.activo !== false).length;
  const totInactivos = ejecutivos.filter(e => e.activo === false).length;

  // ── Crear ─────────────────────────────────────────────────────────────
  const abrirCrear = () => {
    setFormNuevo({ ...FORM_VACIO_NUEVO, inmobiliaria_id: inmFiltro || '' });
    setFormError(null);
    setInviteResult(null);
    setShowCrear(true);
  };

  const cerrarCrear = () => {
    setShowCrear(false);
    setFormNuevo(FORM_VACIO_NUEVO);
    setFormError(null);
    setInviteResult(null);
  };

  const setFieldNuevo = (f) => (e) => setFormNuevo(prev => ({ ...prev, [f]: e.target.value }));

  const crear = async (e) => {
    e.preventDefault();
    if (!formNuevo.nombre.trim())         { setFormError('El nombre es obligatorio.'); return; }
    if (!formNuevo.email.trim())          { setFormError('El email es obligatorio.'); return; }
    if (!formNuevo.inmobiliaria_id)       { setFormError('Debes seleccionar una inmobiliaria.'); return; }

    setSaving(true);
    setFormError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const resp = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({
          action:          'create',
          nombre:          formNuevo.nombre.trim(),
          email:           formNuevo.email.trim(),
          inmobiliaria_id: formNuevo.inmobiliaria_id,
          rol:             formNuevo.rol,
        }),
      });

      const result = await resp.json();
      if (!resp.ok) throw new Error(result.error || `Error ${resp.status}`);

      setInviteResult({
        invite_sent: !!result.invite_sent,
        magic_link:  result.magic_link || null,
        email:       formNuevo.email.trim(),
        expires_at:  result.expires_at || null,
      });
      cargar();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  // ── Editar ────────────────────────────────────────────────────────────
  const abrirEditar = (ej) => {
    setEditando(ej);
    setFormEdit({
      nombre:          ej.nombre          || '',
      inmobiliaria_id: ej.inmobiliaria_id || '',
      rol:             ej.rol             || 'ejecutivo',
    });
    setEditError(null);
  };

  const cerrarEditar = () => {
    setEditando(null);
    setFormEdit(FORM_VACIO_EDITAR);
    setEditError(null);
  };

  const setFieldEdit = (f) => (e) => setFormEdit(prev => ({ ...prev, [f]: e.target.value }));

  const guardarEdicion = async (e) => {
    e.preventDefault();
    if (!formEdit.nombre.trim())    { setEditError('El nombre es obligatorio.'); return; }
    if (!formEdit.inmobiliaria_id)  { setEditError('Selecciona una inmobiliaria.'); return; }
    setSavingEdit(true);
    setEditError(null);
    try {
      await runQuery('actualizar ejecutivo', supabase
        .from('ejecutivos')
        .update({
          nombre:          formEdit.nombre.trim(),
          inmobiliaria_id: formEdit.inmobiliaria_id,
          rol:             formEdit.rol,
        })
        .eq('id', editando.id)
      );
      cerrarEditar();
      cargar();
    } catch (err) {
      setEditError(err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  // ── Desactivar / Reactivar ────────────────────────────────────────────
  const desactivar = async () => {
    if (!confirmarDesact) return;
    try {
      await runQuery('desactivar', supabase
        .from('ejecutivos').update({ activo: false }).eq('id', confirmarDesact.id)
      );
      setConfirmarDesact(null);
      cargar();
    } catch (err) { setError(err.message); setConfirmarDesact(null); }
  };

  const reactivar = async (ej) => {
    try {
      await runQuery('reactivar', supabase
        .from('ejecutivos').update({ activo: true }).eq('id', ej.id)
      );
      cargar();
    } catch (err) { setError(err.message); }
  };

  // ── Render ────────────────────────────────────────────────────────────
  return (
    <div>
      {/* ── Toolbar ── */}
      <div className="adm-toolbar">
        <div className="adm-toolbar-left">
          <div className="adm-tabs">
            <button type="button" className={`adm-tab${filtroActivo ? ' active' : ''}`}  onClick={() => setFiltroActivo(true)}>
              Activos ({totActivos})
            </button>
            <button type="button" className={`adm-tab${!filtroActivo ? ' active' : ''}`} onClick={() => setFiltroActivo(false)}>
              Inactivos ({totInactivos})
            </button>
          </div>

          <select
            className="adm-select"
            value={inmFiltro}
            onChange={e => setInmFiltro(e.target.value)}
            style={{ minWidth: 160 }}
          >
            <option value="">Todas las inmobiliarias</option>
            {inms.map(i => <option key={i.id} value={i.id}>{i.nombre_empresa}</option>)}
          </select>

          <label className="adm-search">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" strokeWidth="1.5"/>
              <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
            <input
              type="text"
              placeholder="Buscar ejecutivo…"
              value={busqueda}
              onChange={e => setBusqueda(e.target.value)}
            />
          </label>
        </div>

        <div className="adm-toolbar-right">
          <button
            className="btn-secondary"
            onClick={() => exportarEjecutivos(filtrados)}
            disabled={!filtrados.length}
            title={`Exportar ${filtrados.length} ejecutivo${filtrados.length !== 1 ? 's' : ''} a CSV`}
          >
            ↓ Exportar{filtrados.length ? ` (${filtrados.length})` : ''}
          </button>
          <button type="button" className="btn-primary" onClick={abrirCrear}>+ Nuevo Ejecutivo</button>
        </div>
      </div>

      {error && (
        <div className="adm-error">
          ⚠ {error}
          <button type="button" onClick={() => { setError(null); cargar(); }}>Reintentar</button>
        </div>
      )}

      {/* ── Tabla ── */}
      {loading ? (
        <div className="adm-loading">Cargando ejecutivos…</div>
      ) : filtrados.length === 0 ? (
        <div className="adm-empty">
          {ejecutivos.length === 0
            ? 'Aún no hay ejecutivos registrados.'
            : 'No hay ejecutivos que coincidan con los filtros.'}
        </div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Email</th>
                <th>Inmobiliaria</th>
                <th>Rol</th>
                <th>Estado</th>
                <th>Creado</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map(ej => (
                <tr key={ej.id}>
                  <td className="td-strong">{ej.nombre}</td>
                  <td style={{ fontSize: 12 }}>{ej.email}</td>
                  <td style={{ fontSize: 12 }}>
                    {ej.inmobiliaria?.nombre_empresa || <span className="cell-empty">—</span>}
                  </td>
                  <td>
                    <span className={`adm-badge ${ej.rol === 'admin' ? 'admin' : 'ejecutivo'}`}>
                      {ej.rol === 'admin' ? 'Admin' : 'Ejecutivo'}
                    </span>
                  </td>
                  <td>
                    <span className={`adm-badge ${ej.activo !== false ? 'activo' : 'inactivo'}`}>
                      {ej.activo !== false ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td className="td-date">
                    {ej.created_at
                      ? new Date(ej.created_at).toLocaleDateString('es-CL', {
                          day: 'numeric', month: 'short', year: '2-digit',
                        })
                      : '—'}
                  </td>
                  <td>
                    <div className="td-actions">
                      <button type="button" className="btn-row" onClick={() => abrirEditar(ej)}>Editar</button>
                      <button type="button" className="btn-row" onClick={() => setConfirmarReset(ej)} title="Resetear contraseña">🔐</button>
                      {ej.activo !== false
                        ? <button type="button" className="btn-row danger" onClick={() => setConfirmarDesact(ej)}>Desactivar</button>
                        : <button type="button" className="btn-row" onClick={() => reactivar(ej)}>Reactivar</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Modal: Crear ── */}
      {showCrear && (
        <div className="adm-overlay" onClick={!inviteResult ? cerrarCrear : undefined}>
          <div className="adm-modal" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>Nuevo Ejecutivo</h2>
              <button type="button" className="btn-cerrar" onClick={cerrarCrear}>✕</button>
            </div>

            {/* ── Estado: ejecutivo creado, invitación enviada por email ── */}
            {inviteResult ? (
              <div className="adm-form">
                <div style={{ textAlign: 'center', padding: '12px 0 20px' }}>
                  <div style={{ fontSize: 36, marginBottom: 10 }}>{inviteResult.invite_sent ? '✉️' : '⚠️'}</div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-strong)', marginBottom: 4 }}>
                    {inviteResult.invite_sent ? 'Invitación enviada' : 'Cuenta creada — falta invitación'}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-400)', marginBottom: 16, lineHeight: 1.5 }}>
                    {inviteResult.invite_sent
                      ? <>Le mandamos un email a <strong>{inviteResult.email}</strong> con un enlace de un solo uso. El enlace expira en 60 minutos.</>
                      : <>No pudimos enviar el email automático. Copia el enlace abajo y envíalo manualmente al usuario — expira en 60 minutos.</>}
                  </div>
                </div>
                {inviteResult.magic_link && (
                  <div className="form-group" style={{ marginBottom: 16 }}>
                    <label>Magic link (60 min · click en input para seleccionar)</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        type="text"
                        readOnly
                        value={inviteResult.magic_link}
                        style={{
                          flex: 1, padding: '8px 10px', border: '0.5px solid var(--border-200)',
                          borderRadius: 'var(--radius-md)', background: 'var(--bg-muted)',
                          fontSize: 12, color: 'var(--text-strong)', fontFamily: 'monospace',
                        }}
                        onFocus={e => e.target.select()}
                      />
                      <CopiarBoton text={inviteResult.magic_link} />
                    </div>
                  </div>
                )}
                <div className="form-actions">
                  <button type="button" className="btn-primary" onClick={cerrarCrear}>Listo</button>
                </div>
              </div>
            ) : (
              /* ── Formulario de creación ── */
              <form className="adm-form" onSubmit={crear}>
                <div style={{ padding: '0 0 14px', fontSize: 12, color: 'var(--ink-400)', lineHeight: 1.5 }}>
                  Se creará la cuenta y se generará una contraseña temporal para entregársela al ejecutivo.
                </div>
                <div className="form-grid">
                  <div className="form-group span-2">
                    <label>Nombre completo *</label>
                    <input
                      type="text"
                      value={formNuevo.nombre}
                      onChange={(e) => setFormNuevo(prev => ({ ...prev, nombre: capitalizarNombre(e.target.value) }))}
                      placeholder="María González"
                      autoFocus
                    />
                  </div>
                  <div className="form-group span-2">
                    <label>Email *</label>
                    <input
                      type="email"
                      value={formNuevo.email}
                      onChange={setFieldNuevo('email')}
                      placeholder="maria@inmobiliaria.cl"
                    />
                  </div>
                  <div className="form-group">
                    <label>Inmobiliaria *</label>
                    <select value={formNuevo.inmobiliaria_id} onChange={setFieldNuevo('inmobiliaria_id')}>
                      <option value="">— Selecciona —</option>
                      {inms.map(i => <option key={i.id} value={i.id}>{i.nombre_empresa}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Rol</label>
                    <select value={formNuevo.rol} onChange={setFieldNuevo('rol')}>
                      <option value="ejecutivo">Ejecutivo</option>
                      <option value="admin">Admin</option>
                      <option value="gerencia">Gerencia</option>
                      <option value="supervisor">Supervisor</option>
                      <option value="maestro">Maestro</option>
                    </select>
                  </div>
                </div>

                {formError && <div className="form-error">{formError}</div>}

                <div className="form-actions">
                  <button type="button" className="btn-secondary" onClick={cerrarCrear}>Cancelar</button>
                  <button type="submit" className="btn-primary" disabled={saving}>
                    {saving ? 'Creando cuenta…' : 'Crear ejecutivo'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ── Modal: Editar ── */}
      {editando && (
        <div className="adm-overlay" onClick={cerrarEditar}>
          <div className="adm-modal sm" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>Editar Ejecutivo</h2>
              <button type="button" className="btn-cerrar" onClick={cerrarEditar}>✕</button>
            </div>
            <form className="adm-form" onSubmit={guardarEdicion}>
              <div className="form-grid">
                <div className="form-group span-2">
                  <label>Nombre completo *</label>
                  <input
                    type="text"
                    value={formEdit.nombre}
                    onChange={(e) => setFormEdit(prev => ({ ...prev, nombre: capitalizarNombre(e.target.value) }))}
                    autoFocus
                  />
                </div>
                <div className="form-group span-2">
                  <label>Email</label>
                  <input
                    type="text"
                    value={editando.email}
                    disabled
                    style={{ opacity: 0.6, cursor: 'not-allowed' }}
                    title="El email se gestiona desde Supabase Auth"
                  />
                </div>
                <div className="form-group">
                  <label>Inmobiliaria *</label>
                  <select value={formEdit.inmobiliaria_id} onChange={setFieldEdit('inmobiliaria_id')}>
                    <option value="">— Selecciona —</option>
                    {inms.map(i => <option key={i.id} value={i.id}>{i.nombre_empresa}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label>Rol</label>
                  <select value={formEdit.rol} onChange={setFieldEdit('rol')}>
                    <option value="ejecutivo">Ejecutivo</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
              </div>

              {editError && <div className="form-error">{editError}</div>}

              <div className="form-actions">
                <button type="button" className="btn-secondary" onClick={cerrarEditar}>Cancelar</button>
                <button type="submit" className="btn-primary" disabled={savingEdit}>
                  {savingEdit ? 'Guardando…' : 'Guardar cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Modal: Confirmar desactivar ── */}
      {confirmarDesact && (
        <div className="adm-overlay" onClick={() => setConfirmarDesact(null)}>
          <div className="adm-modal sm" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>Desactivar Ejecutivo</h2>
              <button type="button" className="btn-cerrar" onClick={() => setConfirmarDesact(null)}>✕</button>
            </div>
            <div className="confirm-body">
              <p>¿Desactivar a <strong>{confirmarDesact.nombre}</strong>?</p>
              <p className="confirm-note">
                Perderá acceso a la plataforma. Los datos y casos asignados se conservan. Puedes reactivar en cualquier momento.
              </p>
            </div>
            <div className="form-actions" style={{ padding: '0 24px 20px' }}>
              <button type="button" className="btn-secondary" onClick={() => setConfirmarDesact(null)}>Cancelar</button>
              <button type="button" className="btn-danger"    onClick={desactivar}>Desactivar</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Confirmar reset password (ahora envía magic link) ── */}
      {confirmarReset && !resetResult && (
        <div className="adm-overlay" onClick={() => setConfirmarReset(null)}>
          <div className="adm-modal sm" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>Reenviar acceso</h2>
              <button type="button" className="btn-cerrar" onClick={() => setConfirmarReset(null)}>✕</button>
            </div>
            <div className="confirm-body">
              <p>¿Mandarle un enlace de acceso a <strong>{confirmarReset.nombre}</strong>?</p>
              <p className="confirm-note">
                Le enviamos un email con un enlace de un solo uso (60 min). Su contraseña actual sigue funcionando — el enlace solo es para casos donde la perdió o nunca la seteó.
              </p>
              {resetError && (
                <p style={{ color: 'var(--sev-critico)', fontSize: 12, marginTop: 8 }}>{resetError}</p>
              )}
            </div>
            <div className="form-actions" style={{ padding: '0 24px 20px' }}>
              <button type="button" className="btn-secondary" onClick={() => setConfirmarReset(null)} disabled={resettingPwd}>Cancelar</button>
              <button type="button" className="btn-primary" onClick={() => resetPassword(confirmarReset)} disabled={resettingPwd}>
                {resettingPwd ? 'Enviando…' : 'Enviar enlace'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Resultado del envío de enlace ── */}
      {resetResult && (
        <div className="adm-overlay" onClick={() => { setResetResult(null); setConfirmarReset(null); }}>
          <div className="adm-modal sm" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>{resetResult.magic_link ? 'Enlace enviado' : 'Contraseña generada'}</h2>
              <button type="button" className="btn-cerrar" onClick={() => { setResetResult(null); setConfirmarReset(null); }}>✕</button>
            </div>
            <div style={{ padding: '12px 24px 20px' }}>
              <div style={{ textAlign: 'center', padding: '8px 0 16px' }}>
                <div style={{ fontSize: 36, marginBottom: 8 }}>{resetResult.magic_link ? '✉️' : '🔐'}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-400)', lineHeight: 1.5 }}>
                  {resetResult.magic_link
                    ? <>Le mandamos un email a <strong>{resetResult.email}</strong> con el enlace de acceso (60 min). Si no llegó, puedes copiarlo abajo y pasarselo manualmente.</>
                    : <>Compartí esta contraseña con <strong>{resetResult.email}</strong>. No se vuelve a mostrar.</>}
                </div>
              </div>
              {resetResult.magic_link ? (
                <div className="form-group" style={{ marginBottom: 16 }}>
                  <label>Magic link (60 min)</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input type="text" readOnly value={resetResult.magic_link}
                      style={{ flex: 1, padding: '8px 10px', border: '0.5px solid var(--border-200)', borderRadius: 'var(--radius-md)', background: 'var(--bg-muted)', fontSize: 12, color: 'var(--text-strong)', fontFamily: 'monospace' }}
                      onFocus={e => e.target.select()} />
                    <CopiarBoton text={resetResult.magic_link} />
                  </div>
                </div>
              ) : (
                <div className="form-group" style={{ marginBottom: 16 }}>
                  <label>Contraseña temporal</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input type="text" readOnly value={resetResult.password}
                      style={{ flex: 1, padding: '8px 10px', border: '0.5px solid var(--border-200)', borderRadius: 'var(--radius-md)', background: 'var(--bg-muted)', fontSize: 14, color: 'var(--text-strong)', fontFamily: 'monospace', letterSpacing: '0.5px' }}
                      onFocus={e => e.target.select()} />
                    <CopiarBoton text={resetResult.password} />
                  </div>
                </div>
              )}
              <div className="form-actions">
                <button type="button" className="btn-primary" onClick={() => { setResetResult(null); setConfirmarReset(null); }}>Listo</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
