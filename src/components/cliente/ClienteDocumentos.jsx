// ClienteDocumentos — Sprint 13.2.
//
// Lista los documentos (planos, EETT, garantías, manuales) que la inmobiliaria
// dejó disponibles para la vivienda del propietario. Agrupados por categoría,
// con descarga vía signed URL del backend.

import React, { useEffect, useState, useCallback } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import VeraLogo from '../VeraLogo';
import MiCuentaMenuCliente from './MiCuentaMenuCliente';
import ClienteTabBar from './ClienteTabBar';
import { useUi } from '../../context/UiContext';
import './ClienteDocumentos.css';
import './ClienteTabBar.css';

// URL del manual del propietario CCHC, configurada en Vercel. Si no existe,
// no inyectamos el documento sintético.
const MANUAL_CCHC_URL = process.env.REACT_APP_MANUAL_CCHC_URL || '';

const CATEGORIA_META = {
  arquitectura:        { label: 'Planos de Arquitectura',     icon: '📐', order: 1 },
  estructura:          { label: 'Planos Estructurales',       icon: '🏗', order: 2 },
  instalaciones:       { label: 'Planos de Instalaciones',    icon: '🔧', order: 3 },
  eett:                { label: 'Especificaciones Técnicas',  icon: '📋', order: 4 },
  especificaciones:    { label: 'Especificaciones Técnicas',  icon: '📋', order: 4 },
  garantias:           { label: 'Garantías de Artefactos',    icon: '🔑', order: 5 },
  garantia:            { label: 'Garantías de Artefactos',    icon: '🔑', order: 5 },
  manual:              { label: 'Manuales de Usuario',        icon: '📖', order: 6 },
};

function categoriaMeta(cat) {
  if (!cat) return { label: 'Otros documentos', icon: '📄', order: 99 };
  const key = String(cat).toLowerCase().replace(/[\s.]+/g, '');
  return CATEGORIA_META[key] || { label: cat, icon: '📄', order: 99 };
}

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024)    return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function formatFecha(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
}

function ThemeToggle() {
  const { theme, toggleTheme } = useUi();
  const isDark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Modo claro' : 'Modo oscuro'}
      title={isDark ? 'Modo claro' : 'Modo oscuro'}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        width: 30, height: 30, border: '0.5px solid var(--border-200)',
        borderRadius: 7, background: 'var(--bg-muted)', color: 'var(--ink-500)',
        cursor: 'pointer', fontFamily: 'inherit',
      }}
    >
      {isDark ? (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4"/>
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>
        </svg>
      ) : (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
        </svg>
      )}
    </button>
  );
}

function DocumentoFila({ doc, onDescargar, descargandoId, activo }) {
  const fechaTxt = formatFecha(doc.fecha_entrega);
  const tamano   = formatBytes(doc.tamano_bytes);
  const partes   = [doc.version, fechaTxt, tamano].filter(Boolean);
  const ambitoTxt = doc.ambito === 'vivienda' ? 'De tu vivienda' : 'Del proyecto';
  const cargando  = descargandoId === doc.id;

  return (
    <div className={`cd-doc${activo ? ' cd-doc--activo' : ''}`}>
      <div className="cd-doc-meta">
        <div className="cd-doc-nombre">{doc.nombre}</div>
        {doc.descripcion && <div className="cd-doc-desc">{doc.descripcion}</div>}
        <div className="cd-doc-tags">
          <span className={`cd-doc-tag cd-doc-tag--${doc.ambito}`}>{ambitoTxt}</span>
          {partes.length > 0 && <span className="cd-doc-info">{partes.join(' · ')}</span>}
        </div>
      </div>
      <button
        type="button"
        className="cd-doc-btn"
        onClick={() => onDescargar(doc)}
        disabled={cargando}
        aria-label={`Abrir ${doc.nombre}`}
      >
        {cargando ? '…' : (activo ? 'Abierto' : 'Abrir')}
      </button>
    </div>
  );
}

