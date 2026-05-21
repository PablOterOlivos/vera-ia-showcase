// SuperadminProveedores — CRUD del catálogo de proveedores certificados
// del marketplace de mantenciones (Sprint 14, Bloque A).
//
// El catálogo es transversal (no por inmobiliaria): cada proveedor está
// disponible para todos los clientes finales de Vera. La gestión vive en
// superadmin porque la certificación la hace Vera, no las inmobiliarias.
//
// Flujo de un proveedor en el sistema:
//   1. Superadmin lo da de alta (datos legales, ciudad, especialidades).
//   2. Queda con `certificado=false` hasta validación manual de credenciales.
//   3. Al certificar (botón "✓ Certificar"), se setea certificado=true +
//      certificado_at=NOW() y empieza a aparecer en solicitudes de cotización
//      del cliente que matcheen su ciudad + especialidad.
//   4. Acumula `trabajos_count` y `rating` con cada adjudicación cerrada.
//   5. Si comete una infracción, se desactiva (activo=false) — queda en BD
//      pero no se le mandan más solicitudes.

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { formatRUT, rutEsValido } from '../../lib/rut';
import { capitalizarNombre } from '../../lib/nombre';
import InfoTip from '../shared/InfoTip';
import './SuperadminProveedores.css';

// Lista canónica de especialidades. Coincide con `mantencion_tipos.categoria`
// para que el matching solicitud→proveedor sea directo. Si en el futuro
// agregamos categorías nuevas, sumar acá.
const ESPECIALIDADES = [
  'Eléctrico', 'Gas', 'Sanitario', 'Climatización', 'Ventilación',
  'Carpintería', 'Pintura', 'Pisos', 'Cielos', 'Cocina',
  'Hermeticidad', 'Impermeabilización', 'Estructura', 'Techumbre',
  'Quincallería', 'Seguridad',
];

const REGIONES_CHILE = [
  'Arica y Parinacota', 'Tarapacá', 'Antofagasta', 'Atacama', 'Coquimbo',
  'Valparaíso', 'Metropolitana', "O'Higgins", 'Maule', 'Ñuble', 'Biobío',
  'Araucanía', 'Los Ríos', 'Los Lagos', 'Aysén', 'Magallanes',
];

const FORM_VACIO = {
  nombre:       '',
  rut:          '',
  email:        '',
  telefono:     '',
  ciudad:       '',
  region:       'Metropolitana',
  notas:        '',
  especialidades: [],   // subset de ESPECIALIDADES
};

// ── Utils ──────────────────────────────────────────────────────────────
function fechaCorta(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-CL', {
    day: 'numeric', month: 'short', year: '2-digit',
  });
}
function pluralTrab(n) {
  return n === 1 ? '1 trabajo' : `${n} trabajos`;
}

