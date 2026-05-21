import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { runQuery } from '../../lib/supabaseQuery';
import { capitalizarNombre } from '../../lib/nombre';
import './admin.css';

// ── RUT helpers ────────────────────────────────────────────────────────────

function limpiarRut(rut) {
  return rut.replace(/[^0-9kK]/g, '').toUpperCase();
}

function formatRut(rut) {
  const clean = limpiarRut(rut);
  if (clean.length < 2) return clean;
  const cuerpo = clean.slice(0, -1);
  const dv     = clean.slice(-1);
  return cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + dv;
}

function validarRut(rut) {
  const clean = limpiarRut(rut);
  if (clean.length < 2) return false;
  const cuerpo = clean.slice(0, -1);
  const dvIngresado = clean.slice(-1).toUpperCase();
  if (!/^\d+$/.test(cuerpo)) return false;

  let suma = 0;
  let multiplo = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += parseInt(cuerpo[i]) * multiplo;
    multiplo = multiplo === 7 ? 2 : multiplo + 1;
  }
  const dvEsperado = 11 - (suma % 11);
  const dvCalc = dvEsperado === 11 ? '0' : dvEsperado === 10 ? 'K' : String(dvEsperado);
  return dvCalc === dvIngresado;
}

// ── CSV helpers ────────────────────────────────────────────────────────────

function csvEscape(v) {
  const s = String(v ?? '');
  return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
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

const HEADER_MAP = {
  rut: 'rut', run: 'rut',
  nombre: 'nombre_completo', nombre_completo: 'nombre_completo', 'nombre completo': 'nombre_completo',
  telefono: 'telefono', fono: 'telefono', celular: 'telefono', teléfono: 'telefono',
  email: 'email', correo: 'email', 'e-mail': 'email',
  vivienda: 'codigo_vivienda', codigo_vivienda: 'codigo_vivienda', 'cod vivienda': 'codigo_vivienda',
  'codigo vivienda': 'codigo_vivienda', unidad: 'codigo_vivienda',
  fecha_escritura: 'fecha_escritura', 'fecha escritura': 'fecha_escritura', escritura: 'fecha_escritura',
};

function normHeader(h) {
  return h.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/"/g, '');
}

function parseFecha(raw) {
  if (!raw?.trim()) return null;
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return false;
}

function parseCsv(text, existingRuts = new Set(), viviendaMap = {}) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return { rows: [], stats: { total: 0, ok: 0, warn: 0, err: 0 }, error: 'El archivo está vacío o solo tiene encabezados.' };

  const rawHdrs = parseCsvLine(lines[0]).map(normHeader);
  const hdrs    = rawHdrs.map(h => HEADER_MAP[h] ?? h);

  if (!hdrs.includes('rut') || !hdrs.includes('nombre_completo')) {
    return {
      rows: [], stats: { total: 0, ok: 0, warn: 0, err: 0 },
      error: `Faltan columnas requeridas: "rut" y "nombre_completo". Encontradas: ${rawHdrs.join(', ')}`,
    };
  }

  const rows = [];
  let ok = 0, warn = 0, err = 0;
  const seenInFile = new Set();

  for (let i = 1; i < lines.length; i++) {
    const cells  = parseCsvLine(lines[i]);
    const raw    = {};
    hdrs.forEach((h, idx) => { raw[h] = (cells[idx] ?? '').trim(); });

    const errors   = [];
    const warnings = [];

    if (!raw.rut)           errors.push('RUT requerido');
    if (!raw.nombre_completo) errors.push('Nombre requerido');

    const rutLimpio = limpiarRut(raw.rut || '');
    if (raw.rut && !validarRut(raw.rut)) errors.push(`RUT inválido: "${raw.rut}"`);

    let fecha_escritura = null;
    if (raw.fecha_escritura) {
      const p = parseFecha(raw.fecha_escritura);
      if (p === false) warnings.push(`Fecha inválida: "${raw.fecha_escritura}" — se ignorará`);
      else fecha_escritura = p;
    }

    const isDupFile = rutLimpio && seenInFile.has(rutLimpio);
    const isDupDB   = rutLimpio && existingRuts.has(rutLimpio);
    if (isDupFile) warnings.push(`RUT "${formatRut(raw.rut)}" duplicado en el archivo`);
    if (isDupDB)   warnings.push(`RUT "${formatRut(raw.rut)}" ya existe — se omitirá`);

    // Resolve vivienda_id from codigo_vivienda
    const vivienda_id = raw.codigo_vivienda ? (viviendaMap[raw.codigo_vivienda.toUpperCase()] ?? null) : null;
    if (raw.codigo_vivienda && !vivienda_id) warnings.push(`Vivienda "${raw.codigo_vivienda}" no encontrada`);

    if (rutLimpio) seenInFile.add(rutLimpio);
    const hasErr = errors.length > 0;
    const skip   = isDupDB;

    if (hasErr)            err++;
    else if (skip)         warn++;
    else if (warnings.length > 0) warn++;
    else                   ok++;

    rows.push({
      _row: i, _errors: errors, _warnings: warnings, _valid: !hasErr && !skip, _skip: skip,
      rut:             raw.rut ? formatRut(raw.rut) : '',
      nombre_completo: raw.nombre_completo || '',
      telefono:        raw.telefono        || null,
      email:           raw.email           || null,
      codigo_vivienda: raw.codigo_vivienda || null,
      vivienda_id,
      fecha_escritura,
    });
  }

  return { rows, stats: { total: rows.length, ok, warn, err }, error: null };
}

