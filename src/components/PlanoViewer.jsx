import React, { useEffect, useRef, useState, useCallback } from 'react';

// ──────────────────────────────────────────────────────────────────────────
// Visor de planos PDF. Usa PDF.js cargado por CDN (ver public/index.html).
//
// Props:
//   url       URL firmada del PDF (Supabase Storage)
//   filename  nombre sugerido para descarga
//   onLoadedMeta   (opcional) cb({numPages}) cuando el doc termina de cargar
//
// Comportamiento:
//  - Espera a window.pdfjsLib (con retry cada 50ms hasta 5s)
//  - Renderiza en <canvas>. En retina multiplica por devicePixelRatio.
//  - Zoom: botones + fit width. Paginación: prev/next + input directo.
//  - Descarga: link con download attr (usa la URL firmada)
// ──────────────────────────────────────────────────────────────────────────

const CDN_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

function waitForPdfJs(timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    if (window.pdfjsLib) return resolve(window.pdfjsLib);
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (window.pdfjsLib) {
        clearInterval(iv);
        resolve(window.pdfjsLib);
      } else if (Date.now() - t0 > timeoutMs) {
        clearInterval(iv);
        reject(new Error('PDF.js no cargó. Verifica conexión al CDN.'));
      }
    }, 50);
  });
}

export default function PlanoViewer({ url, filename = 'plano.pdf', onLoadedMeta }) {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(1);
  const [scale, setScale] = useState(1);
  const [fitWidth, setFitWidth] = useState(true);
  const [loading, setLoading] = useState(true);
  const [renderErr, setRenderErr] = useState(null);
  const renderingRef = useRef(false);

  // Carga del documento
  useEffect(() => {
    let cancelled = false;
    if (!url) return;
    setLoading(true);
    setRenderErr(null);
    setPdfDoc(null);
    setPage(1);

    (async () => {
      try {
        const pdfjsLib = await waitForPdfJs();
        pdfjsLib.GlobalWorkerOptions.workerSrc = CDN_WORKER;
        const task = pdfjsLib.getDocument(url);
        const doc = await task.promise;
        if (cancelled) return;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        if (onLoadedMeta) onLoadedMeta({ numPages: doc.numPages });
      } catch (e) {
        if (!cancelled) setRenderErr(e.message || 'No se pudo cargar el plano');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [url, onLoadedMeta]);

  // Render de la página actual
  const renderPage = useCallback(async () => {
    if (!pdfDoc || !canvasRef.current || renderingRef.current) return;
    renderingRef.current = true;
    try {
      const pdfPage = await pdfDoc.getPage(page);
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');

      // Fit width: escala para que el ancho del PDF ocupe el contenedor.
      let effectiveScale = scale;
      if (fitWidth && containerRef.current) {
        const containerW = containerRef.current.clientWidth - 48; // padding interno
        const viewport1 = pdfPage.getViewport({ scale: 1 });
        effectiveScale = Math.max(0.3, Math.min(3, containerW / viewport1.width));
      }

      const dpr = window.devicePixelRatio || 1;
      const viewport = pdfPage.getViewport({ scale: effectiveScale });
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      await pdfPage.render({ canvasContext: ctx, viewport }).promise;
    } catch (e) {
      setRenderErr(e.message || 'Error al renderizar la página');
    } finally {
      renderingRef.current = false;
    }
  }, [pdfDoc, page, scale, fitWidth]);

  useEffect(() => { renderPage(); }, [renderPage]);

  // Re-render en resize si fit-width está activo
  useEffect(() => {
    if (!fitWidth) return;
    const onResize = () => renderPage();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [fitWidth, renderPage]);

  // Zoom helpers
  const zoomIn = () => {
    setFitWidth(false);
    const next = ZOOM_STEPS.find((s) => s > scale);
    if (next) setScale(next);
  };
  const zoomOut = () => {
    setFitWidth(false);
    const prev = [...ZOOM_STEPS].reverse().find((s) => s < scale);
    if (prev) setScale(prev);
  };
  const toggleFitWidth = () => setFitWidth((v) => !v);

  const goPrev = () => setPage((p) => Math.max(1, p - 1));
  const goNext = () => setPage((p) => Math.min(numPages || 1, p + 1));

  if (!url) {
    return (
      <div className="pv-empty">
        <div className="pv-empty-title">Selecciona un plano</div>
        <div className="pv-empty-sub">Elige un plano del listado para visualizarlo.</div>
      </div>
    );
  }

  return (
    <div className="pv-root">
      <div className="pv-toolbar" role="toolbar" aria-label="Controles del visor">
        <div className="pv-toolbar-group">
          <button type="button" className="pv-btn" onClick={zoomOut} disabled={!pdfDoc || scale <= ZOOM_STEPS[0]} title="Alejar">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M3 7h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
            </svg>
          </button>
          <span className="pv-scale">{fitWidth ? 'Ajustar' : `${Math.round(scale * 100)}%`}</span>
          <button type="button" className="pv-btn" onClick={zoomIn} disabled={!pdfDoc || scale >= ZOOM_STEPS[ZOOM_STEPS.length - 1]} title="Acercar">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M3 7h8M7 3v8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
            </svg>
          </button>
          <button
            className={`pv-btn${fitWidth ? ' active' : ''}`}
            onClick={toggleFitWidth}
            disabled={!pdfDoc}
            title="Ajustar al ancho"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M2 7h10M2 7l2-2M2 7l2 2M12 7l-2-2M12 7l-2 2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
        </div>

        {numPages > 1 && (
          <div className="pv-toolbar-group">
            <button type="button" className="pv-btn" onClick={goPrev} disabled={page <= 1} title="Página anterior">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M9 3L5 7l4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
            <span className="pv-page-label">
              <input
                type="number"
                min={1}
                max={numPages}
                value={page}
                onChange={(e) => {
                  const n = Math.max(1, Math.min(numPages, Number(e.target.value) || 1));
                  setPage(n);
                }}
                className="pv-page-input"
                aria-label="Número de página"
              />
              <span className="pv-page-total"> / {numPages}</span>
            </span>
            <button type="button" className="pv-btn" onClick={goNext} disabled={page >= numPages} title="Página siguiente">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M5 3l4 4-4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
          </div>
        )}

        <div className="pv-toolbar-group pv-toolbar-end">
          <a
            className="pv-btn pv-btn-primary"
            href={url}
            download={filename}
            target="_blank"
            rel="noreferrer"
            title="Descargar PDF"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M7 2v7M4 6l3 3 3-3M2 12h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            <span className="pv-btn-label">Descargar</span>
          </a>
        </div>
      </div>

      <div className="pv-canvas-wrap" ref={containerRef}>
        {loading && <div className="pv-loading">Cargando plano…</div>}
        {renderErr && (
          <div className="pv-error">
            <div className="pv-error-title">No se pudo cargar el plano</div>
            <div className="pv-error-msg">{renderErr}</div>
            <button type="button" className="pv-btn" onClick={() => window.location.reload()}>Reintentar</button>
          </div>
        )}
        {!loading && !renderErr && (
          <div className="pv-canvas-shell">
            <canvas ref={canvasRef} className="pv-canvas" />
          </div>
        )}
      </div>
    </div>
  );
}
