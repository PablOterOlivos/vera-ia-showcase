import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { runQuery } from '../../lib/supabaseQuery';
import { formatRUT } from '../../lib/rut';
import { capitalizarNombre } from '../../lib/nombre';
import { descargarPlantillaPropietarios } from '../../lib/plantillaPropietarios';
import './admin.css';

// ── CSV download helper ────────────────────────────────────────────────────

function csvEscape(v) {
  const s = String(v ?? '');
  return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
}

// La plantilla CSV se compone en src/lib/plantillaPropietarios.js para
// que el wizard de onboarding superadmin descargue exactamente el mismo
// formato. Mantener ac\u00E1 un alias local para no tocar los call sites.
const descargarPlantilla = descargarPlantillaPropietarios;

function exportarPropietarios(propietarios, inmNombre) {
  if (!propietarios.length) return;
  const rows = [
    ['nombre_completo', 'rut', 'email', 'telefono', 'codigo_vivienda', 'proyecto_edificio', 'canal_ingreso', 'fecha_registro', 'notas'],
    ...propietarios.map(p => [
      p.nombre_completo             ?? '',
      p.rut                         ?? '',
      p.email                       ?? '',
      p.telefono                    ?? '',
      p.vivienda?.codigo_vivienda   ?? '',
      p.vivienda?.proyecto_edificio ?? '',
      p.canal_ingreso               ?? '',
      p.fecha_registro              ?? '',
      p.notas                       ?? '',
    ]),
  ];
  const csv  = rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  const slug = inmNombre ? `_${inmNombre.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
  const fecha = new Date().toISOString().slice(0, 10);
  a.href = url; a.download = `propietarios${slug}_${fecha}.csv`; a.click();
  URL.revokeObjectURL(url);
}

// ── CSV utilities ──────────────────────────────────────────────────────────

const HEADER_MAP = {
  nombre_completo: 'nombre_completo', nombre: 'nombre_completo',
  'nombre completo': 'nombre_completo',
  rut: 'rut',
  email: 'email', correo: 'email',
  telefono: 'telefono', teléfono: 'telefono', fono: 'telefono',
  codigo_vivienda: 'codigo_vivienda', codigo: 'codigo_vivienda',
  'código vivienda': 'codigo_vivienda', vivienda: 'codigo_vivienda',
  canal_ingreso: 'canal_ingreso', canal: 'canal_ingreso',
  fecha_registro: 'fecha_registro', 'fecha registro': 'fecha_registro',
  notas: 'notas', nota: 'notas', observaciones: 'notas',
};

function normHeader(h) {
  return h.trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/"/g, '');
}

function parseCsvLine(line) {
  const res = []; let cur = ''; let inQ = false;
  for (const c of line) {
    if (c === '"') { inQ = !inQ; }
    else if (c === ',' && !inQ) { res.push(cur); cur = ''; }
    else { cur += c; }
  }
  res.push(cur);
  return res;
}

function parseFecha(raw) {
  if (!raw?.trim()) return null;
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return false;
}

function parseCsv(text, viviendasMap) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) {
    return { rows: [], stats: { total: 0, ok: 0, warn: 0, err: 0 }, error: 'El archivo está vacío o solo tiene encabezados.' };
  }

  const rawHdrs = parseCsvLine(lines[0]).map(normHeader);
  const hdrs = rawHdrs.map(h => HEADER_MAP[h] ?? h);

  if (!hdrs.includes('nombre_completo')) {
    return {
      rows: [], stats: { total: 0, ok: 0, warn: 0, err: 0 },
      error: `Falta columna requerida "nombre_completo". Columnas encontradas: ${rawHdrs.join(', ')}`,
    };
  }

  const rows = [];
  let ok = 0, warn = 0, err = 0;

  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    const raw = {};
    hdrs.forEach((h, idx) => { raw[h] = (cells[idx] ?? '').trim(); });

    const errors = [];
    const warnings = [];

    if (!raw.nombre_completo) errors.push('Nombre requerido');

    let fecha_registro = null;
    if (raw.fecha_registro) {
      const parsed = parseFecha(raw.fecha_registro);
      if (parsed === false) errors.push(`Fecha inválida: "${raw.fecha_registro}"`);
      else fecha_registro = parsed;
    }

    let vivienda_id = null;
    if (raw.codigo_vivienda) {
      vivienda_id = viviendasMap[raw.codigo_vivienda] ?? null;
      if (!vivienda_id) warnings.push(`Vivienda "${raw.codigo_vivienda}" no encontrada — se dejará sin asignar`);
    }

    const hasErr = errors.length > 0;
    if (hasErr) err++;
    else if (warnings.length > 0) warn++;
    else ok++;

    rows.push({
      _row: i,
      _errors: errors,
      _warnings: warnings,
      _valid: !hasErr,
      nombre_completo:  raw.nombre_completo || '',
      rut:              raw.rut             || null,
      email:            raw.email           || null,
      telefono:         raw.telefono        || null,
      canal_ingreso:    raw.canal_ingreso   || null,
      fecha_registro,
      notas:            raw.notas           || null,
      vivienda_id,
      _codigo_vivienda: raw.codigo_vivienda || null,
    });
  }

  return { rows, stats: { total: rows.length, ok, warn, err }, error: null };
}

// ── Constants ──────────────────────────────────────────────────────────────

const FORM_VACIO = {
  nombre_completo: '', rut: '', email: '', telefono: '',
  canal_ingreso: '', fecha_registro: '', notas: '', vivienda_id: '',
};

const CANALES = ['app', 'web', 'presencial', 'teléfono', 'correo', 'otro'];

// ── Component ──────────────────────────────────────────────────────────────

export default function AdminPropietarios({ inmInicialId = null }) {
  const [inms,   setInms]   = useState([]);
  const [inmSel, setInmSel] = useState('');

  const [propietarios, setPropietarios] = useState([]);
  const [viviendas,    setViviendas]    = useState([]);
  const [loading,      setLoading]      = useState(false);
  const [error,        setError]        = useState(null);

  const [busqueda,   setBusqueda]   = useState('');
  const [proyFiltro, setProyFiltro] = useState(null);

  const [showForm,      setShowForm]      = useState(false);
  const [editando,      setEditando]      = useState(null);
  const [form,          setForm]          = useState(FORM_VACIO);
  const [saving,        setSaving]        = useState(false);
  const [formError,     setFormError]     = useState(null);
  const [confirmarElim, setConfirmarElim] = useState(null);

  const [showCSV,      setShowCSV]      = useState(false);
  const [csvParsed,    setCsvParsed]    = useState(null);
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvImported,  setCsvImported]  = useState(null);
  const fileRef = useRef(null);

  // ── Load inmobiliarias ────────────────────────────────────────────────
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
          setInmSel(inmInicialId);
        } else if (data?.length) {
          setInmSel(data[0].id);
        }
      })
      .catch(e => setError(e.message));
  }, []); // eslint-disable-line

  // ── Load propietarios + viviendas ─────────────────────────────────────
  const cargar = useCallback(async () => {
    if (!inmSel) return;
    setLoading(true);
    setError(null);
    try {
      const [props, vivs] = await Promise.all([
        runQuery('propietarios', supabase
          .from('propietarios')
          .select('*, vivienda:viviendas!inner(id, codigo_vivienda, proyecto_edificio, inmobiliaria_id)')
          .eq('viviendas.inmobiliaria_id', inmSel)
          .order('nombre_completo', { ascending: true })
        ),
        runQuery('viviendas_selector', supabase
          .from('viviendas')
          .select('id, codigo_vivienda, proyecto_edificio')
          .eq('inmobiliaria_id', inmSel)
          .order('proyecto_edificio', { ascending: true })
          .order('codigo_vivienda',   { ascending: true })
        ),
      ]);
      setPropietarios(props || []);
      setViviendas(vivs   || []);
      setProyFiltro(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [inmSel]);

  useEffect(() => { cargar(); }, [cargar]);

  // ── Derived ───────────────────────────────────────────────────────────
  const proyectos = useMemo(() =>
    [...new Set((propietarios || [])
      .map(p => p.vivienda?.proyecto_edificio)
      .filter(Boolean))].sort()
  , [propietarios]);

  const filtrados = useMemo(() => {
    let list = propietarios;
    if (proyFiltro) list = list.filter(p => p.vivienda?.proyecto_edificio === proyFiltro);
    if (busqueda.trim()) {
      const q = busqueda.toLowerCase();
      list = list.filter(p =>
        p.nombre_completo?.toLowerCase().includes(q) ||
        p.rut?.toLowerCase().includes(q) ||
        p.email?.toLowerCase().includes(q) ||
        p.vivienda?.codigo_vivienda?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [propietarios, proyFiltro, busqueda]);

  // ── CRUD ──────────────────────────────────────────────────────────────
  const abrirCrear = () => {
    setEditando(null); setForm(FORM_VACIO); setFormError(null); setShowForm(true);
  };

  const abrirEditar = (p) => {
    setEditando(p);
    setForm({
      nombre_completo: p.nombre_completo || '',
      rut:             p.rut             || '',
      email:           p.email           || '',
      telefono:        p.telefono        || '',
      canal_ingreso:   p.canal_ingreso   || '',
      fecha_registro:  p.fecha_registro  || '',
      notas:           p.notas           || '',
      vivienda_id:     p.vivienda_id     || '',
    });
    setFormError(null);
    setShowForm(true);
  };

  const cerrarForm = () => {
    setShowForm(false); setEditando(null); setForm(FORM_VACIO); setFormError(null);
  };

  const setField = (f) => (e) => setForm(prev => ({ ...prev, [f]: e.target.value }));

  const guardar = async (e) => {
    e.preventDefault();
    if (!form.nombre_completo.trim()) { setFormError('El nombre es obligatorio.'); return; }
    setSaving(true); setFormError(null);
    try {
      const payload = {
        nombre_completo: form.nombre_completo.trim(),
        rut:             form.rut.trim()        || null,
        email:           form.email.trim()      || null,
        telefono:        form.telefono.trim()   || null,
        canal_ingreso:   form.canal_ingreso     || null,
        fecha_registro:  form.fecha_registro    || null,
        notas:           form.notas.trim()      || null,
        vivienda_id:     form.vivienda_id       || null,
      };
      if (editando) {
        await runQuery('actualizar propietario', supabase
          .from('propietarios').update(payload).eq('id', editando.id));
      } else {
        await runQuery('crear propietario', supabase
          .from('propietarios').insert(payload));
      }
      cerrarForm();
      cargar();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const eliminar = async () => {
    if (!confirmarElim) return;
    try {
      await runQuery('eliminar propietario', supabase
        .from('propietarios').delete().eq('id', confirmarElim.id));
      setConfirmarElim(null);
      cargar();
    } catch (err) {
      setError(err.message);
      setConfirmarElim(null);
    }
  };

  // ── CSV ───────────────────────────────────────────────────────────────
  const viviendasMap = useMemo(() => {
    const m = {};
    viviendas.forEach(v => { m[v.codigo_vivienda] = v.id; });
    return m;
  }, [viviendas]);

  const abrirCSV = () => { setCsvParsed(null); setCsvImported(null); setShowCSV(true); };
  const cerrarCSV = () => {
    setShowCSV(false); setCsvParsed(null); setCsvImported(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setCsvParsed(parseCsv(ev.target.result, viviendasMap));
    reader.readAsText(file, 'UTF-8');
  };

  const importarCSV = async () => {
    if (!csvParsed) return;
    const toInsert = csvParsed.rows.filter(r => r._valid);
    if (!toInsert.length) return;
    setCsvImporting(true);
    try {
      const payload = toInsert.map(
        ({ _row, _errors, _warnings, _valid, _codigo_vivienda, ...rest }) => rest
      );
      await runQuery('importar propietarios', supabase.from('propietarios').insert(payload));
      setCsvImported(toInsert.length);
      cargar();
    } catch (err) {
      setCsvParsed(prev => ({ ...prev, error: err.message }));
    } finally {
      setCsvImporting(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────
  const inmObj = inms.find(i => i.id === inmSel);

  return (
    <div>
      {/* ── Toolbar ── */}
      <div className="adm-toolbar">
        <div className="adm-toolbar-left">
          <select
            className="adm-select"
            value={inmSel}
            onChange={e => { setInmSel(e.target.value); setBusqueda(''); }}
          >
            <option value="" disabled>— Selecciona inmobiliaria —</option>
            {inms.map(i => <option key={i.id} value={i.id}>{i.nombre_empresa}</option>)}
          </select>

          {inmSel && (
            <label className="adm-search">
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" strokeWidth="1.5"/>
                <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
              </svg>
              <input
                type="text"
                placeholder="Buscar propietario…"
                value={busqueda}
                onChange={e => setBusqueda(e.target.value)}
              />
            </label>
          )}
        </div>

        {inmSel && (
          <div className="adm-toolbar-right">
            <button type="button" className="btn-secondary" onClick={descargarPlantilla} title="Descargar plantilla CSV">↓ Plantilla</button>
            <button
              className="btn-secondary"
              onClick={() => exportarPropietarios(filtrados, inms.find(i => i.id === inmSel)?.nombre_empresa)}
              disabled={!filtrados.length}
              title={`Exportar ${filtrados.length} propietario${filtrados.length !== 1 ? 's' : ''} a CSV`}
            >
              ↓ Exportar{filtrados.length ? ` (${filtrados.length})` : ''}
            </button>
            <button type="button" className="btn-secondary" onClick={abrirCSV}>↑ Importar CSV</button>
            <button type="button" className="btn-primary"   onClick={abrirCrear}>+ Nuevo Propietario</button>
          </div>
        )}
      </div>

      {/* ── Project chips ── */}
      {inmSel && proyectos.length > 1 && !busqueda && (
        <div className="proy-chips">
          <button
            className={`proy-chip${proyFiltro === null ? ' active' : ''}`}
            onClick={() => setProyFiltro(null)}
          >
            Todos ({propietarios.length})
          </button>
          {proyectos.map(p => (
            <button
              key={p}
              className={`proy-chip${proyFiltro === p ? ' active' : ''}`}
              onClick={() => setProyFiltro(proyFiltro === p ? null : p)}
            >
              {p} ({propietarios.filter(pr => pr.vivienda?.proyecto_edificio === p).length})
            </button>
          ))}
        </div>
      )}

      {/* ── Stats ── */}
      {inmSel && !loading && propietarios.length > 0 && (
        <div className="proy-stats">
          <span className="proy-stat-item">
            <strong>{propietarios.length}</strong> propietario{propietarios.length !== 1 ? 's' : ''}
          </span>
          {proyectos.length > 0 && (
            <>
              <span className="proy-stat-sep">·</span>
              <span className="proy-stat-item">
                <strong>{proyectos.length}</strong> proyecto{proyectos.length !== 1 ? 's' : ''}
              </span>
            </>
          )}
        </div>
      )}

      {/* ── Error ── */}
      {error && (
        <div className="adm-error">
          ⚠ {error}
          <button type="button" onClick={() => { setError(null); cargar(); }}>Reintentar</button>
        </div>
      )}

      {/* ── Main content ── */}
      {!inmSel ? (
        <div className="adm-empty">Selecciona una inmobiliaria para ver sus propietarios.</div>
      ) : loading ? (
        <div className="adm-loading">Cargando propietarios…</div>
      ) : propietarios.length === 0 ? (
        <div className="adm-empty">
          <div style={{ fontSize: 32, marginBottom: 12 }}>👥</div>
          <div style={{ fontWeight: 600, color: 'var(--ink-700)', marginBottom: 6 }}>Sin propietarios</div>
          <div style={{ fontSize: 12, color: 'var(--ink-400)', marginBottom: 14 }}>
            {inmObj?.nombre_empresa} aún no tiene propietarios registrados.
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <button type="button" className="btn-secondary" onClick={descargarPlantilla}>↓ Plantilla</button>
            <button type="button" className="btn-secondary" onClick={abrirCSV}>↑ Importar CSV</button>
            <button type="button" className="btn-primary"   onClick={abrirCrear}>+ Nuevo Propietario</button>
          </div>
        </div>
      ) : filtrados.length === 0 ? (
        <div className="adm-empty">No hay propietarios que coincidan con la búsqueda.</div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>RUT</th>
                <th>Contacto</th>
                <th>Vivienda</th>
                <th>Proyecto</th>
                <th>Canal</th>
                <th>Registro</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map(p => (
                <tr key={p.id}>
                  <td className="td-strong">{p.nombre_completo}</td>
                  <td>{p.rut || <span className="cell-empty">—</span>}</td>
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {p.email    && <span style={{ fontSize: 11.5 }}>{p.email}</span>}
                      {p.telefono && <span style={{ fontSize: 11, color: 'var(--ink-400)' }}>{p.telefono}</span>}
                      {!p.email && !p.telefono && <span className="cell-empty">—</span>}
                    </div>
                  </td>
                  <td>
                    {p.vivienda
                      ? <span className="adm-badge tipo">{p.vivienda.codigo_vivienda}</span>
                      : <span className="cell-empty">—</span>}
                  </td>
                  <td style={{ fontSize: 11.5 }}>
                    {p.vivienda?.proyecto_edificio || <span className="cell-empty">—</span>}
                  </td>
                  <td>
                    {p.canal_ingreso
                      ? <span className="adm-badge inactivo" style={{ textTransform: 'capitalize' }}>{p.canal_ingreso}</span>
                      : <span className="cell-empty">—</span>}
                  </td>
                  <td className="td-date">
                    {p.fecha_registro
                      ? new Date(p.fecha_registro + 'T12:00:00').toLocaleDateString('es-CL', {
                          day: 'numeric', month: 'short', year: '2-digit',
                        })
                      : <span className="cell-empty">—</span>}
                  </td>
                  <td>
                    <div className="td-actions">
                      <button type="button" className="btn-row" onClick={() => abrirEditar(p)}>Editar</button>
                      <button type="button" className="btn-row danger" onClick={() => setConfirmarElim(p)}>Eliminar</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Modal: Formulario ── */}
      {showForm && (
        <div className="adm-overlay" onClick={cerrarForm}>
          <div className="adm-modal" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>{editando ? 'Editar Propietario' : 'Nuevo Propietario'}</h2>
              <button type="button" className="btn-cerrar" onClick={cerrarForm}>✕</button>
            </div>
            <form className="adm-form" onSubmit={guardar}>
              <div className="form-grid">
                <div className="form-group span-2">
                  <label>Nombre completo *</label>
                  <input
                    type="text"
                    value={form.nombre_completo}
                    onChange={(e) => setForm(prev => ({ ...prev, nombre_completo: capitalizarNombre(e.target.value) }))}
                    placeholder="Juan Pérez González"
                    autoFocus
                  />
                </div>
                <div className="form-group">
                  <label>RUT</label>
                  <input
                    type="text"
                    value={form.rut}
                    onChange={(e) => setForm(prev => ({ ...prev, rut: formatRUT(e.target.value) }))}
                    placeholder="12.345.678-9"
                  />
                </div>
                <div className="form-group">
                  <label>Vivienda</label>
                  <select value={form.vivienda_id} onChange={setField('vivienda_id')}>
                    <option value="">— Sin asignar —</option>
                    {viviendas.map(v => (
                      <option key={v.id} value={v.id}>
                        {v.codigo_vivienda}{v.proyecto_edificio ? ` · ${v.proyecto_edificio}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label>Email</label>
                  <input type="email" value={form.email} onChange={setField('email')} placeholder="juan@email.com" />
                </div>
                <div className="form-group">
                  <label>Teléfono</label>
                  <input type="text" value={form.telefono} onChange={setField('telefono')} placeholder="+56 9 1234 5678" />
                </div>
                <div className="form-group">
                  <label>Canal de ingreso</label>
                  <select value={form.canal_ingreso} onChange={setField('canal_ingreso')}>
                    <option value="">— No especificado —</option>
                    {CANALES.map(c => (
                      <option key={c} value={c} style={{ textTransform: 'capitalize' }}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label>Fecha de registro</label>
                  <input type="date" value={form.fecha_registro} onChange={setField('fecha_registro')} />
                </div>
                <div className="form-group span-2">
                  <label>Notas</label>
                  <textarea value={form.notas} onChange={setField('notas')} placeholder="Observaciones opcionales…" />
                </div>
              </div>

              {formError && <div className="form-error">{formError}</div>}

              <div className="form-actions">
                <button type="button" className="btn-secondary" onClick={cerrarForm}>Cancelar</button>
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear propietario'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Modal: Confirmar eliminar ── */}
      {confirmarElim && (
        <div className="adm-overlay" onClick={() => setConfirmarElim(null)}>
          <div className="adm-modal sm" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>Eliminar Propietario</h2>
              <button type="button" className="btn-cerrar" onClick={() => setConfirmarElim(null)}>✕</button>
            </div>
            <div className="confirm-body">
              <p>¿Eliminar a <strong>{confirmarElim.nombre_completo}</strong>?</p>
              <p className="confirm-note">
                Esta acción no se puede deshacer. Los casos asociados quedarán sin referencia al propietario.
              </p>
            </div>
            <div className="form-actions" style={{ padding: '0 24px 20px' }}>
              <button type="button" className="btn-secondary" onClick={() => setConfirmarElim(null)}>Cancelar</button>
              <button type="button" className="btn-danger" onClick={eliminar}>Eliminar</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: CSV Import ── */}
      {showCSV && (
        <div className="adm-overlay" onClick={cerrarCSV}>
          <div className="adm-modal" style={{ maxWidth: 680 }} onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>Importar Propietarios desde CSV</h2>
              <button type="button" className="btn-cerrar" onClick={cerrarCSV}>✕</button>
            </div>
            <div className="adm-form">

              {csvImported != null ? (
                <div style={{ textAlign: 'center', padding: '28px 0' }}>
                  <div style={{ fontSize: 44, marginBottom: 10 }}>✅</div>
                  <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-strong)', marginBottom: 6 }}>
                    {csvImported} propietario{csvImported !== 1 ? 's' : ''} importado{csvImported !== 1 ? 's' : ''}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-400)', marginBottom: 20 }}>
                    Los registros ya están disponibles en la tabla.
                  </div>
                  <button type="button" className="btn-primary" onClick={cerrarCSV}>Cerrar</button>
                </div>
              ) : (
                <>
                  <div className="form-group" style={{ marginBottom: 16 }}>
                    <label>Archivo CSV</label>
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".csv,text/csv"
                      onChange={handleFileChange}
                      style={{ fontSize: 12, color: 'var(--ink-900)', padding: '6px 0' }}
                    />
                    <span style={{ fontSize: 11, color: 'var(--ink-400)', marginTop: 4, lineHeight: 1.5 }}>
                      Requerida: <code style={{ background: 'var(--surface-100)', padding: '1px 4px', borderRadius: 3 }}>nombre_completo</code> ·
                      Opcionales: <code style={{ background: 'var(--surface-100)', padding: '1px 4px', borderRadius: 3 }}>rut, email, telefono, codigo_vivienda, canal_ingreso, fecha_registro, notas</code>
                    </span>
                  </div>

                  {csvParsed?.error && (
                    <div className="adm-error" style={{ marginBottom: 14 }}>⚠ {csvParsed.error}</div>
                  )}

                  {csvParsed && !csvParsed.error && (
                    <div className="csv-preview">
                      <div className="csv-stats">
                        <div className="csv-stat ok">
                          <span className="num">{csvParsed.stats.ok}</span>
                          <span className="lbl">Válidos</span>
                        </div>
                        <div className="csv-stat warn">
                          <span className="num">{csvParsed.stats.warn}</span>
                          <span className="lbl">Con aviso</span>
                        </div>
                        <div className="csv-stat err">
                          <span className="num">{csvParsed.stats.err}</span>
                          <span className="lbl">Con error</span>
                        </div>
                        <div className="csv-stat">
                          <span className="num">{csvParsed.stats.total}</span>
                          <span className="lbl">Total filas</span>
                        </div>
                      </div>

                      <div className="csv-table-wrap">
                        <table className="csv-table">
                          <thead>
                            <tr>
                              <th>#</th>
                              <th>Nombre</th>
                              <th>RUT</th>
                              <th>Email</th>
                              <th>Vivienda</th>
                              <th>Estado</th>
                            </tr>
                          </thead>
                          <tbody>
                            {csvParsed.rows.slice(0, 9).map(row => (
                              <tr key={row._row}>
                                <td style={{ color: 'var(--text-muted)' }}>{row._row}</td>
                                <td style={{ fontWeight: 500, color: 'var(--text-strong)' }}>
                                  {row.nombre_completo || <span style={{ color: 'var(--sev-critico)' }}>—</span>}
                                </td>
                                <td style={{ color: 'var(--text-soft)' }}>{row.rut || '—'}</td>
                                <td style={{ color: 'var(--text-soft)', fontSize: 11 }}>{row.email || '—'}</td>
                                <td style={{ color: 'var(--text-soft)' }}>{row._codigo_vivienda || '—'}</td>
                                <td>
                                  {row._errors.length > 0
                                    ? <span className="csv-status err">⛔ {row._errors[0]}</span>
                                    : row._warnings.length > 0
                                      ? <span className="csv-status warn">⚠ {row._warnings[0]}</span>
                                      : <span className="csv-status ok">✓ ok</span>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {csvParsed.rows.length > 9 && (
                          <div className="csv-table-more">… y {csvParsed.rows.length - 9} filas más</div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="form-actions" style={{ marginTop: 16 }}>
                    <button type="button" className="btn-secondary" onClick={cerrarCSV}>Cancelar</button>
                    {csvParsed && !csvParsed.error && csvParsed.stats.ok > 0 && (
                      <button type="button" className="btn-primary" disabled={csvImporting} onClick={importarCSV}>
                        {csvImporting
                          ? 'Importando…'
                          : `Importar ${csvParsed.stats.ok} propietario${csvParsed.stats.ok !== 1 ? 's' : ''}`}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