function descargarPlantilla() {
  const rows = [
    ['rut', 'nombre_completo', 'telefono', 'email', 'codigo_vivienda', 'fecha_escritura'],
    ['12.345.678-9', 'Juan Pérez González', '+56912345678', 'juan@gmail.com', 'A101', '2023-06-01'],
    ['9.876.543-2',  'María López Soto',    '+56987654321', 'maria@gmail.com', 'A102', '2023-06-01'],
  ];
  const csv  = rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = 'plantilla_clientes.csv'; a.click();
  URL.revokeObjectURL(url);
}

// ── Component ──────────────────────────────────────────────────────────────

const FORM_VACIO = { rut: '', nombre_completo: '', telefono: '', email: '', codigo_vivienda: '', fecha_escritura: '' };

export default function AdminClientes({ inmInicialId = null }) {
  const [inms,    setInms]    = useState([]);
  const [inmSel,  setInmSel]  = useState('');
  const [clientes, setClientes] = useState([]);
  const [loading,  setLoading] = useState(false);
  const [error,    setError]   = useState(null);
  const [busqueda, setBusqueda] = useState('');

  // Viviendas map (codigo → id) for CSV import and autocomplete
  const [viviendaMap, setViviendaMap] = useState({});

  // Form
  const [showForm,  setShowForm]  = useState(false);
  const [editando,  setEditando]  = useState(null);
  const [form,      setForm]      = useState(FORM_VACIO);
  const [saving,    setSaving]    = useState(false);
  const [formError, setFormError] = useState(null);
  const [rutError,  setRutError]  = useState(null);

  // CSV
  const [showCSV,      setShowCSV]      = useState(false);
  const [csvParsed,    setCsvParsed]    = useState(null);
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvImported,  setCsvImported]  = useState(null);
  const fileRef = useRef(null);

  // ── Load ──────────────────────────────────────────────────────────────
  useEffect(() => {
    runQuery('inms', supabase.from('inmobiliarias').select('id, nombre_empresa').eq('activo', true).order('nombre_empresa'))
      .then(data => {
        setInms(data || []);
        const sel = inmInicialId && data?.some(i => i.id === inmInicialId) ? inmInicialId : data?.[0]?.id ?? '';
        setInmSel(sel);
      })
      .catch(e => setError(e.message));
  }, []); // eslint-disable-line

  const cargar = useCallback(async () => {
    if (!inmSel) return;
    setLoading(true); setError(null);
    try {
      const [cli, viv] = await Promise.all([
        runQuery('clientes', supabase
          .from('clientes')
          .select('id, rut, nombre_completo, telefono, email, fecha_escritura, vivienda:viviendas(codigo_vivienda, proyecto_edificio, direccion)')
          .eq('inmobiliaria_id', inmSel)
          .order('nombre_completo')
        ),
        runQuery('viviendas', supabase
          .from('viviendas')
          .select('id, codigo_vivienda')
          .eq('inmobiliaria_id', inmSel)
        ),
      ]);
      setClientes(cli || []);
      const vmap = {};
      (viv || []).forEach(v => { vmap[v.codigo_vivienda.toUpperCase()] = v.id; });
      setViviendaMap(vmap);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [inmSel]);

  useEffect(() => { cargar(); }, [cargar]);

  const filtrados = useMemo(() => {
    if (!busqueda.trim()) return clientes;
    const q = busqueda.toLowerCase();
    return clientes.filter(c =>
      c.nombre_completo?.toLowerCase().includes(q) ||
      c.rut?.toLowerCase().includes(q) ||
      c.email?.toLowerCase().includes(q) ||
      c.telefono?.includes(q) ||
      c.vivienda?.codigo_vivienda?.toLowerCase().includes(q)
    );
  }, [clientes, busqueda]);

  // ── CRUD ──────────────────────────────────────────────────────────────
  const abrirCrear = () => { setEditando(null); setForm(FORM_VACIO); setFormError(null); setRutError(null); setShowForm(true); };
  const abrirEditar = (c) => {
    setEditando(c);
    setForm({
      rut:             c.rut             || '',
      nombre_completo: c.nombre_completo || '',
      telefono:        c.telefono        || '',
      email:           c.email           || '',
      codigo_vivienda: c.vivienda?.codigo_vivienda || '',
      fecha_escritura: c.fecha_escritura || '',
    });
    setFormError(null); setRutError(null); setShowForm(true);
  };
  const cerrarForm = () => { setShowForm(false); setEditando(null); setForm(FORM_VACIO); };

  // Auto-formato on-the-fly: a medida que el user tipea, agregamos los puntos
  // y el guión. La validación de módulo 11 se ejecuta sobre el valor formateado
  // (validarRut() limpia internamente con limpiarRut()).
  const handleRutChange = (e) => {
    const formatted = formatRut(e.target.value);
    setForm(f => ({ ...f, rut: formatted }));
    if (formatted && !validarRut(formatted)) setRutError('RUT inválido');
    else setRutError(null);
  };

  // Mantengo handleRutBlur como no-op porque algún input lo invoca; ahora el
  // formateo sucede en cada keystroke.
  const handleRutBlur = () => {};

  const guardar = async (e) => {
    e.preventDefault();
    if (!form.rut.trim())           { setFormError('El RUT es obligatorio.'); return; }
    if (!validarRut(form.rut))      { setFormError('El RUT ingresado no es válido.'); return; }
    if (!form.nombre_completo.trim()) { setFormError('El nombre es obligatorio.'); return; }
    setSaving(true); setFormError(null);
    try {
      const vivienda_id = form.codigo_vivienda ? (viviendaMap[form.codigo_vivienda.toUpperCase()] ?? null) : null;
      const payload = {
        rut:             formatRut(form.rut),
        nombre_completo: form.nombre_completo.trim(),
        telefono:        form.telefono.trim()  || null,
        email:           form.email.trim()     || null,
        vivienda_id,
        fecha_escritura: form.fecha_escritura  || null,
      };
      if (editando) {
        await runQuery('upd-cliente', supabase.from('clientes').update(payload).eq('id', editando.id));
      } else {
        await runQuery('ins-cliente', supabase.from('clientes').insert({ ...payload, inmobiliaria_id: inmSel }));
      }
      cerrarForm(); cargar();
    } catch (err) {
      setFormError(err.message.includes('duplicate') ? 'Ya existe un cliente con ese RUT.' : err.message);
    } finally {
      setSaving(false);
    }
  };

  // ── CSV ───────────────────────────────────────────────────────────────
  const abrirCSV = () => { setCsvParsed(null); setCsvImported(null); setShowCSV(true); };
  const cerrarCSV = () => { setShowCSV(false); setCsvParsed(null); setCsvImported(null); if (fileRef.current) fileRef.current.value = ''; };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const existingRuts = new Set(clientes.map(c => limpiarRut(c.rut)));
      setCsvParsed(parseCsv(ev.target.result, existingRuts, viviendaMap));
    };
    reader.readAsText(file, 'UTF-8');
  };

  // G5 — Import CSV con log persistente (atómico por default en PostgREST).
  const LOG_KEY_CLIENTES = 'vera_csv_import_clientes_log';
  const importarCSV = async () => {
    if (!csvParsed || !inmSel) return;
    const toInsert = csvParsed.rows.filter(r => r._valid && !r._skip);
    if (!toInsert.length) return;
    setCsvImporting(true);
    const intento = {
      ts: new Date().toISOString(),
      inmobiliaria_id: inmSel,
      total_intentadas: toInsert.length,
      exito: 0,
      error: null,
      detalle: null,
    };
    try {
      const payload = toInsert.map(({ _row, _errors, _warnings, _valid, _skip, codigo_vivienda, ...rest }) => ({
        ...rest,
        inmobiliaria_id: inmSel,
      }));
      await runQuery('import-clientes', supabase.from('clientes').insert(payload));
      intento.exito = toInsert.length;
      setCsvImported(toInsert.length);
      cargar();
    } catch (err) {
      const msg = err?.message || 'Error desconocido';
      const detail = err?.details || err?.hint || null;
      intento.error = msg;
      intento.detalle = detail;
      const userMsg = detail
        ? `${msg}\n\nDetalle técnico: ${detail}\n\nNo se importó ningún cliente — revisa el detalle, corrige el CSV y reintenta.`
        : `${msg}\n\nNo se importó ningún cliente — corrige el CSV y reintenta.`;
      setCsvParsed(prev => ({ ...prev, error: userMsg }));
    } finally {
      try { localStorage.setItem(LOG_KEY_CLIENTES, JSON.stringify(intento)); } catch {}
      setCsvImporting(false);
    }
  };

  const exportar = () => {
    if (!filtrados.length) return;
    const rows = [
      ['rut', 'nombre_completo', 'telefono', 'email', 'vivienda', 'proyecto', 'fecha_escritura'],
      ...filtrados.map(c => [
        c.rut ?? '', c.nombre_completo ?? '', c.telefono ?? '', c.email ?? '',
        c.vivienda?.codigo_vivienda ?? '', c.vivienda?.proyecto_edificio ?? '',
        c.fecha_escritura ?? '',
      ]),
    ];
    const csv  = rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = `clientes_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const inmObj = inms.find(i => i.id === inmSel);

  return (
    <div>
      {/* ── Toolbar ── */}
      <div className="adm-toolbar">
        <div className="adm-toolbar-left">
          <select className="adm-select" value={inmSel} onChange={e => { setInmSel(e.target.value); setBusqueda(''); }}>
            <option value="" disabled>— Selecciona inmobiliaria —</option>
            {inms.map(i => <option key={i.id} value={i.id}>{i.nombre_empresa}</option>)}
          </select>
          {inmSel && (
            <label className="adm-search">
              <span style={{ color: 'var(--ink-400)', fontSize: 13 }}>⌕</span>
              <input type="text" placeholder="Buscar por nombre, RUT, vivienda…" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
            </label>
          )}
        </div>
        {inmSel && (
          <div className="adm-toolbar-right">
            <button type="button" className="btn-secondary" onClick={descargarPlantilla}>↓ Plantilla</button>
            <button type="button" className="btn-secondary" onClick={exportar} disabled={!filtrados.length}>↓ Exportar{filtrados.length ? ` (${filtrados.length})` : ''}</button>
            <button type="button" className="btn-secondary" onClick={abrirCSV}>↑ Importar CSV</button>
            <button type="button" className="btn-primary"   onClick={abrirCrear}>+ Nuevo Cliente</button>
          </div>
        )}
      </div>

      {/* ── Stats ── */}
      {inmSel && !loading && clientes.length > 0 && (
        <div className="proy-stats">
          <span className="proy-stat-item"><strong>{clientes.length}</strong> cliente{clientes.length !== 1 ? 's' : ''} registrado{clientes.length !== 1 ? 's' : ''}</span>
          <span className="proy-stat-sep">·</span>
          <span className="proy-stat-item"><strong>{clientes.filter(c => c.vivienda).length}</strong> con vivienda vinculada</span>
        </div>
      )}

      {error && <div className="adm-error">⚠ {error} <button type="button" onClick={() => { setError(null); cargar(); }}>Reintentar</button></div>}

      {!inmSel ? (
        <div className="adm-empty">Selecciona una inmobiliaria para ver sus clientes.</div>
      ) : loading ? (
        <div className="adm-loading">Cargando clientes…</div>
      ) : filtrados.length === 0 ? (
        <div className="adm-empty">
          {clientes.length === 0 ? (
            <>
              <div style={{ fontSize: 32, marginBottom: 12 }}>👥</div>
              <div style={{ fontWeight: 600, color: 'var(--ink-700)', marginBottom: 6 }}>Sin clientes</div>
              <div style={{ fontSize: 12, color: 'var(--ink-400)', marginBottom: 14 }}>{inmObj?.nombre_empresa} aún no tiene clientes registrados.</div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                <button type="button" className="btn-secondary" onClick={descargarPlantilla}>↓ Plantilla</button>
                <button type="button" className="btn-secondary" onClick={abrirCSV}>↑ Importar CSV</button>
                <button type="button" className="btn-primary"   onClick={abrirCrear}>+ Nuevo Cliente</button>
              </div>
            </>
          ) : <div>No hay clientes que coincidan con la búsqueda.</div>}
        </div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>RUT</th>
                <th>Nombre</th>
                <th>Teléfono</th>
                <th>Email</th>
                <th>Vivienda</th>
                <th>Proyecto</th>
                <th>Escritura</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map(c => (
                <tr key={c.id}>
                  <td className="td-strong" style={{ fontFamily: 'monospace', fontSize: 12.5 }}>{c.rut}</td>
                  <td>{c.nombre_completo}</td>
                  <td style={{ fontSize: 12, color: 'var(--text-soft)' }}>{c.telefono || <span className="cell-empty">—</span>}</td>
                  <td style={{ fontSize: 12, color: 'var(--text-soft)', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.email || <span className="cell-empty">—</span>}</td>
                  <td>{c.vivienda?.codigo_vivienda ? <span className="adm-badge tipo">{c.vivienda.codigo_vivienda}</span> : <span className="cell-empty">—</span>}</td>
                  <td style={{ fontSize: 12, color: 'var(--text-soft)' }}>{c.vivienda?.proyecto_edificio || <span className="cell-empty">—</span>}</td>
                  <td className="td-date">{c.fecha_escritura ? new Date(c.fecha_escritura + 'T12:00:00').toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: '2-digit' }) : <span className="cell-empty">—</span>}</td>
                  <td><div className="td-actions"><button type="button" className="btn-row" onClick={() => abrirEditar(c)}>Editar</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Modal: Form ── */}
      {showForm && (
        <div className="adm-overlay" onClick={cerrarForm}>
          <div className="adm-modal" onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>{editando ? 'Editar Cliente' : 'Nuevo Cliente'}</h2>
              <button type="button" className="btn-cerrar" onClick={cerrarForm}>✕</button>
            </div>
            <form className="adm-form" onSubmit={guardar}>
              <div className="form-grid">
                <div className="form-group">
                  <label>RUT *</label>
                  <input type="text" value={form.rut} onChange={handleRutChange} onBlur={handleRutBlur} placeholder="12.345.678-9" autoFocus />
                  {rutError && <span style={{ fontSize: 11, color: 'var(--sev-critico)', marginTop: 2 }}>{rutError}</span>}
                </div>
                <div className="form-group">
                  <label>Nombre completo *</label>
                  <input type="text" value={form.nombre_completo} onChange={e => setForm(f => ({ ...f, nombre_completo: capitalizarNombre(e.target.value) }))} placeholder="Juan Pérez González" />
                </div>
                <div className="form-group">
                  <label>Teléfono</label>
                  <input type="tel" value={form.telefono} onChange={e => setForm(f => ({ ...f, telefono: e.target.value }))} placeholder="+56912345678" />
                </div>
                <div className="form-group">
                  <label>Email</label>
                  <input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder="juan@gmail.com" />
                </div>
                <div className="form-group">
                  <label>Código de vivienda</label>
                  <input type="text" value={form.codigo_vivienda} onChange={e => setForm(f => ({ ...f, codigo_vivienda: e.target.value }))} placeholder="A101" list="viv-datalist" />
                  <datalist id="viv-datalist">
                    {Object.keys(viviendaMap).map(v => <option key={v} value={v} />)}
                  </datalist>
                  {form.codigo_vivienda && !viviendaMap[form.codigo_vivienda.toUpperCase()] && (
                    <span style={{ fontSize: 11, color: 'var(--sev-advertencia, #d97706)', marginTop: 2 }}>Vivienda no encontrada en el sistema</span>
                  )}
                </div>
                <div className="form-group">
                  <label>Fecha de escritura</label>
                  <input type="date" value={form.fecha_escritura} onChange={e => setForm(f => ({ ...f, fecha_escritura: e.target.value }))} />
                </div>
              </div>
              {formError && <div className="form-error">{formError}</div>}
              <div className="form-actions">
                <button type="button" className="btn-secondary" onClick={cerrarForm}>Cancelar</button>
                <button type="submit" className="btn-primary" disabled={saving || !!rutError}>
                  {saving ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear cliente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Modal: CSV Import ── */}
      {showCSV && (
        <div className="adm-overlay" onClick={cerrarCSV}>
          <div className="adm-modal" style={{ maxWidth: 680 }} onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>Importar Clientes desde CSV</h2>
              <button type="button" className="btn-cerrar" onClick={cerrarCSV}>✕</button>
            </div>
            <div className="adm-form">
              {csvImported != null ? (
                <div style={{ textAlign: 'center', padding: '28px 0' }}>
                  <div style={{ fontSize: 44, marginBottom: 10 }}>✅</div>
                  <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-strong)', marginBottom: 6 }}>{csvImported} cliente{csvImported !== 1 ? 's' : ''} importado{csvImported !== 1 ? 's' : ''}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-400)', marginBottom: 20 }}>Los registros ya están disponibles en la tabla.</div>
                  <button type="button" className="btn-primary" onClick={cerrarCSV}>Cerrar</button>
                </div>
              ) : (
                <>
                  <div className="form-group" style={{ marginBottom: 16 }}>
                    <label>Archivo CSV</label>
                    <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={handleFileChange} style={{ fontSize: 12, color: 'var(--ink-900)', padding: '6px 0' }} />
                    <span style={{ fontSize: 11, color: 'var(--ink-400)', marginTop: 4, lineHeight: 1.5 }}>
                      Columnas requeridas: <code style={{ background: 'var(--surface-100)', padding: '1px 4px', borderRadius: 3 }}>rut</code>, <code style={{ background: 'var(--surface-100)', padding: '1px 4px', borderRadius: 3 }}>nombre_completo</code> · Opcionales: <code style={{ background: 'var(--surface-100)', padding: '1px 4px', borderRadius: 3 }}>telefono, email, codigo_vivienda, fecha_escritura</code>
                    </span>
                  </div>
                  {csvParsed?.error && <div className="adm-error" style={{ marginBottom: 14 }}>⚠ {csvParsed.error}</div>}
                  {csvParsed && !csvParsed.error && (
                    <div className="csv-preview">
                      <div className="csv-stats">
                        <div className="csv-stat ok"><span className="num">{csvParsed.stats.ok}</span><span className="lbl">Válidos</span></div>
                        <div className="csv-stat warn"><span className="num">{csvParsed.stats.warn}</span><span className="lbl">Con aviso</span></div>
                        <div className="csv-stat err"><span className="num">{csvParsed.stats.err}</span><span className="lbl">Con error</span></div>
                        <div className="csv-stat"><span className="num">{csvParsed.stats.total}</span><span className="lbl">Total</span></div>
                      </div>
                      <div className="csv-table-wrap">
                        <table className="csv-table">
                          <thead><tr><th>#</th><th>RUT</th><th>Nombre</th><th>Vivienda</th><th>Estado</th></tr></thead>
                          <tbody>
                            {csvParsed.rows.slice(0, 9).map(row => (
                              <tr key={row._row} style={{ opacity: row._skip ? 0.5 : 1 }}>
                                <td style={{ color: 'var(--text-muted)' }}>{row._row}</td>
                                <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{row.rut || <span style={{ color: 'var(--sev-critico)' }}>—</span>}</td>
                                <td style={{ fontWeight: 500 }}>{row.nombre_completo || <span style={{ color: 'var(--sev-critico)' }}>—</span>}</td>
                                <td style={{ color: 'var(--text-soft)' }}>{row.codigo_vivienda || '—'}</td>
                                <td>
                                  {row._errors.length > 0 ? <span className="csv-status err">⛔ {row._errors[0]}</span>
                                    : row._skip ? <span className="csv-status skip">⏭ duplicado</span>
                                    : row._warnings.length > 0 ? <span className="csv-status warn">⚠ {row._warnings[0]}</span>
                                    : <span className="csv-status ok">✓ ok</span>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {csvParsed.rows.length > 9 && <div className="csv-table-more">… y {csvParsed.rows.length - 9} filas más</div>}
                      </div>
                    </div>
                  )}
                  <div className="form-actions" style={{ marginTop: 16 }}>
                    <button type="button" className="btn-secondary" onClick={cerrarCSV}>Cancelar</button>
                    {csvParsed && !csvParsed.error && csvParsed.stats.ok > 0 && (
                      <button type="button" className="btn-primary" disabled={csvImporting} onClick={importarCSV}>
                        {csvImporting ? 'Importando…' : `Importar ${csvParsed.stats.ok} cliente${csvParsed.stats.ok !== 1 ? 's' : ''}`}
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
