import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useQueryError } from '../lib/supabaseQuery';
import {
  listarPlanosProyecto,
  getSignedUrl,
  subirPlano,
  eliminarPlano,
  calcularGapsCchc,
} from '../lib/planos';
import { CATALOGO_CCHC, CATALOGO_CCHC_POR_SLUG } from '../lib/planosCatalogoCchc';
import PlanoViewer from './PlanoViewer';
import './RepositorioPlanos.css';

// ──────────────────────────────────────────────────────────────────────────
// Repositorio de Planos — modo ejecutivo.
//
// Layout:
//   [ sidebar proyectos ] [ sidebar planos + gaps CChC ] [ visor PDF ]
//
// Flujo de datos:
//  - Carga `viviendas` del ejecutivo.inmobiliaria_id para derivar la lista
//    única de proyectos (columna `proyecto_edificio`) → selector superior.
//    Si hay un solo proyecto, se autoselecciona sin mostrar dropdown.
//  - Al elegir proyecto, llama `listarPlanosProyecto` (común + privados).
//  - Agrupa por (vivienda_id ?? 'comunes') y dentro por `categoria`.
//  - "Gaps CChC pendientes" lista los items del catálogo (14) que aún no
//    están cargados como `tipo=cchc` en planos comunes.
//  - Al seleccionar un plano, solicita una signed URL y la pasa a
//    <PlanoViewer/> (TTL 1h).
//
// Upload:
//  - Botón "Subir plano" abre modal. Si se clickea desde un gap, el modal
//    precarga tipo='cchc' y subtipoCchc al item.
//  - PDF only; valida MIME + tamaño (< 40 MB).
// ──────────────────────────────────────────────────────────────────────────

const MAX_UPLOAD_MB = 40;

