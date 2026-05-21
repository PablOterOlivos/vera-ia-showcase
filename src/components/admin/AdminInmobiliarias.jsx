import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { runQuery } from '../../lib/supabaseQuery';
import { formatRUT } from '../../lib/rut';
import { capitalizarNombre } from '../../lib/nombre';
import AdminInmobiliariaDrawer from './AdminInmobiliariaDrawer';
import './admin.css';

const FORM_VACIO = {
  nombre_empresa: '', rut: '', direccion: '',
  ciudad: '', telefono: '', email_contacto: '',
  // Sprint 15.5 — Datos legales y de contrato editables desde el modal
  comuna: '', region: '', sitio_web: '',
  rep_legal_nombre: '', rep_legal_rut: '', rep_legal_cargo: '', rep_legal_email: '',
  contacto_privacidad_email: '',
  contrato_tipo: '', contrato_fecha_inicio: '', contrato_fecha_fin: '',
  contrato_modelo_comercial: '',
  contrato_observaciones: '',
};

export default function AdminInmobiliarias({ onNavegar, onContinuarOnboarding }) {
  const [lista,             setLista]             = useState([]);
  const [counts,            setCounts]            = useState({});
  const [loading,           setLoading]           = useState(true);
  const [error,             setError]             = useState(null);
  // 'activas' (activo!==false && !eliminado), 'inactivas' (activo===false && !eliminado),
  // 'eliminadas' (eliminado_en NOT NULL).
  const [filtro,            setFiltro]            = useState('activas');
  const [showForm,          setShowForm]          = useState(false);
  const [editando,          setEditando]          = useState(null);
  const [form,              setForm]              = useState(FORM_VACIO);
  const [saving,            setSaving]            = useState(false);
  const [formError,         setFormError]         = useState(null);
  const [confirmarDesact,   setConfirmarDesact]   = useState(null);
  const [confirmarEliminar, setConfirmarEliminar] = useState(null);
  const [drawerInmId,       setDrawerInmId]       = useState(null);

  // ── Carga ──────────────────────────────────────────────────────────
  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [inms, ejecs, proys, vivs] = await Promise.all([
        runQuery('inmobiliarias', supabase
          .from('inmobiliarias')
          .select('*')
          .order('created_at', { ascending: false })
        ),
        // Traemos el rol del ejecutivo para detectar admin/supervisor por inm.
        runQuery('ejecutivos_por_rol', supabase
          .from('ejecutivos')
          .select('inmobiliaria_id, rol')
          .eq('activo', true)
        ),
        // Proyectos directos (la BD ya soporta tabla proyectos por inm).
        runQuery('proyectos_por_inm', supabase
          .from('proyectos')
          .select('id, inmobiliaria_id')
        ),
        runQuery('viviendas_count', supabase
          .from('viviendas')
          .select('inmobiliaria_id')
        ),
      ]);

      // Contar ejecutivos + admin/supervisor por inmobiliaria
      const c = {};
      const get = (id) => {
        if (!c[id]) c[id] = {
          ejecutivos: 0, proyectos: 0, viviendas: 0,
          tieneAdmin: false, tieneSupervisor: false,
        };
        return c[id];
      };
      (ejecs || []).forEach(e => {
        const o = get(e.inmobiliaria_id);
        o.ejecutivos++;
        if (e.rol === 'admin')      o.tieneAdmin = true;
        if (e.rol === 'supervisor') o.tieneSupervisor = true;
      });
      (proys || []).forEach(p => { get(p.inmobiliaria_id).proyectos++; });
      (vivs || []).forEach(v => { get(v.inmobiliaria_id).viviendas++; });

      setCounts(c);
      setLista(inms || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Onboarding completo = tiene admin + tiene proyecto + tiene al menos
  // 1 vivienda (propietarios cargados) + tiene supervisor.
  function onboardingCompleto(inm) {
    const c = counts[inm.id];
    if (!c) return false;
    return c.tieneAdmin && c.proyectos > 0 && c.viviendas > 0 && c.tieneSupervisor;
  }

  useEffect(() => { cargar(); }, [cargar]);

  // Sprint 15.2: el CommandPalette del superadmin dispara 'vera-open-inm'
  // cuando elige un cliente. Lo escuchamos acá para abrir el drawer.
  useEffect(() => {
    function handler(e) {
      const id = e.detail?.inmId;
      if (id) setDrawerInmId(id);
    }
    window.addEventListener('vera-open-inm', handler);
    return () => window.removeEventListener('vera-open-inm', handler);
  }, []);

  // ── Formulario ─────────────────────────────────────────────────────
  const abrirCrear = () => {
    setEditando(null);
    setForm(FORM_VACIO);
    setFormError(null);
    setShowForm(true);
  };

  const abrirEditar = (inm) => {
    setEditando(inm);
    setForm({
      nombre_empresa:  inm.nombre_empresa  || '',
      rut:             inm.rut             || '',
      direccion:       inm.direccion       || '',
      ciudad:          inm.ciudad          || '',
      telefono:        inm.telefono        || '',
      email_contacto:  inm.email_contacto  || '',
      // Sprint 15.5 — campos legales y de contrato
      comuna:          inm.comuna          || '',
      region:          inm.region          || '',
      sitio_web:       inm.sitio_web       || '',
      rep_legal_nombre: inm.rep_legal_nombre || '',
      rep_legal_rut:    inm.rep_legal_rut    || '',
      rep_legal_cargo:  inm.rep_legal_cargo  || '',
      rep_legal_email:  inm.rep_legal_email  || '',
      contacto_privacidad_email: inm.contacto_privacidad_email || '',
      contrato_tipo:    inm.contrato_tipo    || '',
      contrato_fecha_inicio: inm.contrato_fecha_inicio || '',
      contrato_fecha_fin:    inm.contrato_fecha_fin    || '',
      contrato_modelo_comercial: inm.contrato_modelo_comercial || '',
      contrato_observaciones:    inm.contrato_observaciones    || '',
    });
    setFormError(null);
    setShowForm(true);
  };

  const cerrarForm = () => {
    setShowForm(false);
    setEditando(null);
    setForm(FORM_VACIO);
    setFormError(null);
  };

  const setField = (field) => (e) => setForm(f => ({ ...f, [field]: e.target.value }));

  const guardar = async (e) => {
    e.preventDefault();
    if (!form.nombre_empresa.trim()) {
      setFormError('El nombre del cliente es obligatorio.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        nombre_empresa:  form.nombre_empresa.trim(),
        rut:             form.rut.trim()             || null,
        direccion:       form.direccion.trim()       || null,
        ciudad:          form.ciudad.trim()          || null,
        telefono:        form.telefono.trim()        || null,
        email_contacto:  form.email_contacto.trim()  || null,
        // Sprint 15.5 — legales y contrato
        comuna:          form.comuna?.trim()          || null,
        region:          form.region?.trim()          || null,
        sitio_web:       form.sitio_web?.trim()       || null,
        rep_legal_nombre: form.rep_legal_nombre?.trim() || null,
        rep_legal_rut:    form.rep_legal_rut?.trim()    || null,
        rep_legal_cargo:  form.rep_legal_cargo?.trim()  || null,
        rep_legal_email:  form.rep_legal_email?.trim().toLowerCase() || null,
        contacto_privacidad_email: form.contacto_privacidad_email?.trim().toLowerCase() || null,
        contrato_tipo:    form.contrato_tipo || null,
        contrato_fecha_inicio: form.contrato_fecha_inicio || null,
        contrato_fecha_fin:    form.contrato_fecha_fin    || null,
        contrato_modelo_comercial: form.contrato_modelo_comercial || null,
        contrato_observaciones:    form.contrato_observaciones?.trim() || null,
      };
      if (editando) {
        await runQuery('actualizar inmobiliaria', supabase
          .from('inmobiliarias').update(payload).eq('id', editando.id)
        );
      } else {
        await runQuery('crear inmobiliaria', supabase
          .from('inmobiliarias').insert({ ...payload, activo: true })
        );
      }
      cerrarForm();
      cargar();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  // ── Desactivar / Reactivar ─────────────────────────────────────────
  const desactivar = async () => {
    if (!confirmarDesact) return;
    try {
      await runQuery('desactivar', supabase
        .from('inmobiliarias').update({ activo: false }).eq('id', confirmarDesact.id)
      );
      setConfirmarDesact(null);
      cargar();
    } catch (err) {
      setError(err.message);
      setConfirmarDesact(null);
    }
  };

  const reactivar = async (inm) => {
    try {
      await runQuery('reactivar', supabase
        .from('inmobiliarias').update({ activo: true }).eq('id', inm.id)
      );
      cargar();
    } catch (err) {
      setError(err.message);
    }
  };

  // Eliminar = soft delete. Setea eliminado_en con timestamp; la inmob
  // desaparece de la UI por defecto pero la data subyacente (proyectos,
  // viviendas, casos) NO se borra. Para borrar definitivamente hay que ir
  // a SQL — eso es intencional para evitar accidentes irreversibles.
  const eliminar = async (inm) => {
    try {
      await runQuery('eliminar', supabase
        .from('inmobiliarias')
        .update({ eliminado_en: new Date().toISOString(), activo: false })
        .eq('id', inm.id)
      );
      setConfirmarEliminar(null);
      cargar();
    } catch (err) {
      setError(err.message);
      setConfirmarEliminar(null);
    }
  };

  const restaurar = async (inm) => {
    try {
      await runQuery('restaurar', supabase
        .from('inmobiliarias')
        .update({ eliminado_en: null })
        .eq('id', inm.id)
      );
      cargar();
    } catch (err) {
      setError(err.message);
    }
  };

  // ── Render ─────────────────────────────────────────────────────────
  // Tres tabs: Activas (no eliminadas + activo!==false), Inactivas (no
  // eliminadas + activo===false), Eliminadas (eliminado_en NOT NULL).
  const counts3 = {
    activas:    lista.filter(i => !i.eliminado_en && i.activo !== false).length,
    inactivas:  lista.filter(i => !i.eliminado_en && i.activo === false).length,
    eliminadas: lista.filter(i =>  i.eliminado_en).length,
  };
  const visible = lista.filter(i => {
    if (filtro === 'eliminadas') return !!i.eliminado_en;
    if (i.eliminado_en) return false;  // ocultar eliminadas en otras tabs
    if (filtro === 'activas')   return i.activo !== false;
    if (filtro === 'inactivas') return i.activo === false;
    return true;
  });

  return (
    <div>
      {/* Toolbar */}
      <div className="adm-toolbar">
        <div className="adm-toolbar-left">
          <div className="adm-tabs">
            <button type="button" className={`adm-tab${filtro === 'activas' ? ' active' : ''}`}
              onClick={() => setFiltro('activas')}>
              Activas ({counts3.activas})
            </button>
            <button type="button" className={`adm-tab${filtro === 'inactivas' ? ' active' : ''}`}
              onClick={() => setFiltro('inactivas')}>
              Inactivas ({counts3.inactivas})
            </button>
            <button type="button" className={`adm-tab${filtro === 'eliminadas' ? ' active' : ''}`}
              onClick={() => setFiltro('eliminadas')}>
              🗑 Eliminadas ({counts3.eliminadas})
            </button>
          </div>
        </div>
        <div className="adm-toolbar-right">
          <button type="button" className="btn-primary" onClick={abrirCrear}>
            + Nuevo Cliente
          </button>
        </div>
      </div>

      {error && (
        <div className="adm-error">
          ⚠ {error}
          <button type="button" onClick={() => { setError(null); cargar(); }}>Reintentar</button>
        </div>
      )}

      {/* Tabla */}
      {loading ? (
        <div className="adm-loading">Cargando clientes…</div>
      ) : visible.length === 0 ? (
        <div className="adm-empty">
          No hay clientes {filtro}.
          {filtro === 'activas' && (
            <span> <button type="button"
              style={{ color: 'var(--vera-orange)', background: 'none', border: 'none', cursor: 'pointer', fontSize: 'inherit', fontFamily: 'inherit' }}
              onClick={abrirCrear}>Crea la primera.</button></span>
          )}
        </div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>RUT</th>
                <th>Ciudad</th>
                <th style={{ textAlign: 'right' }}>Proyectos</th>
                <th style={{ textAlign: 'right' }}>Ejecutivos</th>
                <th>Creada</th>
                <th>Estado</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map(inm => {
                const cnt = counts[inm.id] || { proyectos: 0, ejecutivos: 0 };
                const eliminada  = !!inm.eliminado_en;
                const inactiva   = !eliminada && inm.activo === false;
                const completo   = !eliminada && onboardingCompleto(inm);
                // Estilo tenue para inactivas y eliminadas: bajamos opacidad
                // y damos un fondo apenas más claro para diferenciar de las
                // activas. La fila sigue siendo legible pero salta a la vista
                // que no es una cuenta operativa.
                const filaStyle = (eliminada || inactiva)
                  ? { opacity: eliminada ? 0.5 : 0.65, background: 'var(--bg-muted, #f5f4f0)' }
                  : undefined;
                return (
                  <tr key={inm.id} style={filaStyle}>
                    <td className="td-strong">
                      <button
                        type="button"
                        className="inm-nombre-btn"
                        onClick={() => setDrawerInmId(inm.id)}
                        title="Ver detalle"
                      >
                        {inm.nombre_empresa}
                      </button>
                    </td>
                    <td>{inm.rut || <span className="cell-empty">—</span>}</td>
                    <td>{inm.ciudad || <span className="cell-empty">—</span>}</td>
                    <td className="td-num">{cnt.proyectos}</td>
                    <td className="td-num">{cnt.ejecutivos}</td>
                    <td className="td-date">
                      {inm.created_at
                        ? new Date(inm.created_at).toLocaleDateString('es-CL', {
                            day: 'numeric', month: 'short', year: '2-digit',
                          })
                        : '—'}
                    </td>
                    <td>
                      {eliminada ? (
                        <span className="adm-badge inactivo" title={`Eliminada el ${new Date(inm.eliminado_en).toLocaleDateString('es-CL')}`}>🗑 Eliminada</span>
                      ) : (
                        <span className={`adm-badge ${inactiva ? 'inactivo' : 'activo'}`}>
                          {inactiva ? 'Inactiva' : 'Activa'}
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="td-actions">
                        {/* Acciones para clientes eliminados: solo restaurar. */}
                        {eliminada ? (
                          <>
                            <button type="button" className="btn-row" onClick={() => setDrawerInmId(inm.id)}>
                              Ver detalle
                            </button>
                            <button type="button" className="btn-row" onClick={() => restaurar(inm)}>
                              ↩ Restaurar
                            </button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn-row" onClick={() => setDrawerInmId(inm.id)}>
                              Ver detalle
                            </button>
                            <button type="button" className="btn-row" onClick={() => abrirEditar(inm)}>Editar</button>
                            {/* 'Continuar onboarding' solo tiene sentido cuando:
                                (a) se pasa el callback (modo superadmin),
                                (b) el onboarding NO está completo,
                                (c) la inmob está activa — si está inactiva
                                    (desactivada o archivada), primero hay que
                                    reactivarla. Tiene que ser una decisión
                                    explícita: el cliente vuelve a operar. */}
                            {onContinuarOnboarding && !completo && !inactiva && (
                              <button
                                type="button"
                                className="btn-row"
                                onClick={() => onContinuarOnboarding(inm.id)}
                                title="Retomá el onboarding desde donde lo dejaste"
                              >
                                ▶ Continuar onboarding
                              </button>
                            )}
                            {/* Antes había 'Desactivar' + 'Archivar' como dos
                                acciones distintas, pero hacían básicamente lo
                                mismo (activo=false). Pablo las consolidó en
                                una sola: 'Desactivar'. Para churnear un
                                cliente, edita el estado_cuenta a 'Churned'
                                desde el form de edición. */}
                            {inactiva
                              ? <button type="button" className="btn-row" onClick={() => reactivar(inm)}>Reactivar</button>
                              : <button type="button" className="btn-row danger" onClick={() => setConfirmarDesact(inm)}>Desactivar</button>
                            }
                            <button
                              type="button"
                              className="btn-row danger"
                              onClick={() => setConfirmarEliminar(inm)}
                              title="Oculta al cliente del listado. Reversible — la data subyacente queda intacta."
                            >
                              🗑 Eliminar
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Modal Formulario ── */}
      {showForm && (
        <div className="adm-overlay" onClick={cerrarForm}>
          <div className="adm-modal" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>{editando ? 'Editar Cliente' : 'Nuevo Cliente'}</h2>
              <button type="button" className="btn-cerrar" onClick={cerrarForm}>✕</button>
            </div>
            <form className="adm-form" onSubmit={guardar}>
              <div className="form-grid">
                <div className="form-group span-2">
                  <label>Nombre empresa *</label>
                  <input type="text" value={form.nombre_empresa}
                    onChange={(e) => setForm(prev => ({ ...prev, nombre_empresa: capitalizarNombre(e.target.value) }))}
                    placeholder="Inmobiliaria o Constructora XYZ Ltda." autoFocus />
                </div>
                <div className="form-group">
                  <label>RUT</label>
                  <input
                    type="text"
                    value={form.rut}
                    onChange={(e) => setForm(prev => ({ ...prev, rut: formatRUT(e.target.value) }))}
                    placeholder="76.123.456-7"
                  />
                </div>
                <div className="form-group">
                  <label>Ciudad</label>
                  <input type="text" value={form.ciudad} onChange={setField('ciudad')}
                    placeholder="Santiago" />
                </div>
                <div className="form-group span-2">
                  <label>Dirección</label>
                  <input type="text" value={form.direccion} onChange={setField('direccion')}
                    placeholder="Av. Providencia 1234, Of. 502" />
                </div>
                <div className="form-group">
                  <label>Teléfono</label>
                  <input type="text" value={form.telefono} onChange={setField('telefono')}
                    placeholder="+56 2 2345 6789" />
                </div>
                <div className="form-group">
                  <label>Email de contacto</label>
                  <input type="email" value={form.email_contacto} onChange={setField('email_contacto')}
                    placeholder="contacto@empresa.cl" />
                </div>
              </div>

              {/* Sprint 15.5 — Datos legales y representante (colapsable) */}
              <details className="adm-form-section" open style={{ marginTop: 16 }}>
                <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13, padding: '8px 0', color: 'var(--text-strong)' }}>
                  📜 Datos legales y representante
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400, marginLeft: 8 }}>
                    · para DPA y contratos
                  </span>
                </summary>
                <div className="form-grid" style={{ marginTop: 10 }}>
                  <div className="form-group">
                    <label>Comuna</label>
                    <input type="text" value={form.comuna} onChange={setField('comuna')}
                      placeholder="Las Condes" />
                  </div>
                  <div className="form-group">
                    <label>Región</label>
                    <input type="text" value={form.region} onChange={setField('region')}
                      placeholder="Región Metropolitana" />
                  </div>
                  <div className="form-group">
                    <label>Sitio web</label>
                    <input type="text" value={form.sitio_web} onChange={setField('sitio_web')}
                      placeholder="https://empresa.cl" />
                  </div>
                  <div className="form-group">
                    <label>Email contacto privacidad</label>
                    <input type="email" value={form.contacto_privacidad_email}
                      onChange={setField('contacto_privacidad_email')}
                      placeholder="privacidad@empresa.cl" />
                  </div>
                  <div className="form-group">
                    <label>Nombre representante legal</label>
                    <input type="text" value={form.rep_legal_nombre}
                      onChange={(e) => setForm(prev => ({ ...prev, rep_legal_nombre: capitalizarNombre(e.target.value) }))}
                      placeholder="Juan Pérez González" />
                  </div>
                  <div className="form-group">
                    <label>RUT representante legal</label>
                    <input type="text" value={form.rep_legal_rut}
                      onChange={(e) => setForm(prev => ({ ...prev, rep_legal_rut: formatRUT(e.target.value) }))}
                      placeholder="12.345.678-9" />
                  </div>
                  <div className="form-group">
                    <label>Cargo del representante</label>
                    <input type="text" value={form.rep_legal_cargo} onChange={setField('rep_legal_cargo')}
                      placeholder="Gerente General" />
                  </div>
                  <div className="form-group">
                    <label>Email del representante</label>
                    <input type="email" value={form.rep_legal_email} onChange={setField('rep_legal_email')}
                      placeholder="gerente@empresa.cl" />
                  </div>
                </div>
              </details>

              {/* Sprint 15.5 — Contrato / piloto (colapsable) */}
              <details className="adm-form-section" style={{ marginTop: 12 }}>
                <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13, padding: '8px 0', color: 'var(--text-strong)' }}>
                  📄 Datos del contrato o piloto
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400, marginLeft: 8 }}>
                    · tipo, fechas, modelo
                  </span>
                </summary>
                <div className="form-grid" style={{ marginTop: 10 }}>
                  <div className="form-group">
                    <label>Tipo de cuenta</label>
                    <select value={form.contrato_tipo} onChange={setField('contrato_tipo')}>
                      <option value="">— Sin definir —</option>
                      <option value="piloto">Piloto · Período de prueba</option>
                      <option value="produccion">Producción · Cuenta normal</option>
                      <option value="pago_por_uso">Pago por uso</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Modelo comercial</label>
                    <select value={form.contrato_modelo_comercial} onChange={setField('contrato_modelo_comercial')}>
                      <option value="">— Sin definir —</option>
                      <option value="gratuito">Gratuito · Sin facturación</option>
                      <option value="usd_por_unidad">USD por unidad/mes</option>
                      <option value="setup_y_mensual">Setup fee + mensualidad</option>
                      <option value="fee_marketplace">Solo fee del marketplace</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Fecha inicio</label>
                    <input type="date" value={form.contrato_fecha_inicio} onChange={setField('contrato_fecha_inicio')} />
                  </div>
                  <div className="form-group">
                    <label>Fecha fin (opcional)</label>
                    <input type="date" value={form.contrato_fecha_fin} onChange={setField('contrato_fecha_fin')} />
                  </div>
                  <div className="form-group span-2">
                    <label>Observaciones del contrato</label>
                    <textarea value={form.contrato_observaciones} onChange={setField('contrato_observaciones')}
                      rows={2} placeholder="Cláusulas especiales, scope del piloto, etc."
                      style={{ fontFamily: 'inherit', resize: 'vertical', padding: '8px 10px' }} />
                  </div>
                </div>
              </details>

              {formError && <div className="form-error">{formError}</div>}

              <div className="form-actions">
                <button type="button" className="btn-secondary" onClick={cerrarForm}>
                  Cancelar
                </button>
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear cliente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Modal Confirmar Desactivar ── */}
      {confirmarDesact && (
        <div className="adm-overlay" onClick={() => setConfirmarDesact(null)}>
          <div className="adm-modal sm" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>Desactivar Cliente</h2>
              <button type="button" className="btn-cerrar" onClick={() => setConfirmarDesact(null)}>✕</button>
            </div>
            <div className="confirm-body">
              <p>¿Desactivar <strong>{confirmarDesact.nombre_empresa}</strong>?</p>
              <p className="confirm-note">
                Sus ejecutivos perderán acceso. Los datos se conservan y se puede reactivar en cualquier momento.
              </p>
            </div>
            <div className="form-actions" style={{ padding: '0 24px 20px' }}>
              <button type="button" className="btn-secondary" onClick={() => setConfirmarDesact(null)}>Cancelar</button>
              <button type="button" className="btn-danger" onClick={desactivar}>Desactivar</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal Confirmar Eliminar (soft delete) ── */}
      {confirmarEliminar && (
        <div className="adm-overlay" onClick={() => setConfirmarEliminar(null)}>
          <div className="adm-modal sm" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>🗑 Eliminar cliente</h2>
              <button type="button" className="btn-cerrar" onClick={() => setConfirmarEliminar(null)}>✕</button>
            </div>
            <div className="confirm-body">
              <p>¿Eliminar <strong>{confirmarEliminar.nombre_empresa}</strong>?</p>
              <p className="confirm-note">
                El cliente desaparecerá del listado, pero la data subyacente (proyectos, viviendas, casos)
                NO se borra. Lo puedes recuperar desde la pestaña "🗑 Eliminadas".
              </p>
              <p className="confirm-note" style={{ color: 'var(--vera-orange)' }}>
                Para borrado permanente irreversible es necesario hacerlo manualmente desde la base de datos.
              </p>
            </div>
            <div className="form-actions" style={{ padding: '0 24px 20px' }}>
              <button type="button" className="btn-secondary" onClick={() => setConfirmarEliminar(null)}>Cancelar</button>
              <button type="button" className="btn-danger" onClick={() => eliminar(confirmarEliminar)}>Eliminar</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Drawer detalle ── */}
      {drawerInmId && (
        <AdminInmobiliariaDrawer
          inmId={drawerInmId}
          onClose={() => setDrawerInmId(null)}
          onNavegar={onNavegar}
          onEditar={(inm) => { setDrawerInmId(null); abrirEditar(inm); }}
        />
      )}
    </div>
  );
}
