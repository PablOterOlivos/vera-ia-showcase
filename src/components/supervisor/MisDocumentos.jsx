import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import './MisDocumentos.css';

// ── Helpers compartidos ──────────────────────────────────────────────────

function formatFecha(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024)    return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

const CATEGORIA_META = {
  arquitectura:        { label: 'Planos de Arquitectura',     icon: '📐', order: 1 },
  estructura:          { label: 'Planos Estructurales',       icon: '🏗', order: 2 },
  instalaciones:       { label: 'Planos de Instalaciones',    icon: '🔧', order: 3 },
  eett:                { label: 'Especificaciones Técnicas',  icon: '📋', order: 4 },
  especificaciones:    { label: 'Especificaciones Técnicas',  icon: '📋', order: 4 },
};

// Mapping especialidad → categorías de planos relevantes para el supervisor.
// Si la especialidad no está mapeada, fallback a todos los planos del
// proyecto (mejor mostrar de más que dejarlo vacío).
const ESPECIALIDAD_A_CATEGORIAS = {
  'Estructural':        ['estructura'],
  'Instalaciones':      ['instalaciones'],
  'Terminaciones':      ['arquitectura'],
  'Impermeabilización': ['arquitectura', 'estructura'],
  'Carpintería':        ['arquitectura'],
  'Climatización':      ['instalaciones'],
};

// Categorías visibles siempre, sin filtro por especialidad. EETT aplica
// transversal a cualquier supervisor.
const CATEGORIAS_TRANSVERSALES = ['eett', 'especificaciones'];

function categoriaMeta(cat) {
  if (!cat) return { label: 'Otros documentos', icon: '📄', order: 99 };
  const key = String(cat).toLowerCase().replace(/[\s.]+/g, '');
  return CATEGORIA_META[key] || { label: cat, icon: '📄', order: 99 };
}

// ── Fila de documento (mismo patrón visual que ClienteDocumentos) ───────

function DocumentoFila({ doc, viviendasMap, onAbrir, abriendoId, activo }) {
  const fechaTxt = formatFecha(doc.fecha_entrega);
  const tamano   = formatBytes(doc.tamano_bytes);
  const paginas  = doc.num_paginas ? `${doc.num_paginas} págs.` : null;
  const partes   = [doc.version && `v${doc.version}`, fechaTxt, tamano, paginas].filter(Boolean);
  const codigo   = doc.vivienda_id ? viviendasMap[doc.vivienda_id]?.codigo_vivienda : null;
  const ambito   = codigo ? 'vivienda' : 'proyecto';
  const ambitoTxt = codigo ? `Vivienda ${codigo}` : 'Del proyecto';
  const cargando = abriendoId === doc.id;

  return (
    <div className={`sd-doc${activo ? ' sd-doc--activo' : ''}`}>
      <div className="sd-doc-meta">
        <div className="sd-doc-nombre">{doc.nombre || 'Sin nombre'}</div>
        {doc.descripcion && <div className="sd-doc-desc">{doc.descripcion}</div>}
        <div className="sd-doc-tags">
          <span className={`sd-doc-tag sd-doc-tag--${ambito}`}>{ambitoTxt}</span>
          {partes.length > 0 && <span className="sd-doc-info">{partes.join(' · ')}</span>}
        </div>
      </div>
      <button
        type="button"
        className="sd-doc-btn"
        onClick={() => onAbrir(doc)}
        disabled={cargando || !doc.storage_path}
        aria-label={`Abrir ${doc.nombre}`}
      >
        {cargando ? '…' : (activo ? 'Abierto' : 'Abrir')}
      </button>
    </div>
  );
}

// ── Componente principal ────────────────────────────────────────────────

