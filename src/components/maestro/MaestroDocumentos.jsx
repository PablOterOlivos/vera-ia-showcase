import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import './MaestroDocumentos.css';

const ESTADOS_VIGENTES = ['OT emitida', 'En ejecución', 'Reparación en ejecución', 'QC pendiente', 'QC rechazado', 'Entrega pendiente'];

// Mapping de especialidad del trabajador → categorías de planos relevantes.
// Mismo criterio que MisDocumentos del supervisor: el maestro ve solo lo que
// aporta a su trabajo de campo (planos + EETT), nunca garantías ni manuales.
const ESPECIALIDAD_A_CATEGORIAS = {
  'Electricidad':       ['instalaciones'],
  'Gasfitería':         ['instalaciones'],
  'Climatización':      ['instalaciones'],
  'Pintura':            ['arquitectura'],
  'Carpintería':        ['arquitectura'],
  'Vidriería':          ['arquitectura'],
  'Albañilería':        ['estructura', 'arquitectura'],
  'Impermeabilización': ['arquitectura', 'estructura'],
  'General':            ['arquitectura', 'estructura', 'instalaciones'],
};
const CATEGORIAS_TRANSVERSALES = ['eett', 'especificaciones'];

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
  arquitectura:      { label: 'Arquitectura',      icon: '📐' },
  estructura:        { label: 'Estructurales',     icon: '🏗' },
  instalaciones:     { label: 'Instalaciones',     icon: '🔧' },
  eett:              { label: 'EETT',              icon: '📋' },
  especificaciones:  { label: 'EETT',              icon: '📋' },
};

function categoriaMeta(cat) {
  if (!cat) return { label: 'Otros', icon: '📄' };
  const key = String(cat).toLowerCase().replace(/[\s.]+/g, '');
  return CATEGORIA_META[key] || { label: cat, icon: '📄' };
}

export default function MaestroDocumentos({ ejecutivo }) {
  const [docs,     setDocs]     = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState(null);
  const [abriendo, setAbriendo] = useState(null);

  const cargar = useCallback(async () => {
    if (!ejecutivo) return;
    setLoading(true); setError(null);
    try {
      // 1. Trabajador del maestro (con especialidad para filtrar planos)
      let trabajadorId = ejecutivo.trabajador_id ?? null;
      let especialidad = null;
      const { data: trab } = await supabase
        .from('trabajadores')
        .select('id, especialidad')
        .ilike('nombre', ejecutivo.nombre)
        .limit(1)
        .single();
      if (trab) {
        trabajadorId = trabajadorId || trab.id;
        especialidad = trab.especialidad;
      }
      if (!trabajadorId) { setDocs([]); return; }

      // 2. Proyectos donde tiene OT vigente (vía vivienda → proyecto_id)
      const { data: ots } = await supabase
        .from('casos_postventa')
        .select('vivienda:viviendas(proyecto_id)')
        .eq('trabajador_id', trabajadorId)
        .in('estado', ESTADOS_VIGENTES);

      const proyectoIds = [...new Set(
        (ots ?? []).map(o => o.vivienda?.proyecto_id).filter(Boolean)
      )];
      if (proyectoIds.length === 0) { setDocs([]); return; }

      // 3. Recuperar inmobiliaria_id de uno de los proyectos para filtrar planos.
      // Los planos viven asociados a inmobiliaria_id + categoría; el proyecto_id
      // se carga vía join indirecto pero el filtro principal es la inmobiliaria.
      const inmobiliariaId = ejecutivo.inmobiliaria_id || ejecutivo.inmobiliaria?.id;
      if (!inmobiliariaId) { setDocs([]); return; }

      // Categorías relevantes: planos según especialidad + EETT siempre.
      // Si la especialidad no está mapeada (ej. Jardinería), fallback a todas
      // las categorías de planos para no dejar la vista vacía.
      const catsEspecialidad = ESPECIALIDAD_A_CATEGORIAS[especialidad] ?? ['arquitectura', 'estructura', 'instalaciones'];
      const categoriasPermitidas = [...catsEspecialidad, ...CATEGORIAS_TRANSVERSALES];

      const { data, error: err } = await supabase
        .from('planos')
        .select('id, nombre, descripcion, categoria, version, fecha_entrega, tamano_bytes, num_paginas, storage_path, vivienda_id')
        .eq('inmobiliaria_id', inmobiliariaId)
        .in('categoria', categoriasPermitidas)
        .order('categoria', { ascending: true })
        .order('nombre',    { ascending: true });
      if (err) throw err;
      setDocs(data ?? []);
    } catch (e) { setError(e.message); }
    finally     { setLoading(false); }
  }, [ejecutivo]);

  useEffect(() => { cargar(); }, [cargar]);

  async function abrir(doc) {
    if (!doc.storage_path) return;
    setAbriendo(doc.id);
    try {
      const { data, error: err } = await supabase
        .storage.from('planos')
        .createSignedUrl(doc.storage_path, 3600);
      if (err || !data?.signedUrl) throw err || new Error('No se pudo abrir');
      window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
    } catch (e) {
      alert(`No se pudo abrir: ${e.message}`);
    } finally {
      setAbriendo(null);
    }
  }

  if (loading) return <div className="md-loading">Cargando documentos…</div>;
  if (error)   return <div className="md-error">⚠ {error} <button type="button" onClick={cargar} style={{marginLeft:8}}>Reintentar</button></div>;

  if (docs.length === 0) {
    return (
      <div className="md-empty">
        <div className="md-empty-icon">📁</div>
        <div className="md-empty-titulo">Sin documentos disponibles</div>
        <div className="md-empty-sub">
          Cuando tu inmobiliaria suba planos del proyecto donde trabajas, aparecerán aquí.
        </div>
      </div>
    );
  }

  // Agrupar por categoría
  const grupos = docs.reduce((acc, d) => {
    const key = (d.categoria || 'otros').toLowerCase();
    (acc[key] ||= []).push(d);
    return acc;
  }, {});

  return (
    <div className="md-root">
      {Object.entries(grupos).map(([cat, items]) => {
        const meta = categoriaMeta(cat);
        return (
          <section key={cat} className="md-section">
            <div className="md-section-titulo">
              {meta.icon} {meta.label}
            </div>
            <div className="md-list">
              {items.map(d => (
                <div key={d.id} className="md-doc">
                  <div className="md-doc-meta">
                    <div className="md-doc-nombre">{d.nombre || 'Sin nombre'}</div>
                    {d.descripcion && <div className="md-doc-desc">{d.descripcion}</div>}
                    <div className="md-doc-info">
                      {[
                        d.version && `v${d.version}`,
                        formatFecha(d.fecha_entrega),
                        formatBytes(d.tamano_bytes),
                        d.num_paginas && `${d.num_paginas} págs.`,
                      ].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="md-doc-btn"
                    onClick={() => abrir(d)}
                    disabled={abriendo === d.id || !d.storage_path}
                  >
                    {abriendo === d.id ? '…' : 'Abrir'}
                  </button>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
