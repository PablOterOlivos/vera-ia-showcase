import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../lib/supabase';
import { listarCasosConVivienda } from '../lib/casos';
import { useQueryError } from '../lib/supabaseQuery';
import { useUi } from '../context/UiContext';
import { useAuth } from '../context/AuthContext';
import './PremiumTab.css';

// ── Informe Vera ─────────────────────────────────────────────────────────────
//
// Reporte profesional de mejora continua firmado por Vera. Los datos los
// procesa Vera Intelligence (motor propio + análisis con IA) y los devuelve
// con branding corporativo: encabezado con logotipo, número de informe,
// fecha de emisión y firma "Generado por Vera". El usuario debe sentir que
// es Vera quien le entrega el documento — no una IA genérica.

const CATEGORIA_COLOR_LIGHT = {
  'Proceso':   { bg: '#e6f1fb', color: '#0c447c' },
  'Material':  { bg: '#faeeda', color: '#92400e' },
  'Diseño':    { bg: '#f3e8ff', color: '#5b21b6' },
  'Mantención':{ bg: '#eaf3de', color: '#27500a' },
  'Gestión':   { bg: '#f0efeb', color: 'var(--text-soft)' },
};
const CATEGORIA_COLOR_DARK = {
  'Proceso':   { bg: '#0f1d33', color: '#9cc3ff' },
  'Material':  { bg: '#3a2a10', color: '#eab676' },
  'Diseño':    { bg: '#241233', color: '#c4a3ff' },
  'Mantención':{ bg: '#14240c', color: '#95c97a' },
  'Gestión':   { bg: 'var(--bg-muted)', color: 'var(--text-soft)' },
};

const IMPACTO_COLOR_LIGHT = {
  'Alto':  { bg: '#fcebeb', color: '#991b1b' },
  'Medio': { bg: '#faeeda', color: '#92400e' },
  'Bajo':  { bg: '#eaf3de', color: '#27500a' },
};
const IMPACTO_COLOR_DARK = {
  'Alto':  { bg: '#3a1414', color: '#ff9a92' },
  'Medio': { bg: '#3a2a10', color: '#eab676' },
  'Bajo':  { bg: '#14240c', color: '#95c97a' },
};

// Identificador "corporativo" del informe — IV-AAAA-MMDD-### (### = seq corta
// derivada del minuto del día). Es solo presentación; no se persiste.
function generarFolio(date = new Date()) {
  const y = date.getFullYear();
  const md = String(date.getMonth() + 1).padStart(2, '0') + String(date.getDate()).padStart(2, '0');
  const seq = String(date.getHours() * 60 + date.getMinutes()).padStart(4, '0');
  return `IV-${y}-${md}-${seq}`;
}