export default function ClienteDocumentos() {
  const { cliente, fetchAuth } = useClienteAuth();
  const [vivienda, setVivienda]       = useState(null);
  const [documentos, setDocumentos]   = useState([]);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState(null);
  const [descargandoId, setDescargandoId] = useState(null);
  const [visor, setVisor]             = useState(null); // { url, nombre } | null

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res  = await fetchAuth('/api/cliente/casos?view=documentos');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'No se pudieron cargar tus documentos.');
        return;
      }
      setVivienda(data.vivienda || null);
      setDocumentos(data.documentos || []);
    } catch (err) {
      if (err.message !== 'Sesión expirada') {
        setError('Error de conexión. Intentá de nuevo.');
      }
    } finally {
      setLoading(false);
    }
  }, [fetchAuth]);

  useEffect(() => { cargar(); }, [cargar]);

  const descargar = async (doc) => {
    // Manual CCHC: documento sintético, no pasa por el backend.
    if (doc.id === 'cchc-manual') {
      setVisor({ docId: doc.id, url: doc.url, nombre: doc.nombre });
      return;
    }
    setDescargandoId(doc.id);
    try {
      const res  = await fetchAuth('/api/cliente/accion', {
        method: 'POST',
        body: JSON.stringify({ tipo: 'descargar_documento', documento_id: doc.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.payload?.url) {
        alert(data.error || 'No se pudo abrir el archivo.');
        return;
      }
      // Abrimos en el visor in-app. En desktop el visor vive en la columna
      // derecha (split view tipo RepositorioPlanos del ejecutivo), en mobile
      // se expande a full-screen con botón "← Volver" — todo controlado por
      // CSS responsive.
      setVisor({
        docId:  doc.id,
        url:    data.payload.url,
        nombre: data.payload.nombre || doc.nombre,
      });
    } catch (err) {
      if (err.message !== 'Sesión expirada') {
        alert('Error de conexión. Prueba de nuevo.');
      }
    } finally {
      setDescargandoId(null);
    }
  };

  // Documento sintético del manual del propietario CCHC: no vive en el
  // backend, se inyecta desde la env var REACT_APP_MANUAL_CCHC_URL para que
  // aparezca junto al resto y use el mismo visor.
  const documentosConManual = MANUAL_CCHC_URL
    ? [
        ...documentos,
        {
          id: 'cchc-manual',
          nombre: 'Manual del propietario (CCHC)',
          descripcion: 'Guía oficial de uso y mantención de tu vivienda.',
          categoria: 'manual',
          ambito: 'proyecto',
          url: MANUAL_CCHC_URL,
        },
      ]
    : documentos;

  // Agrupar por categoría con orden definido
  const grupos = {};
  for (const d of documentosConManual) {
    const meta = categoriaMeta(d.categoria);
    const key  = meta.label;
    if (!grupos[key]) grupos[key] = { meta, docs: [] };
    grupos[key].docs.push(d);
  }
  const gruposOrdenados = Object.entries(grupos)
    .sort(([, a], [, b]) => a.meta.order - b.meta.order);

  return (
    <div className="cd-root cliente-with-tabbar">
      <header className="cd-header">
        <div className="cd-header-left">
          <VeraLogo size={18} />
        </div>
        <div className="cd-header-right">
          <ThemeToggle />
          <MiCuentaMenuCliente />
        </div>
      </header>

      <div className="cd-saludo">
        <div className="cd-saludo-hi">Documentos de tu vivienda</div>
        <div className="cd-saludo-sub">
          {vivienda?.codigo_vivienda
            ? `Vivienda ${vivienda.codigo_vivienda}${vivienda.proyecto_edificio ? ' · ' + vivienda.proyecto_edificio : ''}`
            : (cliente?.vivienda?.codigo_vivienda
                ? `Vivienda ${cliente.vivienda.codigo_vivienda}`
                : 'Planos, EETT y garantías')}
        </div>
      </div>

      <main className="cd-main">
        <section className="cd-list-pane">
          {loading && <div className="cd-loading">Cargando tus documentos…</div>}

          {error && (
            <div className="cd-error">
              ⚠ {error}
              <button type="button" onClick={cargar}>Reintentar</button>
            </div>
          )}

          {!loading && !error && documentosConManual.length === 0 && (
            <div className="cd-empty">
              <div className="cd-empty-icon">📭</div>
              <div className="cd-empty-titulo">Sin documentos disponibles</div>
              <div className="cd-empty-sub">
                Tu inmobiliaria todavía no subió planos, EETT ni garantías para tu vivienda. Cuando lo haga, los vas a ver aquí.
              </div>
            </div>
          )}

          {!loading && !error && gruposOrdenados.map(([nombre, { meta, docs }]) => (
            <section key={nombre} className="cd-section">
              <h2 className="cd-section-titulo">
                <span aria-hidden="true">{meta.icon}</span> {nombre}
              </h2>
              <div className="cd-list">
                {docs.map(d => (
                  <DocumentoFila
                    key={d.id}
                    doc={d}
                    onDescargar={descargar}
                    descargandoId={descargandoId}
                    activo={visor?.docId === d.id}
                  />
                ))}
              </div>
            </section>
          ))}
        </section>

        {/* Visor PDF: panel inline en desktop (columna derecha siempre
            visible), overlay full-screen en mobile. CSS controla la
            diferencia con media query — ver ClienteDocumentos.css */}
        <section
          className={`cd-viewer-pane${visor ? ' cd-viewer-pane--active' : ''}`}
          aria-label={visor ? `Visor de ${visor.nombre}` : 'Visor de documentos'}
        >
          {visor ? (
            <>
              <div className="cd-visor-bar">
                <button
                  type="button"
                  className="cd-visor-back"
                  onClick={() => setVisor(null)}
                  aria-label="Cerrar visor"
                >
                  ← Volver
                </button>
                <span className="cd-visor-title" title={visor.nombre}>{visor.nombre}</span>
              </div>
              {/* zoom=page-fit hace que el plano apaisado quepa entero
                  al abrir (el cliente luego usa los controles +/- del
                  toolbar para acercarse). pagemode=none evita que el
                  sidebar "Document outline" tape el plano en mobile. */}
              <iframe
                key={visor.url}
                className="cd-visor-frame"
                src={`https://mozilla.github.io/pdf.js/web/viewer.html?file=${encodeURIComponent(visor.url)}#zoom=page-fit&pagemode=none`}
                title={visor.nombre}
              />
            </>
          ) : (
            <div className="cd-viewer-empty">
              <div className="cd-viewer-empty-icon" aria-hidden="true">📄</div>
              <div className="cd-viewer-empty-text">
                Elige un documento de la lista para verlo aquí
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="cd-footer">
        <span>Vera.ia · Documentos del propietario</span>
      </footer>

      <ClienteTabBar activeTab="documentos" />
    </div>
  );
}
