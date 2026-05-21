import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { runQuery } from '../../lib/supabaseQuery';
import { calcPrescripcion, PLAZOS_GARANTIA } from '../../lib/casos';
import './admin.css';

// ── CSV download helper ────────────────────────────────────────────────────

function csvEscape(v) {
  const s = String(v ?? '');
  return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
}

function descargarPlantilla() {
  const rows = [
    ['codigo_vivienda', 'proyecto_edificio', 'direccion', 'ciudad', 'tipo_vivienda', 'fecha_entrega', 'piso'],
    ['A101', 'Torre Norte', 'Av. Providencia 1234 Depto 101', 'Santiago', 'depto', '2024-06-01', '1'],
    ['A102', 'Torre Norte', 'Av. Providencia 1234 Depto 102', 'Santiago', 'depto', '2024-06-01', '1'],
    ['C001', 'Villa Los Aromos', 'Los Aromos 45', 'La Serena', 'casa', '2024-09-15', ''],
  ];
  const csv = rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'plantilla_viviendas.csv'; a.click();
  URL.revokeObjectURL(url);
}

function exportarViviendas(viviendas, inmNombre) {
  if (!viviendas.length) return;
  const rows = [
    ['codigo_vivienda', 'proyecto_edificio', 'direccion', 'ciudad', 'tipo_vivienda', 'fecha_entrega', 'piso'],
    ...viviendas.map(v => [
      v.codigo_vivienda   ?? '',
      v.proyecto_edificio ?? '',
      v.direccion         ?? '',
      v.ciudad            ?? '',
      v.tipo_vivienda     ?? '',
      v.fecha_entrega     ?? '',
      v.piso              ?? '',
    ]),
  ];
  const csv  = rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  const slug = inmNombre ? `_${inmNombre.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
  const fecha = new Date().toISOString().slice(0, 10);
  a.href = url; a.download = `viviendas${slug}_${fecha}.csv`; a.click();
  URL.revokeObjectURL(url);
}

// ── CSV utilities ──────────────────────────────────────────────────────────

const HEADER_MAP = {
  codigo_vivienda: 'codigo_vivienda', codigo: 'codigo_vivienda',
  cod_vivienda: 'codigo_vivienda', 'cod vivienda': 'codigo_vivienda',
  proyecto_edificio: 'proyecto_edificio', proyecto: 'proyecto_edificio',
  edificio: 'proyecto_edificio', torre: 'proyecto_edificio',
  direccion: 'direccion', dirección: 'direccion',
  ciudad: 'ciudad',
  tipo: 'tipo_vivienda', tipologia: 'tipo_vivienda', tipología: 'tipo_vivienda',
  tipo_vivienda: 'tipo_vivienda',
  fecha_entrega: 'fecha_entrega', 'fecha entrega': 'fecha_entrega',
  entrega: 'fecha_entrega',
  piso: 'piso', 'número piso': 'piso', num_piso: 'piso',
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
  return false; // invalid (not null = empty)
}

function parseCsv(text, existingCodigos = new Set()) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) {
    return { rows: [], stats: { total: 0, ok: 0, warn: 0, err: 0 }, error: 'El archivo está vacío o solo tiene encabezados.' };
  }

  const rawHdrs = parseCsvLine(lines[0]).map(normHeader);
  const hdrs = rawHdrs.map(h => HEADER_MAP[h] ?? h);

  if (!hdrs.includes('codigo_vivienda') || !hdrs.includes('proyecto_edificio')) {
    return {
      rows: [], stats: { total: 0, ok: 0, warn: 0, err: 0 },
      error: `Faltan columnas requeridas. Se necesita "codigo_vivienda" y "proyecto_edificio". Columnas encontradas: ${rawHdrs.join(', ')}`,
    };
  }

  const rows = [];
  let ok = 0, warn = 0, err = 0;
  const seenInFile = new Set();

  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    const raw = {};
    hdrs.forEach((h, idx) => { raw[h] = (cells[idx] ?? '').trim(); });

    const errors = [];
    const warnings = [];

    if (!raw.codigo_vivienda) errors.push('Código de vivienda requerido');
    if (!raw.proyecto_edificio) errors.push('Proyecto/Edificio requerido');

    let fecha_entrega = null;
    if (raw.fecha_entrega) {
      const parsed = parseFecha(raw.fecha_entrega);
      if (parsed === false) errors.push(`Fecha inválida: "${raw.fecha_entrega}" — use YYYY-MM-DD o DD/MM/YYYY`);
      else fecha_entrega = parsed;
    }

    let piso = null;
    if (raw.piso) {
      const n = parseInt(raw.piso, 10);
      if (isNaN(n)) warnings.push(`Piso inválido: "${raw.piso}" — se ignorará`);
      else piso = n;
    }

    const isDupFile = raw.codigo_vivienda && seenInFile.has(raw.codigo_vivienda);
    const isDupDB   = raw.codigo_vivienda && existingCodigos.has(raw.codigo_vivienda);

    if (isDupFile) warnings.push(`Código "${raw.codigo_vivienda}" duplicado en el archivo`);
    if (isDupDB)   warnings.push(`Código "${raw.codigo_vivienda}" ya existe — se omitirá`);

    if (raw.codigo_vivienda) seenInFile.add(raw.codigo_vivienda);

    const hasErr  = errors.length > 0;
    const skip    = isDupDB;

    if (hasErr)      err++;
    else if (skip)   warn++;
    else if (warnings.length > 0) warn++;
    else             ok++;

    rows.push({
      _row: i,
      _errors: errors,
      _warnings: warnings,
      _valid: !hasErr && !skip,
      _skip: skip,
      codigo_vivienda:   raw.codigo_vivienda,
      proyecto_edificio: raw.proyecto_edificio,
      direccion:         raw.direccion  || null,
      ciudad:            raw.ciudad     || null,
      tipo_vivienda:     raw.tipo_vivienda || 'depto',
      fecha_entrega,
      piso,
    });
  }

  return { rows, stats: { total: rows.length, ok, warn, err }, error: null };
}

// ── Constants ──────────────────────────────────────────────────────────────

const FORM_VACIO = {
  codigo_vivienda: '', proyecto_edificio: '', direccion: '',
  ciudad: '', tipo_vivienda: 'depto', fecha_entrega: '', piso: '',
};

const PROY_FORM_VACIO = {
  nombre: '', comuna: '', region: '', tipologia: '', programa: '',
  fecha_recepcion_municipal: '',
};



// ── Component ──────────────────────────────────────────────────────────────

export default function AdminProyectos({ inmInicialId = null }) {
  // Inmobiliarias selector
  const [inms,    setInms]    = useState([]);
  const [inmSel,  setInmSel]  = useState('');

  // Viviendas data
  const [viviendas, setViviendas] = useState([]);
  const [loading,   setLoading]   = useState(false);
  const [error,     setError]     = useState(null);

  // Filters
  const [busqueda,   setBusqueda]   = useState('');
  const [proyFiltro, setProyFiltro] = useState(null);

  // CRUD form
  const [showForm,  setShowForm]  = useState(false);
  const [editando,  setEditando]  = useState(null);
  const [form,      setForm]      = useState(FORM_VACIO);
  const [saving,    setSaving]    = useState(false);
  const [formError, setFormError] = useState(null);

  // CSV import
  const [showCSV,      setShowCSV]      = useState(false);
  const [csvParsed,    setCsvParsed]    = useState(null);
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvImported,  setCsvImported]  = useState(null);
  const fileRef = useRef(null);

  // Proyectos metadata map (keyed by nombre, distinct from `proyectos` name-list below)
  const [proyectosMap, setProyectosMap] = useState({});
  const [editProyecto, setEditProyecto] = useState(null); // proyecto object being edited
  const [proyForm,     setProyForm]     = useState(PROY_FORM_VACIO);
  const [proySaving,   setProySaving]   = useState(false);
  const [proyError,    setProyError]    = useState(null);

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
        // Si llegamos con una inmobiliaria pre-seleccionada (desde nav cruzada), usarla.
        // Si no, elegir la primera de la lista.
        if (inmInicialId && data?.some(i => i.id === inmInicialId)) {
          setInmSel(inmInicialId);
        } else if (data?.length) {
          setInmSel(data[0].id);
        }
      })
      .catch(e => setError(e.message));
  }, []); // eslint-disable-line

  // ── Load viviendas + proyectos ────────────────────────────────────────
  const cargarViviendas = useCallback(async () => {
    if (!inmSel) return;
    setLoading(true);
    setError(null);
    try {
      const [vivData, proyData] = await Promise.all([
        runQuery('viviendas', supabase
          .from('viviendas')
          .select('id, codigo_vivienda, proyecto_edificio, proyecto_id, direccion, ciudad, tipo_vivienda, fecha_entrega, piso')
          .eq('inmobiliaria_id', inmSel)
          .order('proyecto_edificio', { ascending: true })
          .order('codigo_vivienda',   { ascending: true })
        ),
        runQuery('proyectos', supabase
          .from('proyectos')
          .select('id, nombre, comuna, region, tipologia, programa, fecha_recepcion_municipal')
          .eq('inmobiliaria_id', inmSel)
          .order('nombre')
        ),
      ]);
      setViviendas(vivData || []);
      // Build a map keyed by proyecto nombre for fast lookup
      const map = {};
      (proyData || []).forEach(p => { map[p.nombre] = p; });
      setProyectosMap(map);
      setProyFiltro(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [inmSel]);

  useEffect(() => { cargarViviendas(); }, [cargarViviendas]);

  // ── Derived ───────────────────────────────────────────────────────────
  const proyectos = useMemo(() =>
    [...new Set((viviendas || []).map(v => v.proyecto_edificio).filter(Boolean))].sort()
  , [viviendas]);

  const viviendasFiltradas = useMemo(() => {
    let v = viviendas;
    if (proyFiltro) v = v.filter(x => x.proyecto_edificio === proyFiltro);
    if (busqueda.trim()) {
      const q = busqueda.toLowerCase();
      v = v.filter(x =>
        x.codigo_vivienda?.toLowerCase().includes(q) ||
        x.proyecto_edificio?.toLowerCase().includes(q) ||
        x.direccion?.toLowerCase().includes(q) ||
        x.ciudad?.toLowerCase().includes(q)
      );
    }
    return v;
  }, [viviendas, proyFiltro, busqueda]);

  const viviendasPorProyecto = useMemo(() => {
    const groups = {};
    for (const v of viviendasFiltradas) {
      const p = v.proyecto_edificio || '(Sin proyecto)';
      if (!groups[p]) groups[p] = [];
      groups[p].push(v);
    }
    return groups;
  }, [viviendasFiltradas]);

  // ── CRUD helpers ──────────────────────────────────────────────────────
  const abrirCrear = () => {
    setEditando(null);
    setForm(FORM_VACIO);
    setFormError(null);
    setShowForm(true);
  };

  const abrirEditar = (v) => {
    setEditando(v);
    setForm({
      codigo_vivienda:   v.codigo_vivienda   || '',
      proyecto_edificio: v.proyecto_edificio || '',
      direccion:         v.direccion         || '',
      ciudad:            v.ciudad            || '',
      tipo_vivienda:     v.tipo_vivienda     || 'depto',
      fecha_entrega:     v.fecha_entrega     || '',
      piso:              v.piso != null ? String(v.piso) : '',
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

  const setField = (f) => (e) => setForm(prev => ({ ...prev, [f]: e.target.value }));

  const guardar = async (e) => {
    e.preventDefault();
    if (!form.codigo_vivienda.trim())   { setFormError('El código de vivienda es obligatorio.'); return; }
    if (!form.proyecto_edificio.trim()) { setFormError('El proyecto/edificio es obligatorio.'); return; }
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        codigo_vivienda:   form.codigo_vivienda.trim(),
        proyecto_edificio: form.proyecto_edificio.trim(),
        direccion:         form.direccion.trim()       || null,
        ciudad:            form.ciudad.trim()          || null,
        tipo_vivienda:     form.tipo_vivienda          || 'depto',
        fecha_entrega:     form.fecha_entrega          || null,
        piso:              form.piso ? (parseInt(form.piso, 10) || null) : null,
      };
      if (editando) {
        await runQuery('actualizar vivienda', supabase
          .from('viviendas').update(payload).eq('id', editando.id)
        );
      } else {
        await runQuery('crear vivienda', supabase
          .from('viviendas').insert({ ...payload, inmobiliaria_id: inmSel })
        );
      }
      cerrarForm();
      cargarViviendas();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  // ── Project metadata helpers ──────────────────────────────────────────
  const abrirEditProyecto = (nombreProy) => {
    const p = proyectosMap[nombreProy] || { nombre: nombreProy };
    setEditProyecto(p);
    setProyForm({
      nombre:                   p.nombre                   || '',
      comuna:                   p.comuna                   || '',
      region:                   p.region                   || '',
      tipologia:                p.tipologia                || '',
      programa:                 p.programa                 || '',
      fecha_recepcion_municipal: p.fecha_recepcion_municipal || '',
    });
    setProyError(null);
  };

  const cerrarEditProyecto = () => {
    setEditProyecto(null);
    setProyForm(PROY_FORM_VACIO);
    setProyError(null);
  };

  const guardarProyecto = async (e) => {
    e.preventDefault();
    setProySaving(true);
    setProyError(null);
    try {
      const payload = {
        nombre:                    proyForm.nombre.trim() || editProyecto.nombre,
        comuna:                    proyForm.comuna.trim()  || null,
        region:                    proyForm.region.trim()  || null,
        tipologia:                 proyForm.tipologia      || null,
        programa:                  proyForm.programa       || null,
        fecha_recepcion_municipal: proyForm.fecha_recepcion_municipal || null,
      };
      if (editProyecto.id) {
        // Update existing
        await runQuery('upd-proyecto', supabase
          .from('proyectos').update(payload).eq('id', editProyecto.id)
        );
      } else {
        // Create new (shouldn't happen often — projects are seeded from viviendas)
        await runQuery('ins-proyecto', supabase
          .from('proyectos').insert({ ...payload, inmobiliaria_id: inmSel })
        );
      }
      cerrarEditProyecto();
      cargarViviendas();
    } catch (err) {
      setProyError(err.message);
    } finally {
      setProySaving(false);
    }
  };

  // ── CSV helpers ───────────────────────────────────────────────────────
  const abrirCSV = () => {
    setCsvParsed(null);
    setCsvImported(null);
    setShowCSV(true);
  };

  const cerrarCSV = () => {
    setShowCSV(false);
    setCsvParsed(null);
    setCsvImported(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const existingCodigos = new Set(viviendas.map(v => v.codigo_vivienda));
      setCsvParsed(parseCsv(ev.target.result, existingCodigos));
    };
    reader.readAsText(file, 'UTF-8');
  };

  // G5 — Import CSV con log persistente + rollback transaccional.
  // El INSERT batch de PostgREST es atómico por default (si una fila falla,
  // ninguna se inserta), así que no necesitamos transacción manual. Lo que
  // sí mejoramos es: (a) logging con detalle, (b) mensaje claro de
  // "0 importadas, error en fila X", (c) persistencia del log en localStorage
  // para que el admin pueda revisar el último intento si recarga la pantalla.
  const LOG_KEY = 'vera_csv_import_viviendas_log';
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
      const payload = toInsert.map(({ _row, _errors, _warnings, _valid, _skip, ...rest }) => ({
        ...rest,
        inmobiliaria_id: inmSel,
      }));
      await runQuery('importar viviendas', supabase.from('viviendas').insert(payload));
      intento.exito = toInsert.length;
      setCsvImported(toInsert.length);
      cargarViviendas();
    } catch (err) {
      // PostgREST suele incluir hint con la fila/columna problemática.
      const msg = err?.message || 'Error desconocido';
      const detail = err?.details || err?.hint || null;
      intento.error = msg;
      intento.detalle = detail;
      // Mensaje al usuario con hint si lo hay
      const userMsg = detail
        ? `${msg}\n\nDetalle técnico: ${detail}\n\nNo se importó ninguna vivienda — revisa el detalle, corrige el CSV y reintenta.`
        : `${msg}\n\nNo se importó ninguna vivienda — corrige el CSV y reintenta.`;
      setCsvParsed(prev => ({ ...prev, error: userMsg }));
    } finally {
      // Loguear el intento (last-write-wins) para que persista a recargas.
      try { localStorage.setItem(LOG_KEY, JSON.stringify(intento)); } catch {}
      setCsvImporting(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────
  const inmObj       = inms.find(i => i.id === inmSel);
  const totalProy    = proyectos.length;
  const totalViv     = viviendas.length;
  const gruposKeys   = Object.keys(viviendasPorProyecto);

  return (
    <div>
      {/* ── Toolbar ── */}
      <div className="adm-toolbar">
        <div className="adm-toolbar-left">
          <select
            className="adm-select"
            value={inmSel}
            onChange={e => { setInmSel(e.target.value); setBusqueda(''); setBusqueda(''); }}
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
                placeholder="Buscar vivienda…"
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
              onClick={() => exportarViviendas(viviendasFiltradas, inms.find(i => i.id === inmSel)?.nombre_empresa)}
              disabled={!viviendasFiltradas.length}
              title={`Exportar ${viviendasFiltradas.length} vivienda${viviendasFiltradas.length !== 1 ? 's' : ''} a CSV`}
            >
              ↓ Exportar{viviendasFiltradas.length ? ` (${viviendasFiltradas.length})` : ''}
            </button>
            <button type="button" className="btn-secondary" onClick={abrirCSV}>↑ Importar CSV</button>
            <button type="button" className="btn-primary"   onClick={abrirCrear}>+ Nueva Vivienda</button>
          </div>
        )}
      </div>

      {/* ── Project filter chips ── */}
      {inmSel && proyectos.length > 1 && !busqueda && (
        <div className="proy-chips">
          <button
            className={`proy-chip${proyFiltro === null ? ' active' : ''}`}
            onClick={() => setProyFiltro(null)}
          >
            Todos ({totalViv})
          </button>
          {proyectos.map(p => (
            <button
              key={p}
              className={`proy-chip${proyFiltro === p ? ' active' : ''}`}
              onClick={() => setProyFiltro(proyFiltro === p ? null : p)}
            >
              {p} ({viviendas.filter(v => v.proyecto_edificio === p).length})
            </button>
          ))}
        </div>
      )}

      {/* ── Stats bar ── */}
      {inmSel && !loading && totalViv > 0 && (
        <div className="proy-stats">
          <span className="proy-stat-item"><strong>{totalProy}</strong> proyecto{totalProy !== 1 ? 's' : ''}</span>
          <span className="proy-stat-sep">·</span>
          <span className="proy-stat-item"><strong>{totalViv}</strong> vivienda{totalViv !== 1 ? 's' : ''}</span>
        </div>
      )}

      {/* ── Error ── */}
      {error && (
        <div className="adm-error">
          ⚠ {error}
          <button type="button" onClick={() => { setError(null); cargarViviendas(); }}>Reintentar</button>
        </div>
      )}

      {/* ── Main content ── */}
      {!inmSel ? (
        <div className="adm-empty">Selecciona una inmobiliaria para ver sus proyectos y viviendas.</div>
      ) : loading ? (
        <div className="adm-loading">Cargando viviendas…</div>
      ) : totalViv === 0 ? (
        <div className="adm-empty">
          <div style={{ fontSize: 32, marginBottom: 12 }}>🏘</div>
          <div style={{ fontWeight: 600, color: 'var(--ink-700)', marginBottom: 6 }}>Sin viviendas</div>
          <div style={{ fontSize: 12, color: 'var(--ink-400)', marginBottom: 14 }}>
            {inmObj?.nombre_empresa} aún no tiene viviendas registradas.
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <button type="button" className="btn-secondary" onClick={descargarPlantilla}>↓ Plantilla</button>
            <button type="button" className="btn-secondary" onClick={abrirCSV}>↑ Importar CSV</button>
            <button type="button" className="btn-primary"   onClick={abrirCrear}>+ Nueva Vivienda</button>
          </div>
        </div>
      ) : gruposKeys.length === 0 ? (
        <div className="adm-empty">No hay viviendas que coincidan con la búsqueda.</div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Dirección</th>
                <th>Ciudad</th>
                <th>Tipo</th>
                <th style={{ textAlign: 'right' }}>Piso</th>
                <th>Entrega</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {gruposKeys.map(proy => (
                <React.Fragment key={proy}>
                  {/* Group header row */}
                  <tr className="proy-group-row">
                    <td colSpan={7}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <span className="proy-group-label">🏢 {proy}</span>
                        <span className="proy-group-count">
                          {viviendasPorProyecto[proy].length} vivienda{viviendasPorProyecto[proy].length !== 1 ? 's' : ''}
                        </span>
                        {proyectosMap[proy]?.programa && (
                          <span className="adm-badge tipo">{proyectosMap[proy].programa}</span>
                        )}
                        {proyectosMap[proy]?.tipologia && (
                          <span className="adm-badge tipo" style={{ background: 'var(--surface-200)' }}>
                            {proyectosMap[proy].tipologia}
                          </span>
                        )}
                        {proyectosMap[proy]?.fecha_recepcion_municipal ? (
                          <span style={{ fontSize: 11, color: 'var(--ink-400)' }}>
                            📅 Recep. municipal: {new Date(proyectosMap[proy].fecha_recepcion_municipal + 'T12:00:00').toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </span>
                        ) : (
                          <span style={{ fontSize: 11, color: 'var(--sev-critico)', fontWeight: 500 }}>
                            ⚠ Sin fecha recepción municipal
                          </span>
                        )}
                        <button
                          className="btn-row"
                          style={{ marginLeft: 'auto', fontSize: 11 }}
                          onClick={() => abrirEditProyecto(proy)}
                        >
                          ✎ Editar proyecto
                        </button>
                      </div>
                    </td>
                  </tr>
                  {/* Data rows */}
                  {viviendasPorProyecto[proy].map(v => (
                    <tr key={v.id}>
                      <td className="td-strong">{v.codigo_vivienda}</td>
                      <td>{v.direccion || <span className="cell-empty">—</span>}</td>
                      <td>{v.ciudad    || <span className="cell-empty">—</span>}</td>
                      <td>
                        {v.tipo_vivienda
                          ? <span className="adm-badge tipo">{v.tipo_vivienda}</span>
                          : <span className="cell-empty">—</span>}
                      </td>
                      <td className="td-num">{v.piso ?? <span className="cell-empty">—</span>}</td>
                      <td className="td-date">
                        {v.fecha_entrega
                          ? new Date(v.fecha_entrega + 'T12:00:00').toLocaleDateString('es-CL', {
                              day: 'numeric', month: 'short', year: '2-digit',
                            })
                          : <span className="cell-empty">—</span>}
                      </td>
                      <td>
                        <div className="td-actions">
                          <button type="button" className="btn-row" onClick={() => abrirEditar(v)}>Editar</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </React.Fragment>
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
              <h2>{editando ? 'Editar Vivienda' : 'Nueva Vivienda'}</h2>
              <button type="button" className="btn-cerrar" onClick={cerrarForm}>✕</button>
            </div>
            <form className="adm-form" onSubmit={guardar}>
              <div className="form-grid">
                <div className="form-group">
                  <label>Código de vivienda *</label>
                  <input
                    type="text"
                    value={form.codigo_vivienda}
                    onChange={setField('codigo_vivienda')}
                    placeholder="A101"
                    autoFocus
                  />
                </div>
                <div className="form-group">
                  <label>Proyecto / Edificio *</label>
                  <input
                    type="text"
                    value={form.proyecto_edificio}
                    onChange={setField('proyecto_edificio')}
                    placeholder="Torre Central"
                    list="proy-datalist"
                  />
                  <datalist id="proy-datalist">
                    {proyectos.map(p => <option key={p} value={p} />)}
                  </datalist>
                </div>
                <div className="form-group span-2">
                  <label>Dirección</label>
                  <input
                    type="text"
                    value={form.direccion}
                    onChange={setField('direccion')}
                    placeholder="Av. Las Condes 1234, Depto 101"
                  />
                </div>
                <div className="form-group">
                  <label>Ciudad</label>
                  <input
                    type="text"
                    value={form.ciudad}
                    onChange={setField('ciudad')}
                    placeholder="Santiago"
                  />
                </div>
                <div className="form-group">
                  <label>Tipo</label>
                  <select value={form.tipo_vivienda} onChange={setField('tipo_vivienda')}>
                    <option value="depto">Departamento</option>
                    <option value="casa">Casa</option>
                    <option value="oficina">Oficina</option>
                    <option value="bodega">Bodega</option>
                    <option value="estacionamiento">Estacionamiento</option>
                    <option value="local">Local comercial</option>
                    <option value="otro">Otro</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Fecha de entrega</label>
                  <input
                    type="date"
                    value={form.fecha_entrega}
                    onChange={setField('fecha_entrega')}
                  />
                </div>
                <div className="form-group">
                  <label>Piso</label>
                  <input
                    type="number"
                    value={form.piso}
                    onChange={setField('piso')}
                    placeholder="1"
                    min="0"
                    max="200"
                  />
                </div>
              </div>

              {formError && <div className="form-error">{formError}</div>}

              <div className="form-actions">
                <button type="button" className="btn-secondary" onClick={cerrarForm}>
                  Cancelar
                </button>
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear vivienda'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Modal: Editar Proyecto ── */}
      {editProyecto && (
        <div className="adm-overlay" onClick={cerrarEditProyecto}>
          <div className="adm-modal" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()}>
            <div className="adm-modal-header">
              <h2>Proyecto: {editProyecto.nombre}</h2>
              <button type="button" className="btn-cerrar" onClick={cerrarEditProyecto}>✕</button>
            </div>
            <form className="adm-form" onSubmit={guardarProyecto}>
              <div className="form-grid">
                <div className="form-group span-2">
                  <label>Fecha de recepción municipal *</label>
                  <input
                    type="date"
                    value={proyForm.fecha_recepcion_municipal}
                    onChange={e => setProyForm(f => ({ ...f, fecha_recepcion_municipal: e.target.value }))}
                    autoFocus
                  />
                  <span style={{ fontSize: 11, color: 'var(--ink-400)', marginTop: 3 }}>
                    Determina el inicio del plazo de garantía legal (Art. 18 LUC)
                  </span>
                  {proyForm.fecha_recepcion_municipal && (
                    <div style={{ marginTop: 8, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      {Object.entries(PLAZOS_GARANTIA).map(([esp, anos]) => {
                        const p = calcPrescripcion(proyForm.fecha_recepcion_municipal, esp);
                        return (
                          <div key={esp} style={{ fontSize: 11, padding: '4px 8px', borderRadius: 6, background: p.vencido ? 'var(--sev-critico-bg, #fee2e2)' : 'var(--surface-100)', color: p.vencido ? 'var(--sev-critico)' : 'var(--ink-600)', border: '1px solid var(--border-subtle)' }}>
                            <b>{esp}</b> · {anos} años →{' '}
                            {p.vencido
                              ? <span style={{ color: 'var(--sev-critico)' }}>Vencido</span>
                              : <span>{p.diasRestantes}d restantes</span>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="form-group">
                  <label>Programa</label>
                  <select
                    value={proyForm.programa}
                    onChange={e => setProyForm(f => ({ ...f, programa: e.target.value }))}
                  >
                    <option value="">— Sin especificar —</option>
                    <option value="DS49">DS49 (Subsidio)</option>
                    <option value="DS19">DS19 (Integración)</option>
                    <option value="Comercial">Comercial</option>
                    <option value="Libre">Libre</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Tipología</label>
                  <select
                    value={proyForm.tipologia}
                    onChange={e => setProyForm(f => ({ ...f, tipologia: e.target.value }))}
                  >
                    <option value="">— Sin especificar —</option>
                    <option value="departamentos">Departamentos</option>
                    <option value="casas">Casas</option>
                    <option value="mixto">Mixto</option>
                    <option value="comercial">Comercial</option>
                    <option value="otro">Otro</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Comuna</label>
                  <input
                    type="text"
                    value={proyForm.comuna}
                    onChange={e => setProyForm(f => ({ ...f, comuna: e.target.value }))}
                    placeholder="Santiago"
                  />
                </div>
                <div className="form-group">
                  <label>Región</label>
                  <input
                    type="text"
                    value={proyForm.region}
                    onChange={e => setProyForm(f => ({ ...f, region: e.target.value }))}
                    placeholder="Metropolitana"
                  />
                </div>
              </div>

              {proyError && <div className="form-error">{proyError}</div>}

              <div className="form-actions">
                <button type="button" className="btn-secondary" onClick={cerrarEditProyecto}>
                  Cancelar
                </button>
                <button type="submit" className="btn-primary" disabled={proySaving}>
                  {proySaving ? 'Guardando…' : 'Guardar proyecto'}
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
              <h2>Importar Viviendas desde CSV</h2>
              <button type="button" className="btn-cerrar" onClick={cerrarCSV}>✕</button>
            </div>
            <div className="adm-form">

              {/* ── Success state ── */}
              {csvImported != null ? (
                <div style={{ textAlign: 'center', padding: '28px 0' }}>
                  <div style={{ fontSize: 44, marginBottom: 10 }}>✅</div>
                  <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-strong)', marginBottom: 6 }}>
                    {csvImported} vivienda{csvImported !== 1 ? 's' : ''} importada{csvImported !== 1 ? 's' : ''}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-400)', marginBottom: 20 }}>
                    Los registros ya están disponibles en la tabla.
                  </div>
                  <button type="button" className="btn-primary" onClick={cerrarCSV}>Cerrar</button>
                </div>
              ) : (
                <>
                  {/* ── File picker ── */}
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
                      Columnas requeridas: <code style={{ background: 'var(--surface-100)', padding: '1px 4px', borderRadius: 3 }}>codigo_vivienda</code>, <code style={{ background: 'var(--surface-100)', padding: '1px 4px', borderRadius: 3 }}>proyecto_edificio</code> ·
                      Opcionales: <code style={{ background: 'var(--surface-100)', padding: '1px 4px', borderRadius: 3 }}>direccion, ciudad, tipo_vivienda, fecha_entrega, piso</code>
                    </span>
                  </div>

                  {/* ── Parse error ── */}
                  {csvParsed?.error && (
                    <div className="adm-error" style={{ marginBottom: 14 }}>⚠ {csvParsed.error}</div>
                  )}

                  {/* ── Preview ── */}
                  {csvParsed && !csvParsed.error && (
                    <div className="csv-preview">
                      {/* Stats */}
                      <div className="csv-stats">
                        <div className="csv-stat ok">
                          <span className="num">{csvParsed.stats.ok}</span>
                          <span className="lbl">Válidas</span>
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

                      {/* Preview table */}
                      <div className="csv-table-wrap">
                        <table className="csv-table">
                          <thead>
                            <tr>
                              <th>#</th>
                              <th>Código</th>
                              <th>Proyecto</th>
                              <th>Tipo</th>
                              <th>Entrega</th>
                              <th>Estado</th>
                            </tr>
                          </thead>
                          <tbody>
                            {csvParsed.rows.slice(0, 9).map(row => (
                              <tr key={row._row} style={{ opacity: row._skip ? 0.5 : 1 }}>
                                <td style={{ color: 'var(--text-muted)' }}>{row._row}</td>
                                <td style={{ fontWeight: 500, color: 'var(--text-strong)' }}>
                                  {row.codigo_vivienda || <span style={{ color: 'var(--sev-critico)' }}>—</span>}
                                </td>
                                <td style={{ color: 'var(--text-soft)' }}>
                                  {row.proyecto_edificio || <span style={{ color: 'var(--sev-critico)' }}>—</span>}
                                </td>
                                <td style={{ color: 'var(--text-soft)' }}>{row.tipo_vivienda || '—'}</td>
                                <td style={{ color: 'var(--text-soft)', whiteSpace: 'nowrap' }}>
                                  {row.fecha_entrega || '—'}
                                </td>
                                <td>
                                  {row._errors.length > 0 ? (
                                    <span className="csv-status err">⛔ {row._errors[0]}</span>
                                  ) : row._skip ? (
                                    <span className="csv-status skip">⏭ duplicado</span>
                                  ) : row._warnings.length > 0 ? (
                                    <span className="csv-status warn">⚠ {row._warnings[0]}</span>
                                  ) : (
                                    <span className="csv-status ok">✓ ok</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {csvParsed.rows.length > 9 && (
                          <div className="csv-table-more">
                            … y {csvParsed.rows.length - 9} filas más
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* ── Actions ── */}
                  <div className="form-actions" style={{ marginTop: 16 }}>
                    <button type="button" className="btn-secondary" onClick={cerrarCSV}>Cancelar</button>
                    {csvParsed && !csvParsed.error && csvParsed.stats.ok > 0 && (
                      <button type="button" className="btn-primary" disabled={csvImporting} onClick={importarCSV}>
                        {csvImporting
                          ? 'Importando…'
                          : `Importar ${csvParsed.stats.ok} vivienda${csvParsed.stats.ok !== 1 ? 's' : ''}`}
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