// ── Componente principal ─────────────────────────────────────────────────────
export default function PremiumTab() {
  const { ejecutivo } = useAuth();
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sugerencias, setSugerencias] = useState([]);
  const [sugerenciasLoading, setSugerenciasLoading] = useState(false);
  const [sugerenciasError, setSugerenciasError] = useState(null);
  const [generadoEn, setGeneradoEn] = useState(null);
  const [expandedIdx, setExpandedIdx] = useState(null);
  const { setAsyncError, throwIfError } = useQueryError();
  const { theme } = useUi();
  const isDark = theme === 'dark';
  const CATEGORIA_COLOR = isDark ? CATEGORIA_COLOR_DARK : CATEGORIA_COLOR_LIGHT;
  const IMPACTO_COLOR   = isDark ? IMPACTO_COLOR_DARK   : IMPACTO_COLOR_LIGHT;

  throwIfError();

  // Fetch casos
  useEffect(() => {
    let cancelado = false;
    async function cargar() {
      setLoading(true);
      try {
        const { data: effective } = await listarCasosConVivienda();
        if (!cancelado) setData(effective);
      } catch (err) {
        if (!cancelado) { setData([]); setAsyncError(err); }
      } finally {
        if (!cancelado) setLoading(false);
      }
    }
    cargar();
    return () => { cancelado = true; };
  }, [setAsyncError]);

  // Métricas (no se renderizan, pero las usa /api/premium-sugerencias)
  const metricas = useMemo(() => {
    if (!data.length) return null;

    const clasificados = data.filter((c) => c.resultado_ia);
    const aplican = clasificados.filter((c) =>
      c.resultado_ia?.includes('Aplica') && !c.resultado_ia?.includes('No'));
    const tasaCorresponde = clasificados.length
      ? Math.round((aplican.length / clasificados.length) * 100) : 0;

    const tiempos = data
      .filter((c) => c.fecha_cierre && c.fecha_ingreso)
      .map((c) => Math.round((new Date(c.fecha_cierre) - new Date(c.fecha_ingreso)) / (1000 * 60 * 60 * 24)));
    const promedioResolucion = tiempos.length
      ? Math.round(tiempos.reduce((a, b) => a + b, 0) / tiempos.length) : null;

    const porPartida = {};
    data.forEach((c) => {
      const p = c.partida || 'Sin clasificar';
      porPartida[p] = (porPartida[p] || 0) + 1;
    });
    const topPartidas = Object.entries(porPartida)
      .sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([nombre, count]) => ({ nombre, count, pct: Math.round((count / data.length) * 100) }));

    const porOrigen = {};
    data.forEach((c) => {
      const o = c.origen_raiz || 'Por determinar';
      porOrigen[o] = (porOrigen[o] || 0) + 1;
    });

    const porVivienda = {};
    data.forEach((c) => {
      const k = c.vivienda_id;
      if (k) porVivienda[k] = (porVivienda[k] || []).concat(c);
    });
    const viviendasConMas2 = Object.values(porVivienda).filter((cs) => cs.length >= 2);
    const tasaReincidencia = Object.keys(porVivienda).length
      ? Math.round((viviendasConMas2.length / Object.keys(porVivienda).length) * 100) : 0;

    const conSla = data.filter((c) => c.sla_fecha_limite);
    const dentroSla = conSla.filter((c) => {
      const cierre = c.fecha_cierre ? new Date(c.fecha_cierre) : new Date();
      return cierre <= new Date(c.sla_fecha_limite);
    });
    const slaCompliance = conSla.length
      ? Math.round((dentroSla.length / conSla.length) * 100) : null;

    return {
      tasaCorresponde, promedioResolucion, topPartidas, porOrigen,
      tasaReincidencia, slaCompliance,
      totalCasos: data.length,
      casosAbiertos: data.filter((c) => !['Cerrada', 'Resuelta', 'Rechazada'].includes(c.estado)).length,
    };
  }, [data]);

  const dataLen = data.length;
  const puedeGenerarIA = dataLen >= 10;
  const empresaNombre = ejecutivo?.inmobiliaria?.nombre_empresa || 'tu inmobiliaria';

  // Generación del Informe Vera
  async function generarInforme() {
    if (!metricas) return;
    setSugerenciasLoading(true);
    setSugerenciasError(null);
    setSugerencias([]);

    try {
      // Bearer JWT del ejecutivo logueado — el endpoint exige auth (Sprint 15.29)
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      const response = await fetch('/api/premium-sugerencias', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          metricas,
          inmobiliaria_id: ejecutivo?.inmobiliaria_id || null,
        }),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err?.error || `Error HTTP ${response.status}`);
      }
      const result = await response.json();
      setSugerencias(result.sugerencias || []);
      setGeneradoEn(new Date());
    } catch (e) {
      console.error(e);
      setSugerenciasError('No pudimos generar el informe ahora. Intenta de nuevo en unos segundos.');
    } finally {
      setSugerenciasLoading(false);
    }
  }

  const yaGenerado = sugerencias.length > 0 && generadoEn;
  const folio = generadoEn ? generarFolio(generadoEn) : null;
  const fechaFmt = generadoEn
    ? generadoEn.toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })
    : null;

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="pt-root">

      {/* ── Brand bar ── */}
      <div className="pt-brand">
        <img src="/vera.png" alt="Vera" className="pt-brand-logo" width={48} height={48} />
        <div className="pt-brand-text">
          <div className="pt-brand-product">Vera Intelligence</div>
          <div className="pt-brand-tagline">Inteligencia aplicada a la postventa inmobiliaria</div>
        </div>
      </div>

      {loading ? (
        <div className="pt-loading">Cargando datos…</div>
      ) : !metricas || dataLen < 5 ? (
        <div className="pt-empty">
          <div className="pt-empty-icon">📊</div>
          <div className="pt-empty-title">Vera necesita al menos 5 casos para emitir tu informe</div>
          <div className="pt-empty-sub">{empresaNombre} tiene {dataLen} caso{dataLen === 1 ? '' : 's'} registrado{dataLen === 1 ? '' : 's'} hasta ahora.</div>
        </div>
      ) : (
        <article className="pt-report">

          {/* ── Encabezado del informe ── */}
          <header className="pt-report-head">
            <div className="pt-report-head-left">
              <div className="pt-report-doctype">Informe corporativo</div>
              <h1 className="pt-report-title">Informe Vera</h1>
              <div className="pt-report-meta">
                <span><strong>Para:</strong> {empresaNombre}</span>
                <span className="pt-report-meta-sep">·</span>
                <span><strong>Periodo:</strong> últimos {metricas.totalCasos} casos</span>
                {fechaFmt && (
                  <>
                    <span className="pt-report-meta-sep">·</span>
                    <span><strong>Emitido:</strong> {fechaFmt}</span>
                  </>
                )}
                {folio && (
                  <>
                    <span className="pt-report-meta-sep">·</span>
                    <span className="pt-report-folio">Folio {folio}</span>
                  </>
                )}
              </div>
            </div>
            <div className="pt-report-head-right">
              <img src="/vera.png" alt="" className="pt-report-watermark" width={72} height={72} aria-hidden="true" />
            </div>
          </header>

          {/* ── Acción / estado ── */}
          {!yaGenerado && !sugerenciasLoading && (
            <div className="pt-report-cta">
              <div className="pt-report-cta-text">
                <div className="pt-report-cta-title">Solicita tu informe a Vera</div>
                <div className="pt-report-cta-sub">
                  Vera analiza tus casos de postventa y emite un informe ejecutivo con los
                  hallazgos más relevantes y acciones concretas de mejora continua.
                </div>
              </div>
              <button
                type="button"
                className="pt-btn primary pt-ia-btn"
                onClick={generarInforme}
                disabled={!puedeGenerarIA}
                title={!puedeGenerarIA ? 'Vera necesita al menos 10 casos' : ''}
              >
                Generar informe
              </button>
            </div>
          )}

          {!puedeGenerarIA && !yaGenerado && (
            <div className="pt-ia-warning">
              Vera necesita al menos 10 casos para emitir un informe robusto.
              {empresaNombre} tiene {dataLen} hasta ahora.
            </div>
          )}

          {sugerenciasLoading && (
            <div className="pt-ia-loading">
              <span className="pt-dot"></span>
              <span className="pt-dot"></span>
              <span className="pt-dot"></span>
              <span>Vera está revisando tus casos…</span>
            </div>
          )}

          {sugerenciasError && (
            <div className="pt-ia-error">⚠ {sugerenciasError}</div>
          )}

          {/* ── Cuerpo: hallazgos ── */}
          {yaGenerado && (
            <>
              <div className="pt-report-section-title">
                <span className="pt-report-section-num">01</span>
                Resumen ejecutivo
              </div>
              <p className="pt-report-resumen">
                Vera identificó <strong>{sugerencias.length} hallazgos prioritarios</strong> en
                los {metricas.totalCasos} casos analizados de {empresaNombre}. A continuación
                se detallan, ordenados por impacto y categoría, con su análisis y la acción
                recomendada por nuestro equipo.
              </p>

              <div className="pt-report-section-title">
                <span className="pt-report-section-num">02</span>
                Hallazgos y recomendaciones
              </div>
              <div className="pt-sugerencias">
                {sugerencias.map((s, i) => {
                  const normCat = (s.categoria || '').trim().toLowerCase();
                  const normImp = (s.impacto   || '').trim().toLowerCase();
                  const catKey = Object.keys(CATEGORIA_COLOR).find((k) => k.toLowerCase() === normCat);
                  const impKey = Object.keys(IMPACTO_COLOR).find((k) => k.toLowerCase() === normImp);
                  const catStyle = CATEGORIA_COLOR[catKey] || CATEGORIA_COLOR['Gestión'];
                  const impStyle = IMPACTO_COLOR[impKey]   || IMPACTO_COLOR['Medio'];
                  const expanded = expandedIdx === i;
                  return (
                    <div key={i} className={`pt-sugerencia${expanded ? ' expanded' : ''}`}>
                      <button
                        type="button"
                        className="pt-sugerencia-head"
                        onClick={() => setExpandedIdx(expanded ? null : i)}
                      >
                        <span className="pt-sugerencia-num">{String(i + 1).padStart(2, '0')}</span>
                        <span className="pt-sugerencia-titulo">{s.titulo}</span>
                        <span className="pt-sugerencia-chips">
                          {s.categoria && (
                            <span className="pt-chip" style={{ background: catStyle.bg, color: catStyle.color }}>
                              {s.categoria}
                            </span>
                          )}
                          {s.impacto && (
                            <span className="pt-chip" style={{ background: impStyle.bg, color: impStyle.color }}>
                              Impacto {s.impacto}
                            </span>
                          )}
                        </span>
                        <span className="pt-sugerencia-chev">{expanded ? '▴' : '▾'}</span>
                      </button>
                      {expanded && (
                        <div className="pt-sugerencia-body">
                          {s.problema && (
                            <div className="pt-sugerencia-block">
                              <div className="pt-sugerencia-label">Análisis de Vera</div>
                              <p>{s.problema}</p>
                            </div>
                          )}
                          {s.accion && (
                            <div className="pt-sugerencia-block">
                              <div className="pt-sugerencia-label">Acción recomendada</div>
                              <p>{s.accion}</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* ── Pie / firma ── */}
              <footer className="pt-report-foot">
                <div className="pt-report-firma">
                  <img src="/vera.png" alt="" className="pt-firma-logo" width={32} height={32} aria-hidden="true" />
                  <div className="pt-firma-text">
                    <div className="pt-firma-nombre">Vera Intelligence</div>
                    <div className="pt-firma-rol">Análisis de postventa inmobiliaria</div>
                  </div>
                </div>
                <button
                  type="button"
                  className="pt-btn pt-report-regen"
                  onClick={generarInforme}
                  disabled={sugerenciasLoading}
                >
                  ↻ Regenerar informe
                </button>
              </footer>
            </>
          )}
        </article>
      )}
    </div>
  );
}