export default function RepositorioPlanos({ deepLinkId = null }) {
  const { ejecutivo } = useAuth();
  const { setAsyncError, throwIfError } = useQueryError();
  throwIfError();

  // deepLinkId: objeto {cchcSlug} enviado por App.js cuando se navega desde
  // un caso con el botón "Ver plano". Si el slug está cargado como plano,
  // lo auto-selecciona. Si no (gap), lo marca para llamar la atención del
  // ejecutivo (no abrimos el upload modal automáticamente — preferimos que
  // decida, porque el flow del caso puede requerir revisar el gap antes de
  // subir).
  const cchcSlugDeepLink = deepLinkId?.cchcSlug || null;
  const [deepLinkConsumido, setDeepLinkConsumido] = useState(false);

  const inmobiliariaId = ejecutivo?.inmobiliaria_id;

  const [proyectos, setProyectos]       = useState([]);
  const [proyectoSel, setProyectoSel]   = useState(null);
  const [viviendasMap, setViviendasMap] = useState({}); // id → {codigo_vivienda}
  const [planos, setPlanos]             = useState([]);
  const [loading, setLoading]           = useState(true);
  const [planoSelId, setPlanoSelId]     = useState(null);
  const [signedUrl, setSignedUrl]       = useState(null);
  const [signedUrlLoading, setSignedUrlLoading] = useState(false);

  const [uploadOpen, setUploadOpen]     = useState(false);
  const [uploadPreset, setUploadPreset] = useState(null); // {tipo, subtipoCchc, viviendaId}

  // ── Cargar proyectos de la inmobiliaria ───────────────────────────────────
  useEffect(() => {
    if (!inmobiliariaId) return;
    let cancelled = false;
    (async () => {
      try {
        // Proyectos se derivan de la UNION de viviendas + planos, porque un
        // proyecto puede tener planos cargados antes de la primera vivienda
        // (escenario pre-entrega CChC).
        const [vRes, pRes] = await Promise.all([
          supabase.from('viviendas').select('id, codigo_vivienda, proyecto_edificio').eq('inmobiliaria_id', inmobiliariaId),
          supabase.from('planos').select('proyecto_edificio').eq('inmobiliaria_id', inmobiliariaId),
        ]);
        if (vRes.error) throw vRes.error;
        if (pRes.error) throw pRes.error;
        if (cancelled) return;
        const vm = {};
        const proySet = new Set();
        for (const v of vRes.data || []) {
          vm[v.id] = v;
          if (v.proyecto_edificio) proySet.add(v.proyecto_edificio);
        }
        for (const p of pRes.data || []) {
          if (p.proyecto_edificio) proySet.add(p.proyecto_edificio);
        }
        setViviendasMap(vm);
        const lista = Array.from(proySet).sort();
        setProyectos(lista);
        if (lista.length && !proyectoSel) setProyectoSel(lista[0]);
      } catch (e) {
        if (!cancelled) setAsyncError(e);
      }
    })();
    return () => { cancelled = true; };
  }, [inmobiliariaId]);

  // ── Cargar planos del proyecto seleccionado ───────────────────────────────
  const recargarPlanos = async () => {
    if (!inmobiliariaId || !proyectoSel) return;
    setLoading(true);
    try {
      const rows = await listarPlanosProyecto(inmobiliariaId, proyectoSel);
      setPlanos(rows || []);
    } catch (e) {
      setAsyncError(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!inmobiliariaId || !proyectoSel) { setPlanos([]); setLoading(false); return; }
      setLoading(true);
      try {
        const rows = await listarPlanosProyecto(inmobiliariaId, proyectoSel);
        if (cancelled) return;
        setPlanos(rows || []);
      } catch (e) {
        if (!cancelled) setAsyncError(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [inmobiliariaId, proyectoSel]);

  // ── Deep-link desde un caso (slug CChC) ───────────────────────────────────
  // Cuando llega un caso con partida 'Sanitario', el botón "Ver plano" en
  // GestionPanel navega aquí con {cchcSlug: 'sanitarias'}. Si hay un plano
  // cargado con ese subtipo, lo preseleccionamos. Si es un gap, quedará
  // visible el banner superior para que el ejecutivo lo suba.
  useEffect(() => {
    if (!cchcSlugDeepLink || deepLinkConsumido || loading) return;
    if (!planos.length) return;
    const match = planos.find(
      (p) => p.tipo === 'cchc' && p.subtipo_cchc === cchcSlugDeepLink && !p.vivienda_id
    );
    if (match) setPlanoSelId(match.id);
    setDeepLinkConsumido(true);
  }, [cchcSlugDeepLink, deepLinkConsumido, loading, planos]);

  // ── Signed URL del plano seleccionado ─────────────────────────────────────
  useEffect(() => {
    if (!planoSelId) { setSignedUrl(null); return; }
    const p = planos.find((x) => x.id === planoSelId);
    if (!p) { setSignedUrl(null); return; }
    let cancelled = false;
    setSignedUrl(null);
    setSignedUrlLoading(true);
    (async () => {
      try {
        const url = await getSignedUrl(p.storage_path, 3600);
        if (!cancelled) setSignedUrl(url);
      } catch (e) {
        if (!cancelled) setAsyncError(e);
      } finally {
        if (!cancelled) setSignedUrlLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [planoSelId, planos]);

  // ── Agrupaciones derivadas ────────────────────────────────────────────────
  const { comunes, porVivienda } = useMemo(() => {
    const com = [];
    const pv = new Map(); // vivienda_id → rows[]
    for (const p of planos) {
      if (!p.vivienda_id) com.push(p);
      else {
        if (!pv.has(p.vivienda_id)) pv.set(p.vivienda_id, []);
        pv.get(p.vivienda_id).push(p);
      }
    }
    return { comunes: com, porVivienda: pv };
  }, [planos]);

  const gaps = useMemo(() => calcularGapsCchc(comunes), [comunes]);

  const planoSel = planos.find((p) => p.id === planoSelId) || null;

  // ── Handlers ──────────────────────────────────────────────────────────────
  const abrirUploadVacio = () => {
    setUploadPreset(null);
    setUploadOpen(true);
  };
  const abrirUploadGap = (gap) => {
    setUploadPreset({
      tipo: 'cchc',
      subtipoCchc: gap.slug,
      categoria: gap.categoria,
      nombre: gap.nombre,
      viviendaId: null,
    });
    setUploadOpen(true);
  };

  // ── Exportar acta CChC ────────────────────────────────────────────────────
  // Abre una ventana nueva con el acta formateada (HTML) y dispara print.
  // El usuario elige "Guardar como PDF" en el diálogo del navegador. Evita
  // sumar jsPDF al bundle (~150 kB) — zero-deps.
  // Nota: la función exportarActaCchc se movió a /lib/actaCchcPdf.js en el
  // Sprint 13.13. El botón "📄 Acta CChC" del header se sacó de Documentos:
  // según decisión de producto el acta del Anexo N°4 CChC vive en el módulo
  // futuro "Administración de condominios", no en Documentos del admin.

  const onEliminar = async (p) => {
    if (!window.confirm(`¿Eliminar "${p.nombre}"? Esta acción no se puede deshacer.`)) return;
    try {
      await eliminarPlano(p.id, p.storage_path);
      if (planoSelId === p.id) setPlanoSelId(null);
      await recargarPlanos();
    } catch (e) {
      setAsyncError(e);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  if (!inmobiliariaId) {
    return <div className="rp-empty">Cargando ejecutivo…</div>;
  }

  return (
    <div className="rp-root">
      <header className="rp-header">
        <div>
          <h1 className="rp-title">Repositorio de planos</h1>
          <div className="rp-subtitle">
            Planos comunes (CChC) y privados por vivienda. PDF con visor incorporado.
          </div>
        </div>
        <div className="rp-header-actions">
          {proyectos.length > 1 && (
            <select
              className="rp-select"
              value={proyectoSel || ''}
              onChange={(e) => { setProyectoSel(e.target.value); setPlanoSelId(null); }}
              aria-label="Proyecto / edificio"
            >
              {proyectos.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          )}
          {proyectos.length === 1 && (
            <span className="rp-proyecto-chip">{proyectos[0]}</span>
          )}
          <button type="button" className="rp-btn-primary" onClick={abrirUploadVacio} disabled={!proyectoSel}>
            + Subir plano
          </button>
        </div>
      </header>

      {proyectos.length === 0 && !loading && (
        <div className="rp-empty">
          No hay proyectos cargados para esta inmobiliaria.
        </div>
      )}

      {/* Banner de deep-link cuando el slug sugerido por un caso es un gap
          (no cargado todavía como plano común). */}
      {cchcSlugDeepLink && deepLinkConsumido && !loading && (() => {
        const yaCargado = planos.some(
          (p) => p.tipo === 'cchc' && p.subtipo_cchc === cchcSlugDeepLink && !p.vivienda_id
        );
        if (yaCargado) return null;
        const item = CATALOGO_CCHC_POR_SLUG[cchcSlugDeepLink];
        if (!item) return null;
        return (
          <div className="rp-deeplink-banner">
            <div>
              <strong>El caso sugiere consultar:</strong> {item.nombre}
              <span className="rp-deeplink-sub"> · no está cargado como plano CChC del proyecto.</span>
            </div>
            <button
              className="rp-btn-primary"
              onClick={() => abrirUploadGap(item)}
            >
              Subir ahora
            </button>
          </div>
        );
      })()}

      <div className="rp-body">
        {/* Sidebar izquierda: planos + gaps */}
        <aside className="rp-sidebar">
          <SidebarListado
            comunes={comunes}
            porVivienda={porVivienda}
            viviendasMap={viviendasMap}
            gaps={gaps}
            planoSelId={planoSelId}
            onSelectPlano={setPlanoSelId}
            onUploadGap={abrirUploadGap}
            onEliminar={onEliminar}
            loading={loading}
          />
        </aside>

        {/* Panel derecho: visor */}
        <section className="rp-viewer">
          {!planoSel && (
            <div className="pv-empty">
              <div className="pv-empty-title">Selecciona un plano</div>
              <div className="pv-empty-sub">Elige un plano de la lista para visualizarlo.</div>
            </div>
          )}
          {planoSel && signedUrlLoading && (
            <div className="rp-viewer-loading">Preparando plano…</div>
          )}
          {planoSel && signedUrl && (
            <PlanoViewer
              key={planoSel.id}
              url={signedUrl}
              filename={`${planoSel.nombre || 'plano'}.pdf`}
            />
          )}
        </section>
      </div>

      {uploadOpen && (
        <UploadModal
          onClose={() => setUploadOpen(false)}
          onUploaded={async () => { setUploadOpen(false); await recargarPlanos(); }}
          inmobiliariaId={inmobiliariaId}
          proyectoEdificio={proyectoSel}
          viviendasMap={viviendasMap}
          preset={uploadPreset}
          onError={setAsyncError}
        />
      )}
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Sidebar con listado de planos agrupados por categoría y gaps CChC.
// ──────────────────────────────────────────────────────────────────────────

function SidebarListado({
  comunes, porVivienda, viviendasMap, gaps,
  planoSelId, onSelectPlano, onUploadGap, onEliminar, loading,
}) {
  // Agrupar comunes por categoría
  const comunesPorCat = useMemo(() => {
    const m = new Map();
    for (const p of comunes) {
      const k = p.categoria || 'Sin categoría';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(p);
    }
    return m;
  }, [comunes]);

  const viviendasConPlanos = useMemo(() => {
    return Array.from(porVivienda.keys())
      .map((id) => ({ id, codigo: viviendasMap[id]?.codigo_vivienda || id }))
      .sort((a, b) => String(a.codigo).localeCompare(String(b.codigo)));
  }, [porVivienda, viviendasMap]);

  if (loading) {
    return <div className="rp-side-loading">Cargando planos…</div>;
  }

  return (
    <div className="rp-side-scroll">
      {/* Sección: Gaps CChC */}
      <div className="rp-section">
        <div className="rp-section-title">
          <span>Planos CChC</span>
          <span className="rp-count">
            {CATALOGO_CCHC.length - gaps.length}/{CATALOGO_CCHC.length}
          </span>
        </div>
        {gaps.length > 0 && (
          <div className="rp-gaps">
            <div className="rp-gaps-title">Faltantes ({gaps.length})</div>
            {gaps.map((g) => (
              <button
                key={g.slug}
                className="rp-gap-item"
                onClick={() => onUploadGap(g)}
                title={`Subir: ${g.nombre}`}
              >
                <span className="rp-gap-dot" />
                <span className="rp-gap-nombre">{g.nombre}</span>
                <span className="rp-gap-cat">{g.categoria}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Sección: Comunes por categoría */}
      {comunes.length > 0 && (
        <div className="rp-section">
          <div className="rp-section-title">
            <span>Comunes del proyecto</span>
            <span className="rp-count">{comunes.length}</span>
          </div>
          {Array.from(comunesPorCat.keys()).sort().map((cat) => (
            <div key={cat} className="rp-cat">
              <div className="rp-cat-label">{cat}</div>
              {comunesPorCat.get(cat).map((p) => (
                <PlanoRow
                  key={p.id}
                  plano={p}
                  selected={p.id === planoSelId}
                  onSelect={() => onSelectPlano(p.id)}
                  onEliminar={() => onEliminar(p)}
                />
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Sección: Por vivienda */}
      {viviendasConPlanos.length > 0 && (
        <div className="rp-section">
          <div className="rp-section-title">
            <span>Por vivienda</span>
            <span className="rp-count">{viviendasConPlanos.length}</span>
          </div>
          {viviendasConPlanos.map((v) => (
            <div key={v.id} className="rp-cat">
              <div className="rp-cat-label">Vivienda {v.codigo}</div>
              {porVivienda.get(v.id).map((p) => (
                <PlanoRow
                  key={p.id}
                  plano={p}
                  selected={p.id === planoSelId}
                  onSelect={() => onSelectPlano(p.id)}
                  onEliminar={() => onEliminar(p)}
                />
              ))}
            </div>
          ))}
        </div>
      )}

      {comunes.length === 0 && viviendasConPlanos.length === 0 && (
        <div className="rp-side-empty">
          Todavía no hay planos en este proyecto. Empieza subiendo los 14 comunes del CChC.
        </div>
      )}
    </div>
  );
}

function PlanoRow({ plano, selected, onSelect, onEliminar }) {
  const subtipo = plano.subtipo_cchc
    ? (CATALOGO_CCHC_POR_SLUG[plano.subtipo_cchc]?.nombre || plano.subtipo_cchc)
    : null;
  return (
    <div className={`rp-row${selected ? ' selected' : ''}`}>
      <button type="button" className="rp-row-main" onClick={onSelect} title={plano.nombre}>
        <div className="rp-row-nombre">{plano.nombre}</div>
        <div className="rp-row-meta">
          <span className={`rp-chip rp-chip-${plano.tipo}`}>
            {plano.tipo === 'cchc' ? 'CChC' : 'Privado'}
          </span>
          {plano.version && <span className="rp-chip-version">{plano.version}</span>}
          {subtipo && plano.tipo === 'cchc' && (
            <span className="rp-row-subtipo" title={subtipo}>{subtipo}</span>
          )}
        </div>
      </button>
      <button
        className="rp-row-del"
        onClick={onEliminar}
        title="Eliminar plano"
        aria-label="Eliminar"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M3 4h8M5.5 4V2.5h3V4M4 4l.5 7.5a1 1 0 001 1h3a1 1 0 001-1L10 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Modal de subida.
// ──────────────────────────────────────────────────────────────────────────

// ──────────────────────────────────────────────────────────────────────────
// Modal de subida — soporta drag-and-drop + multi-archivo.
//
// Dos modos derivados del nº de archivos en la cola:
//  - 1 archivo  → modo detalle: tipo (CChC|Privado), subtipo CChC del
//    catálogo, vivienda, categoría, versión, nombre libre.
//  - 2+ archivos → modo bulk: tipo forzado 'privado' (CChC es 1 plano por
//    slug, no aplica), categoría y vivienda compartidas, nombre auto =
//    basename del archivo (sin extensión), versión vacía. El ejecutivo
//    puede editar el nombre de cada fila antes de subir.
//
// Upload secuencial para no saturar el bucket. Cada fila muestra su estado
// (queued / uploading / done / error). Si alguna falla, el modal queda
// abierto con el diagnóstico por fila.
// ──────────────────────────────────────────────────────────────────────────

function filenameToNombre(name) {
  return String(name || 'plano')
    .replace(/\.[^.]+$/, '')     // drop extension
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Plano';
}

function UploadModal({ onClose, onUploaded, inmobiliariaId, proyectoEdificio, viviendasMap, preset, onError }) {
  // Cola de archivos: {id, file, nombre, status, error?}
  const [queue, setQueue] = useState([]);
  const [tipo, setTipo]               = useState(preset?.tipo || 'cchc');
  const [subtipoCchc, setSubtipoCchc] = useState(preset?.subtipoCchc || '');
  const [categoria, setCategoria]     = useState(preset?.categoria || '');
  const [version, setVersion]         = useState('');
  const [viviendaId, setViviendaId]   = useState(preset?.viviendaId || ''); // '' = común
  const [err, setErr]                 = useState(null);
  const [subiendo, setSubiendo]       = useState(false);
  const [dragging, setDragging]       = useState(false);

  const esBulk = queue.length > 1;
  const tipoEfectivo = esBulk ? 'privado' : tipo;

  // Autocompletar categoría/nombre cuando se elige un subtipo CChC (solo
  // tiene sentido en modo single-file).
  const onChangeSubtipo = (slug) => {
    setSubtipoCchc(slug);
    const item = CATALOGO_CCHC_POR_SLUG[slug];
    if (item) {
      setCategoria(item.categoria);
      if (queue.length === 1) {
        setQueue((q) => q.map((it, i) => i === 0 && !it.nombreEditado ? { ...it, nombre: item.nombre } : it));
      }
    }
  };

  const viviendaOptions = useMemo(() => {
    return Object.values(viviendasMap).sort((a, b) =>
      String(a.codigo_vivienda || '').localeCompare(String(b.codigo_vivienda || '')));
  }, [viviendasMap]);

  // Agregar archivos a la cola (desde input o drop). Filtra no-PDFs y los
  // que excedan el tamaño máximo; los errores se acumulan en `err`.
  const agregarArchivos = (fileList) => {
    const arr = Array.from(fileList || []);
    const rechazos = [];
    const aceptados = [];
    for (const f of arr) {
      if (f.type !== 'application/pdf') { rechazos.push(`${f.name}: no es PDF`); continue; }
      if (f.size > MAX_UPLOAD_MB * 1024 * 1024) { rechazos.push(`${f.name}: supera ${MAX_UPLOAD_MB} MB`); continue; }
      aceptados.push({
        id: `${f.name}-${f.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file: f,
        nombre: filenameToNombre(f.name),
        nombreEditado: false,
        status: 'queued',
        error: null,
      });
    }
    setErr(rechazos.length ? rechazos.join(' · ') : null);
    setQueue((q) => [...q, ...aceptados]);
  };

  const onFileInput = (e) => {
    agregarArchivos(e.target.files);
    e.target.value = ''; // permite re-seleccionar el mismo archivo
  };
  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    agregarArchivos(e.dataTransfer?.files);
  };
  const onDragOver = (e) => { e.preventDefault(); setDragging(true); };
  const onDragLeave = () => setDragging(false);

  const quitarDeQueue = (id) => setQueue((q) => q.filter((it) => it.id !== id));
  const actualizarNombre = (id, nombre) =>
    setQueue((q) => q.map((it) => it.id === id ? { ...it, nombre, nombreEditado: true } : it));

  const onSubmit = async (e) => {
    e.preventDefault();
    setErr(null);
    if (!queue.length) { setErr('Arrastra o selecciona al menos un PDF.'); return; }
    if (tipoEfectivo === 'cchc' && !subtipoCchc) { setErr('Elige el subtipo CChC.'); return; }
    if (!categoria.trim()) { setErr('La categoría es obligatoria.'); return; }
    if (queue.some((it) => !it.nombre.trim())) { setErr('Todos los archivos necesitan nombre.'); return; }

    setSubiendo(true);
    let huboError = false;
    for (const it of queue) {
      if (it.status === 'done') continue; // reintento: salteamos los ya subidos
      setQueue((q) => q.map((x) => x.id === it.id ? { ...x, status: 'uploading', error: null } : x));
      try {
        await subirPlano({
          file: it.file,
          inmobiliariaId,
          proyectoEdificio,
          viviendaId: viviendaId || null,
          categoria: categoria.trim(),
          tipo: tipoEfectivo,
          subtipoCchc: tipoEfectivo === 'cchc' ? subtipoCchc : null,
          nombre: it.nombre.trim(),
          version: version.trim() || null,
        });
        setQueue((q) => q.map((x) => x.id === it.id ? { ...x, status: 'done' } : x));
      } catch (e2) {
        huboError = true;
        setQueue((q) => q.map((x) => x.id === it.id ? { ...x, status: 'error', error: e2.message || 'Error' } : x));
        if (onError) onError(e2);
      }
    }
    setSubiendo(false);
    if (!huboError) {
      await onUploaded();
    }
  };

  const completados = queue.filter((it) => it.status === 'done').length;
  const fallidos = queue.filter((it) => it.status === 'error').length;
  const progresoPct = queue.length ? Math.round((completados / queue.length) * 100) : 0;

  return (
    <div className="rp-modal-backdrop" onClick={onClose}>
      <div className="rp-modal" onClick={(e) => e.stopPropagation()}>
        <div className="rp-modal-header">
          <h2>Subir planos{esBulk ? ` · ${queue.length}` : ''}</h2>
          <button type="button" className="rp-modal-close" onClick={onClose} aria-label="Cerrar">×</button>
        </div>
        <form onSubmit={onSubmit} className="rp-modal-body">

          {/* Dropzone */}
          <label
            className={`rp-dropzone${dragging ? ' dragging' : ''}`}
            onDrop={onDrop}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
          >
            <input
              type="file"
              accept="application/pdf"
              multiple
              onChange={onFileInput}
              style={{ display: 'none' }}
            />
            <div className="rp-dropzone-icon">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>
              </svg>
            </div>
            <div className="rp-dropzone-main">
              {dragging
                ? 'Soltá los PDFs para agregarlos a la cola'
                : 'Arrastrá PDFs aquí o haz click para seleccionar'}
            </div>
            <div className="rp-dropzone-sub">
              Acepta múltiples archivos · máx {MAX_UPLOAD_MB} MB c/u
            </div>
          </label>

          {/* Cola */}
          {queue.length > 0 && (
            <div className="rp-queue">
              {queue.map((it, idx) => (
                <div key={it.id} className={`rp-queue-item rp-queue-${it.status}`}>
                  <div className="rp-queue-icon">
                    {it.status === 'done'      ? '✓' :
                     it.status === 'error'     ? '!' :
                     it.status === 'uploading' ? '↑' :
                                                 String(idx + 1)}
                  </div>
                  <div className="rp-queue-body">
                    <input
                      type="text"
                      className="rp-queue-nombre"
                      value={it.nombre}
                      onChange={(e) => actualizarNombre(it.id, e.target.value)}
                      disabled={subiendo || it.status === 'done'}
                      placeholder="Nombre del plano"
                    />
                    <div className="rp-queue-meta">
                      <span>{it.file.name}</span>
                      <span>·</span>
                      <span>{(it.file.size / 1024 / 1024).toFixed(1)} MB</span>
                      {it.error && <span className="rp-queue-err"> · {it.error}</span>}
                    </div>
                  </div>
                  {!subiendo && it.status !== 'done' && (
                    <button
                      type="button"
                      className="rp-queue-del"
                      onClick={() => quitarDeQueue(it.id)}
                      aria-label="Quitar"
                    >×</button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Progreso */}
          {subiendo && (
            <div className="rp-progress">
              <div className="rp-progress-bar"><div className="rp-progress-fill" style={{ width: `${progresoPct}%` }} /></div>
              <div className="rp-progress-label">
                Subiendo {completados} de {queue.length}… {fallidos > 0 && <span className="rp-queue-err">({fallidos} con error)</span>}
              </div>
            </div>
          )}

          {/* Metadata compartida */}
          <div className="rp-form-grid">
            {!esBulk && (
              <label className="rp-field">
                <span>Tipo</span>
                <select value={tipo} onChange={(e) => setTipo(e.target.value)} disabled={subiendo}>
                  <option value="cchc">CChC (común)</option>
                  <option value="privado">Privado</option>
                </select>
              </label>
            )}
            {esBulk && (
              <div className="rp-field rp-bulk-hint">
                <span>Tipo</span>
                <div>Privado (bulk no aplica a CChC)</div>
              </div>
            )}

            <label className="rp-field">
              <span>Vivienda</span>
              <select value={viviendaId} onChange={(e) => setViviendaId(e.target.value)} disabled={subiendo}>
                <option value="">— Común del proyecto —</option>
                {viviendaOptions.map((v) => (
                  <option key={v.id} value={v.id}>{v.codigo_vivienda}</option>
                ))}
              </select>
            </label>

            {tipoEfectivo === 'cchc' && (
              <label className="rp-field rp-field-full">
                <span>Subtipo CChC</span>
                <select value={subtipoCchc} onChange={(e) => onChangeSubtipo(e.target.value)} disabled={subiendo}>
                  <option value="">— Elegir del catálogo —</option>
                  {CATALOGO_CCHC.map((c) => (
                    <option key={c.slug} value={c.slug}>{c.nombre} · {c.categoria}</option>
                  ))}
                </select>
              </label>
            )}

            <label className="rp-field">
              <span>Categoría</span>
              <input
                type="text"
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
                placeholder="Ej: Sanitario, Eléctrico…"
                disabled={subiendo}
              />
            </label>

            <label className="rp-field">
              <span>Versión</span>
              <input
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="Ej: Rev.A"
                disabled={subiendo}
              />
            </label>
          </div>

          {err && <div className="rp-form-error">{err}</div>}

          <div className="rp-modal-footer">
            <button type="button" className="rp-btn-ghost" onClick={onClose} disabled={subiendo}>
              Cancelar
            </button>
            <button type="submit" className="rp-btn-primary" disabled={subiendo || queue.length === 0}>
              {subiendo
                ? `Subiendo ${completados}/${queue.length}…`
                : fallidos > 0
                  ? `Reintentar ${fallidos}`
                  : queue.length > 1
                    ? `Subir ${queue.length} planos`
                    : 'Subir plano'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