export default function SuperadminProveedores() {
  const [lista, setLista]       = useState([]);
  const [especs, setEspecs]     = useState({});  // { proveedor_id: ['Gas', ...] }
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState(null);

  // Filtros
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro]     = useState('todos'); // todos | certificados | pendientes | inactivos
  const [fEspec, setFEspec]     = useState('todas');

  // Formulario
  const [showForm, setShowForm] = useState(false);
  const [editando, setEditando] = useState(null);
  const [form, setForm]         = useState(FORM_VACIO);
  const [saving, setSaving]     = useState(false);
  const [formError, setFormError] = useState(null);

  // Modales de confirmación
  const [confirmar, setConfirmar] = useState(null);  // { tipo, proveedor }

  // Flash
  const [flash, setFlash] = useState(null);
  const showFlash = (msg, tipo = 'ok') => {
    setFlash({ msg, tipo });
    setTimeout(() => setFlash(null), 3000);
  };

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [{ data: proveedores, error: errP }, { data: especialidades, error: errE }] = await Promise.all([
        supabase.from('proveedores').select('*').order('created_at', { ascending: false }),
        supabase.from('proveedor_especialidades').select('proveedor_id, categoria'),
      ]);
      if (errP) throw errP;
      if (errE) throw errE;

      // Agrupar especialidades por proveedor
      const mapaEspecs = {};
      (especialidades || []).forEach(e => {
        if (!mapaEspecs[e.proveedor_id]) mapaEspecs[e.proveedor_id] = [];
        mapaEspecs[e.proveedor_id].push(e.categoria);
      });

      setLista(proveedores || []);
      setEspecs(mapaEspecs);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  // ── Form: abrir/cerrar/submit ────────────────────────────────────────
  function abrirCrear() {
    setForm(FORM_VACIO);
    setEditando(null);
    setFormError(null);
    setShowForm(true);
  }

  function abrirEditar(p) {
    setForm({
      nombre:         p.nombre || '',
      rut:            p.rut || '',
      email:          p.email || '',
      telefono:       p.telefono || '',
      ciudad:         p.ciudad || '',
      region:         p.region || 'Metropolitana',
      notas:          p.notas || '',
      especialidades: especs[p.id] || [],
    });
    setEditando(p);
    setFormError(null);
    setShowForm(true);
  }

  function cerrarForm() {
    setShowForm(false);
    setEditando(null);
    setForm(FORM_VACIO);
    setFormError(null);
  }

  function toggleEspec(cat) {
    setForm(f => ({
      ...f,
      especialidades: f.especialidades.includes(cat)
        ? f.especialidades.filter(c => c !== cat)
        : [...f.especialidades, cat],
    }));
  }

  async function guardar(e) {
    e.preventDefault();
    if (!form.nombre.trim())         { setFormError('El nombre es obligatorio.'); return; }
    if (!form.rut.trim())            { setFormError('El RUT es obligatorio.'); return; }
    if (!rutEsValido(form.rut))      { setFormError('El RUT no parece válido.'); return; }
    if (!form.ciudad.trim())         { setFormError('La ciudad es obligatoria (matching por ubicación).'); return; }
    if (form.especialidades.length === 0) { setFormError('Selecciona al menos una especialidad.'); return; }

    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        nombre:   form.nombre.trim(),
        rut:      form.rut.trim(),
        email:    form.email.trim().toLowerCase() || null,
        telefono: form.telefono.trim() || null,
        ciudad:   form.ciudad.trim(),
        region:   form.region,
        notas:    form.notas.trim() || null,
      };

      let proveedorId;
      if (editando) {
        const { error: err } = await supabase
          .from('proveedores').update(payload).eq('id', editando.id);
        if (err) throw err;
        proveedorId = editando.id;
      } else {
        const { data, error: err } = await supabase
          .from('proveedores')
          .insert({ ...payload, certificado: false, activo: true, rating: 0, trabajos_count: 0 })
          .select('id').single();
        if (err) throw err;
        proveedorId = data.id;
      }

      // Sync especialidades: borra todas y reinserta. Es N filas pequeñas,
      // simple y correcto. No vale la pena calcular el diff.
      await supabase.from('proveedor_especialidades').delete().eq('proveedor_id', proveedorId);
      if (form.especialidades.length > 0) {
        const filas = form.especialidades.map(cat => ({
          proveedor_id: proveedorId,
          categoria:    cat,
        }));
        const { error: errE } = await supabase.from('proveedor_especialidades').insert(filas);
        if (errE) throw errE;
      }

      cerrarForm();
      cargar();
      showFlash(editando ? `✓ "${payload.nombre}" actualizado` : `✓ "${payload.nombre}" creado`);
    } catch (e) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  }

  // ── Acciones rápidas ────────────────────────────────────────────────
  async function certificar(p) {
    try {
      const { error: err } = await supabase
        .from('proveedores')
        .update({ certificado: true, certificado_at: new Date().toISOString() })
        .eq('id', p.id);
      if (err) throw err;
      cargar();
      showFlash(`✓ "${p.nombre}" certificado`);
    } catch (e) { showFlash(`Error: ${e.message}`, 'error'); }
  }

  async function descertificar(p) {
    try {
      const { error: err } = await supabase
        .from('proveedores')
        .update({ certificado: false, certificado_at: null })
        .eq('id', p.id);
      if (err) throw err;
      setConfirmar(null);
      cargar();
      showFlash(`"${p.nombre}" pasó a pendiente`);
    } catch (e) { showFlash(`Error: ${e.message}`, 'error'); }
  }

  async function desactivar(p) {
    try {
      const { error: err } = await supabase
        .from('proveedores').update({ activo: false }).eq('id', p.id);
      if (err) throw err;
      setConfirmar(null);
      cargar();
      showFlash(`"${p.nombre}" desactivado`);
    } catch (e) { showFlash(`Error: ${e.message}`, 'error'); }
  }

  async function reactivar(p) {
    try {
      const { error: err } = await supabase
        .from('proveedores').update({ activo: true }).eq('id', p.id);
      if (err) throw err;
      cargar();
      showFlash(`"${p.nombre}" reactivado`);
    } catch (e) { showFlash(`Error: ${e.message}`, 'error'); }
  }

  // ── Filtrado ─────────────────────────────────────────────────────────
  const visible = useMemo(() => {
    return lista.filter(p => {
      if (filtro === 'certificados' && !(p.certificado && p.activo))   return false;
      if (filtro === 'pendientes'   && !(!p.certificado && p.activo))  return false;
      if (filtro === 'inactivos'    && p.activo !== false)             return false;
      if (fEspec !== 'todas' && !(especs[p.id] || []).includes(fEspec)) return false;
      if (busqueda.trim()) {
        const q = busqueda.toLowerCase();
        const blob = `${p.nombre} ${p.rut} ${p.email} ${p.ciudad} ${p.region}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  }, [lista, especs, filtro, fEspec, busqueda]);

  const counts = useMemo(() => ({
    total:         lista.length,
    certificados:  lista.filter(p => p.certificado && p.activo).length,
    pendientes:    lista.filter(p => !p.certificado && p.activo).length,
    inactivos:     lista.filter(p => p.activo === false).length,
  }), [lista]);

  return (
    <div className="spv-root">
      <header className="spv-header">
        <div>
          <h2 className="spv-titulo">🔧 Proveedores del marketplace</h2>
          <p className="spv-sub">
            Catálogo de empresas y profesionales que pueden cotizar mantenciones
            de los clientes. La certificación la hace Vera tras validar credenciales;
            solo proveedores certificados aparecen en las solicitudes de cotización.
          </p>
        </div>
        <button type="button" className="spv-btn-primary" onClick={abrirCrear}>
          + Nuevo proveedor
        </button>
      </header>

      {flash && <div className={`spv-flash spv-flash--${flash.tipo}`}>{flash.msg}</div>}
      {error && <div className="spv-error">⚠ {error}</div>}

      {/* Filtros */}
      <div className="spv-toolbar">
        <div className="spv-tabs">
          {[
            { id: 'todos',         label: 'Todos',          n: counts.total },
            { id: 'certificados',  label: '✓ Certificados', n: counts.certificados },
            { id: 'pendientes',    label: '⏳ Pendientes',   n: counts.pendientes },
            { id: 'inactivos',     label: 'Inactivos',      n: counts.inactivos },
          ].map(t => (
            <button
              key={t.id}
              type="button"
              className={`spv-tab${filtro === t.id ? ' active' : ''}`}
              onClick={() => setFiltro(t.id)}
            >
              {t.label} ({t.n})
            </button>
          ))}
        </div>
        <div className="spv-filtros-extra">
          <select value={fEspec} onChange={e => setFEspec(e.target.value)}>
            <option value="todas">Toda especialidad</option>
            {ESPECIALIDADES.map(e => <option key={e} value={e}>{e}</option>)}
          </select>
          <input
            type="search"
            placeholder="Buscar por nombre, RUT, ciudad…"
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
          />
        </div>
      </div>

      {/* Tabla */}
      {loading ? (
        <div className="spv-empty">Cargando proveedores…</div>
      ) : visible.length === 0 ? (
        <div className="spv-empty">
          {lista.length === 0
            ? 'Sin proveedores registrados todavía. Usa "+ Nuevo proveedor" para sumar el primero.'
            : 'Ningún proveedor coincide con los filtros actuales.'}
        </div>
      ) : (
        <div className="spv-table-wrap">
          <table className="spv-table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>RUT</th>
                <th>Especialidades</th>
                <th>Ciudad / Región</th>
                <th style={{ textAlign: 'right' }}>Trabajos</th>
                <th style={{ textAlign: 'right' }}>Rating <InfoTip text="Promedio de las calificaciones del cliente al cierre de cada trabajo. Escala 1-5." /></th>
                <th>Estado</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map(p => {
                const cats        = especs[p.id] || [];
                const filaInactiva = p.activo === false;
                return (
                  <tr key={p.id} style={filaInactiva ? { opacity: 0.55 } : undefined}>
                    <td className="spv-td-strong">
                      {p.nombre}
                      {p.email && <div className="spv-td-sub">{p.email}</div>}
                    </td>
                    <td>{p.rut}</td>
                    <td>
                      <div className="spv-cats">
                        {cats.length === 0
                          ? <span className="spv-cell-empty">—</span>
                          : cats.slice(0, 3).map(c => <span key={c} className="spv-cat-chip">{c}</span>)
                        }
                        {cats.length > 3 && <span className="spv-cat-mas">+{cats.length - 3}</span>}
                      </div>
                    </td>
                    <td>{p.ciudad || <span className="spv-cell-empty">—</span>}<div className="spv-td-sub">{p.region}</div></td>
                    <td style={{ textAlign: 'right' }}>{pluralTrab(p.trabajos_count || 0)}</td>
                    <td style={{ textAlign: 'right' }}>
                      {p.trabajos_count > 0
                        ? <strong>★ {Number(p.rating || 0).toFixed(1)}</strong>
                        : <span className="spv-cell-empty">Sin rating</span>}
                    </td>
                    <td>
                      {filaInactiva ? (
                        <span className="spv-badge spv-badge--inactivo">Inactivo</span>
                      ) : p.certificado ? (
                        <span className="spv-badge spv-badge--ok">
                          ✓ Certificado
                          <div className="spv-badge-sub">{fechaCorta(p.certificado_at)}</div>
                        </span>
                      ) : (
                        <span className="spv-badge spv-badge--pendiente">⏳ Pendiente</span>
                      )}
                    </td>
                    <td>
                      <div className="spv-acciones">
                        <button type="button" className="spv-btn-row" onClick={() => abrirEditar(p)}>Editar</button>
                        {!filaInactiva && !p.certificado && (
                          <button type="button" className="spv-btn-row spv-btn-row--ok"
                            onClick={() => certificar(p)}
                            title="Marca este proveedor como verificado y permite que reciba solicitudes."
                          >
                            ✓ Certificar
                          </button>
                        )}
                        {!filaInactiva && p.certificado && (
                          <button type="button" className="spv-btn-row"
                            onClick={() => setConfirmar({ tipo: 'descertificar', proveedor: p })}
                            title="Quita la certificación. Deja de recibir solicitudes."
                          >
                            Descertificar
                          </button>
                        )}
                        {filaInactiva
                          ? <button type="button" className="spv-btn-row" onClick={() => reactivar(p)}>Reactivar</button>
                          : <button type="button" className="spv-btn-row spv-btn-row--danger"
                              onClick={() => setConfirmar({ tipo: 'desactivar', proveedor: p })}>Desactivar</button>
                        }
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Modal: form crear/editar ── */}
      {showForm && (
        <div className="spv-overlay" onClick={() => !saving && cerrarForm()}>
          <div className="spv-modal" onClick={e => e.stopPropagation()}>
            <div className="spv-modal-header">
              <h3>{editando ? 'Editar proveedor' : 'Nuevo proveedor'}</h3>
              <button type="button" className="spv-modal-close" onClick={cerrarForm} disabled={saving}>✕</button>
            </div>
            <form onSubmit={guardar} className="spv-form">
              <div className="spv-form-grid">
                <div className="spv-form-grupo spv-form-grupo--span2">
                  <label>Nombre o razón social *</label>
                  <input
                    type="text"
                    value={form.nombre}
                    onChange={e => setForm(f => ({ ...f, nombre: capitalizarNombre(e.target.value) }))}
                    placeholder="Servicios El Rayo SpA"
                    autoFocus
                    required
                  />
                </div>
                <div className="spv-form-grupo">
                  <label>RUT *</label>
                  <input
                    type="text"
                    value={form.rut}
                    onChange={e => setForm(f => ({ ...f, rut: formatRUT(e.target.value) }))}
                    placeholder="76.123.456-7"
                    required
                  />
                </div>
                <div className="spv-form-grupo">
                  <label>Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                    placeholder="contacto@empresa.cl"
                  />
                </div>
                <div className="spv-form-grupo">
                  <label>Teléfono</label>
                  <input
                    type="tel"
                    value={form.telefono}
                    onChange={e => setForm(f => ({ ...f, telefono: e.target.value }))}
                    placeholder="+56 9 1234 5678"
                  />
                </div>
                <div className="spv-form-grupo">
                  <label>Ciudad *</label>
                  <input
                    type="text"
                    value={form.ciudad}
                    onChange={e => setForm(f => ({ ...f, ciudad: capitalizarNombre(e.target.value) }))}
                    placeholder="Las Condes"
                    required
                  />
                </div>
                <div className="spv-form-grupo">
                  <label>Región *</label>
                  <select
                    value={form.region}
                    onChange={e => setForm(f => ({ ...f, region: e.target.value }))}
                  >
                    {REGIONES_CHILE.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
                <div className="spv-form-grupo spv-form-grupo--span2">
                  <label>Especialidades * <span className="spv-form-hint">(elige una o más, deben coincidir con las categorías de las mantenciones)</span></label>
                  <div className="spv-especs">
                    {ESPECIALIDADES.map(c => (
                      <label key={c} className={`spv-espec-chip${form.especialidades.includes(c) ? ' active' : ''}`}>
                        <input
                          type="checkbox"
                          checked={form.especialidades.includes(c)}
                          onChange={() => toggleEspec(c)}
                        />
                        {c}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="spv-form-grupo spv-form-grupo--span2">
                  <label>Notas internas (no se muestran al cliente)</label>
                  <textarea
                    value={form.notas}
                    onChange={e => setForm(f => ({ ...f, notas: e.target.value }))}
                    placeholder="Cómo lo conociste, referencias, condiciones especiales…"
                    rows={2}
                  />
                </div>
              </div>

              {formError && <div className="spv-form-error">⚠ {formError}</div>}

              <div className="spv-form-actions">
                <button type="button" className="spv-btn-secondary" onClick={cerrarForm} disabled={saving}>
                  Cancelar
                </button>
                <button type="submit" className="spv-btn-primary" disabled={saving}>
                  {saving ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear proveedor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Modal: confirmar desactivar / descertificar ── */}
      {confirmar && (
        <div className="spv-overlay" onClick={() => setConfirmar(null)}>
          <div className="spv-modal spv-modal--sm" onClick={e => e.stopPropagation()}>
            <div className="spv-modal-header">
              <h3>{confirmar.tipo === 'descertificar' ? 'Descertificar proveedor' : 'Desactivar proveedor'}</h3>
              <button type="button" className="spv-modal-close" onClick={() => setConfirmar(null)}>✕</button>
            </div>
            <div className="spv-modal-body">
              <p>
                {confirmar.tipo === 'descertificar'
                  ? <>¿Quitar la certificación de <strong>{confirmar.proveedor.nombre}</strong>? Dejará de recibir solicitudes hasta que se vuelva a certificar.</>
                  : <>¿Desactivar <strong>{confirmar.proveedor.nombre}</strong>? Dejará de aparecer en el catálogo. Las propuestas en curso no se cancelan automáticamente.</>}
              </p>
            </div>
            <div className="spv-form-actions">
              <button type="button" className="spv-btn-secondary" onClick={() => setConfirmar(null)}>Cancelar</button>
              <button
                type="button"
                className="spv-btn-danger"
                onClick={() => {
                  if (confirmar.tipo === 'descertificar') descertificar(confirmar.proveedor);
                  else desactivar(confirmar.proveedor);
                }}
              >
                {confirmar.tipo === 'descertificar' ? 'Descertificar' : 'Desactivar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