export default function MisDocumentos({ ejecutivo }) {
  const [planos,    setPlanos]    = useState([]);
  const [viviendas, setViviendas] = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState(null);
  const [abriendoId, setAbriendoId] = useState(null);
  const [visor,     setVisor]     = useState(null); // { docId, url, nombre } | null

  const cargar = useCallback(async () => {
    const inmobiliariaId = ejecutivo?.inmobiliaria_id;
    if (!inmobiliariaId) {
      setPlanos([]); setViviendas([]); setLoading(false);
      return;
    }
    setLoading(true); setError(null);
    try {
      // Categorías que el supervisor verá: las de su especialidad + EETT.
      // Sin mapping → fallback a todas las categorías para no dejar vacío.
      const categoriasEspecialidad = ESPECIALIDAD_A_CATEGORIAS[ejecutivo?.especialidad] || [];
      const categoriasFinal = [...new Set([...categoriasEspecialidad, ...CATEGORIAS_TRANSVERSALES])];

      let planosQuery = supabase
        .from('planos')
        .select('id, nombre, categoria, descripcion, version, fecha_entrega, storage_path, tamano_bytes, num_paginas, vivienda_id, proyecto_edificio')
        .eq('inmobiliaria_id', inmobiliariaId)
        .order('categoria')
        .order('nombre');
      if (categoriasEspecialidad.length > 0) {
        planosQuery = planosQuery.in('categoria', categoriasFinal);
      }
      // Viviendas de la inmobiliaria — sirven para mostrar el badge
      // "Vivienda XXX" en planos atados a una vivienda específica.
      const [planosRes, vivRes] = await Promise.all([
        planosQuery,
        supabase
          .from('viviendas')
          .select('id, codigo_vivienda, proyecto_edificio')
          .eq('inmobiliaria_id', inmobiliariaId),
      ]);
      setPlanos(planosRes.data || []);
      setViviendas(vivRes.data || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [ejecutivo?.inmobiliaria_id, ejecutivo?.especialidad]);

  useEffect(() => { cargar(); }, [cargar]);

  const viviendasMap = useMemo(() => {
    const m = {};
    for (const v of viviendas) m[v.id] = v;
    return m;
  }, [viviendas]);

  const grupos = useMemo(() => {
    const map = {};
    for (const p of planos) {
      const meta = categoriaMeta(p.categoria);
      const key  = meta.label;
      if (!map[key]) map[key] = { meta, docs: [] };
      map[key].docs.push(p);
    }
    return Object.entries(map).sort(([, a], [, b]) => a.meta.order - b.meta.order);
  }, [planos]);

  const abrirDoc = async (doc) => {
    if (!doc.storage_path) return;
    setAbriendoId(doc.id);
    try {
      const { data, error: err } = await supabase.storage
        .from('planos')
        .createSignedUrl(doc.storage_path, 3600);
      if (err || !data?.signedUrl) throw err || new Error('Sin URL');
      setVisor({ docId: doc.id, url: data.signedUrl, nombre: doc.nombre || 'Documento' });
    } catch (e) {
      alert(`No se pudo abrir el archivo: ${e.message}`);
    } finally {
      setAbriendoId(null);
    }
  };

  if (loading) {
    return <div className="sd-loading">Cargando documentos…</div>;
  }
  if (error) {
    return (
      <div className="sd-error">
        ⚠ {error}
        <button type="button" onClick={cargar}>Reintentar</button>
      </div>
    );
  }

  const especialidad = ejecutivo?.especialidad;
  const subTexto = especialidad
    ? `Planos de ${especialidad.toLowerCase()} y especificaciones técnicas del proyecto`
    : 'Planos y especificaciones técnicas del proyecto';

  return (
    <div className="sd-root">
      {/* Hero (paridad ClienteDocumentos): título + sub con contexto. */}
      <div className="sd-saludo">
        <div className="sd-saludo-hi">Documentos</div>
        <div className="sd-saludo-sub">{subTexto}</div>
      </div>

      <main className="sd-main">
        <section className="sd-list-pane">
          {planos.length === 0 ? (
            <div className="sd-empty">
              <div className="sd-empty-icon">📁</div>
              <div className="sd-empty-titulo">Sin documentos disponibles</div>
              <div className="sd-empty-sub">
                {especialidad
                  ? `No hay planos de ${especialidad.toLowerCase()} ni EETT subidos para este proyecto.`
                  : 'No hay planos ni EETT subidos para este proyecto.'}
              </div>
            </div>
          ) : (
            grupos.map(([nombre, { meta, docs }]) => (
              <section key={nombre} className="sd-section">
                <h2 className="sd-section-titulo">
                  <span aria-hidden="true">{meta.icon}</span> {nombre}
                  <span className="sd-section-count">{docs.length}</span>
                </h2>
                <div className="sd-list">
                  {docs.map(d => (
                    <DocumentoFila
                      key={d.id}
                      doc={d}
                      viviendasMap={viviendasMap}
                      onAbrir={abrirDoc}
                      abriendoId={abriendoId}
                      activo={visor?.docId === d.id}
                    />
                  ))}
                </div>
              </section>
            ))
          )}

        </section>

          {/* Visor: split en desktop, overlay en mobile (mismo patrón cliente) */}
          <section
            className={`sd-viewer-pane${visor ? ' sd-viewer-pane--active' : ''}`}
            aria-label={visor ? `Visor de ${visor.nombre}` : 'Visor de documentos'}
          >
            {visor ? (
              <>
                <div className="sd-visor-bar">
                  <button
                    type="button"
                    className="sd-visor-back"
                    onClick={() => setVisor(null)}
                    aria-label="Cerrar visor"
                  >
                    ← Volver
                  </button>
                  <span className="sd-visor-title" title={visor.nombre}>{visor.nombre}</span>
                </div>
                {/* zoom=page-fit + pagemode=none: mismo tratamiento que el
                    visor del cliente (planos apaisados caben enteros). */}
                <iframe
                  key={visor.url}
                  className="sd-visor-frame"
                  src={`https://mozilla.github.io/pdf.js/web/viewer.html?file=${encodeURIComponent(visor.url)}#zoom=page-fit&pagemode=none`}
                  title={visor.nombre}
                />
              </>
            ) : (
              <div className="sd-viewer-empty">
                <div className="sd-viewer-empty-icon" aria-hidden="true">📄</div>
                <div className="sd-viewer-empty-text">
                  Elige un documento de la lista para verlo aquí
                </div>
              </div>
            )}
          </section>
        </main>
    </div>
  );
}
