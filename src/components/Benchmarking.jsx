import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { listarCasosConVivienda } from '../lib/casos';
import { useQueryError } from '../lib/supabaseQuery';
import { useUi } from '../context/UiContext';
import VeraBrandBar from './shared/VeraBrandBar';
import './PremiumTab.css';

// Benchmarking — comparación contra industria CChC. Gratuito (plan Starter).
// El análisis avanzado (causa raíz con IA, alertas predictivas, KPIs extendidos)
// sigue siendo exclusivo del plan Premium / Enterprise.

// ── Benchmarks CChC ─────────────────────────────────────────────────────────
const BENCHMARKS_CCHC = [
  { key: 'satisfaccion_general',       label: 'Satisfacción general posventa',  descripcion: 'Propietarios satisfechos con el proceso',             industria: 57,   objetivo: 75, unidad: '%',       mejor_es: 'mayor' },
  { key: 'insatisfaccion_atencion',    label: 'Insatisfacción con la atención', descripcion: 'Propietarios que evalúan atención con nota 1-4',      industria: 46,   objetivo: 15, unidad: '%',       mejor_es: 'menor' },
  { key: 'satisfaccion_solucion',      label: 'Satisfacción con la solución',   descripcion: 'Propietarios satisfechos con la solución recibida',   industria: 62,   objetivo: 80, unidad: '%',       mejor_es: 'mayor' },
  { key: 'insatisfaccion_rapidez',     label: 'Insatisfacción con la rapidez',  descripcion: 'Propietarios insatisfechos con la rapidez',           industria: 29,   objetivo: 10, unidad: '%',       mejor_es: 'menor' },
  { key: 'propietarios_con_problemas', label: 'Propietarios con problemas',     descripcion: 'Propietarios que reportan problemas',                 industria: 55,   objetivo: 20, unidad: '%',       mejor_es: 'menor' },
  { key: 'req_por_vivienda',           label: 'Requerimientos por vivienda',    descripcion: 'Promedio de solicitudes por vivienda entregada',      industria: 0.14, objetivo: 0.05, unidad: 'req/viv', mejor_es: 'menor' },
];

function resumenBenchmark(kpis) {
  const sobre = BENCHMARKS_CCHC.filter((b) => {
    const v = kpis[b.key];
    if (v == null) return false;
    return b.mejor_es === 'mayor' ? v > b.industria : v < b.industria;
  }).length;
  const total = BENCHMARKS_CCHC.filter((b) => kpis[b.key] != null).length;
  if (total === 0) return 'Sin datos suficientes para comparar con la industria.';
  if (sobre === total) return `Estás sobre la industria en todos los indicadores medidos. ✓`;
  if (sobre === 0)     return `Hay oportunidades de mejora en todos los indicadores.`;
  return `Estás sobre la industria en ${sobre} de ${total} indicadores medidos.`;
}

// ── BenchmarkCard (idéntica a la de PremiumTab) ─────────────────────────────
function BenchmarkCard({ benchmark, valorPropio, isDark }) {
  const { label, descripcion, industria, objetivo, unidad, mejor_es } = benchmark;
  const sinDatos = valorPropio == null;
  // Paletas de badge según tema (dark usa tonos oscuros saturados).
  const P = isDark ? {
    neutro:   { color: 'var(--text-muted)', bg: 'var(--bg-muted)'    },
    cumple:   { color: '#95c97a',           bg: '#14240c'            },
    mejora:   { color: '#9cc3ff',           bg: '#0f1d33'            },
    enlinea:  { color: 'var(--text-soft)',  bg: 'var(--bg-muted)'    },
    bajo:     { color: '#ff9a92',           bg: '#3a1414'            },
  } : {
    neutro:   { color: 'var(--text-muted)', bg: '#f5f4f0' },
    cumple:   { color: '#27500a',           bg: '#eaf3de' },
    mejora:   { color: '#0c447c',           bg: '#e6f1fb' },
    enlinea:  { color: 'var(--text-soft)',  bg: '#f0efeb' },
    bajo:     { color: '#791f1f',           bg: '#fcebeb' },
  };
  let badge = { texto: 'Sin datos suficientes', ...P.neutro };

  if (!sinDatos) {
    const mejora = mejor_es === 'mayor' ? valorPropio > industria : valorPropio < industria;
    const cumple = mejor_es === 'mayor' ? valorPropio >= objetivo : valorPropio <= objetivo;
    if (cumple)                                       badge = { texto: '✓ Sobre el objetivo',      ...P.cumple  };
    else if (mejora)                                  badge = { texto: '↑ Sobre la industria',     ...P.mejora  };
    else if (Math.abs(valorPropio - industria) <= 3)  badge = { texto: '~ En línea con industria', ...P.enlinea };
    else                                              badge = { texto: '↓ Bajo la industria',      ...P.bajo    };
  }

  // Color de la barra "Tu empresa" — en dark usamos tonos más luminosos
  // para no depender del color del badge (que tiene poco contraste sobre bg oscuro).
  const fillColor = isDark
    ? (badge.texto.includes('Sobre el objetivo')    ? '#95c97a'
       : badge.texto.includes('Sobre la industria') ? '#9cc3ff'
       : badge.texto.includes('Bajo')               ? '#ff9a92'
       : '#7f7d75')
    : badge.color;

  const maxVal = Math.max(industria, objetivo, valorPropio || 0, 1);
  const escala = (v) => Math.round((v / (maxVal * 1.2)) * 100);
  const fmt = (v) => v == null ? '—' : unidad === '%' ? `${v}%` : `${v} ${unidad}`;

  return (
    <div className="pt-bench-card">
      <div className="pt-bench-label">{label}</div>
      <div className="pt-bench-desc">{descripcion}</div>

      <div className="pt-bench-bars">
        <div className="pt-bench-row">
          <span className="pt-bench-row-label">Tu empresa</span>
          <div className="pt-bench-track">
            {!sinDatos && (
              <div className="pt-bench-fill"
                   style={{ width: `${escala(valorPropio)}%`, background: fillColor, transition: 'width .6s ease' }} />
            )}
          </div>
          <span className="pt-bench-row-val strong">{sinDatos ? '—' : fmt(valorPropio)}</span>
        </div>

        <div className="pt-bench-row">
          <span className="pt-bench-row-label" title="Fuente: Estudio CChC / GFK Adimark 2015">CChC 2015 ⓘ</span>
          <div className="pt-bench-track">
            <div className="pt-bench-fill" style={{ width: `${escala(industria)}%`, background: isDark ? '#5a5a55' : '#b4b2a9', transition: 'width .6s ease' }} />
          </div>
          <span className="pt-bench-row-val">{fmt(industria)}</span>
        </div>

        <div className="pt-bench-row">
          <span className="pt-bench-row-label">Objetivo</span>
          <div className="pt-bench-track rel">
            <div className="pt-bench-mark" style={{ left: `${escala(objetivo)}%` }} />
          </div>
          <span className="pt-bench-row-val obj">{fmt(objetivo)}</span>
        </div>
      </div>

      <span className="pt-bench-badge" style={{ background: badge.bg, color: badge.color }}>
        {badge.texto}
      </span>
    </div>
  );
}

// ── Componente principal ────────────────────────────────────────────────────
export default function Benchmarking({ onNavegar }) {
  const [data, setData] = useState([]);
  const [totalViviendas, setTotalViviendas] = useState(0);
  const [loading, setLoading] = useState(true);
  const { setAsyncError, throwIfError } = useQueryError();
  const { theme } = useUi();
  const isDark = theme === 'dark';

  throwIfError();

  useEffect(() => {
    let cancelado = false;
    async function cargar() {
      setLoading(true);
      try {
        // Cargamos en paralelo casos + total viviendas (para el denominador
        // de propietarios_con_problemas y req_por_vivienda). Si la tabla
        // viviendas no responde, caemos a distinct vivienda_id de casos.
        const [{ data: effective }, { count: vivCount }] = await Promise.all([
          listarCasosConVivienda(),
          supabase.from('viviendas').select('id', { count: 'exact', head: true }),
        ]);
        if (cancelado) return;
        setData(effective);
        if (vivCount && vivCount > 0) {
          setTotalViviendas(vivCount);
        } else {
          // Fallback: distinct viviendas con casos
          const distintas = new Set((effective || []).map((c) => c.vivienda_id).filter(Boolean));
          setTotalViviendas(distintas.size || 0);
        }
      } catch (err) {
        if (!cancelado) { setData([]); setAsyncError(err); }
      } finally {
        if (!cancelado) setLoading(false);
      }
    }
    cargar();
    return () => { cancelado = true; };
  }, [setAsyncError]);

  const kpisPropio = useMemo(() => {
    const casos = data;
    const conCsat = casos.filter((c) => c.csat != null);
    const sat4   = conCsat.filter((c) => c.csat >= 4).length;   // satisfechos (4-5)
    const sat3   = conCsat.filter((c) => c.csat === 3).length;  // neutros
    const insat2 = conCsat.filter((c) => c.csat <= 2).length;   // insatisfechos (1-2)
    const neutroOinsat = conCsat.length - sat4;

    // Viviendas distintas que han reportado al menos un problema.
    const viviendasConCasos = new Set(casos.map((c) => c.vivienda_id).filter(Boolean)).size;

    // Heurística para diferenciar "atención" (tiempo de respuesta inicial)
    // de "solución" (resultado final) usando solo el CSAT disponible.
    // Dado que no hay columnas separadas, usamos proxies:
    // - satisfaccion_solucion = CSAT ≥ 4 en casos cerrados/resueltos (calidad del arreglo)
    // - satisfaccion_general  = CSAT ≥ 4 en todos los casos con CSAT
    const conCsatCerrados = conCsat.filter((c) => ['Resuelta', 'Cerrada'].includes(c.estado));
    const sat4Cerrados = conCsatCerrados.filter((c) => c.csat >= 4).length;

    return {
      satisfaccion_general:    conCsat.length >= 5 ? Math.round((sat4 / conCsat.length) * 100) : null,
      insatisfaccion_atencion: conCsat.length >= 5 ? Math.round((insat2 / conCsat.length) * 100) : null,
      satisfaccion_solucion:   conCsatCerrados.length >= 5
        ? Math.round((sat4Cerrados / conCsatCerrados.length) * 100)
        : null,
      insatisfaccion_rapidez:  conCsat.length >= 5 ? Math.round(((insat2 + sat3) / conCsat.length) * 100) : null,
      // Propietarios con problemas: % de viviendas DISTINTAS con al menos un caso.
      propietarios_con_problemas: totalViviendas > 0
        ? Math.min(100, Math.round((viviendasConCasos / totalViviendas) * 100))
        : null,
      req_por_vivienda: totalViviendas > 0
        ? parseFloat((casos.length / totalViviendas).toFixed(2))
        : null,
    };
  }, [data, totalViviendas]);

  const resumen = resumenBenchmark(kpisPropio);

  // Folio "corporativo" del benchmark (BV-AAAA-MMDD-### derivado del minuto).
  const ahora = new Date();
  const folio = `BV-${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}${String(ahora.getDate()).padStart(2, '0')}-${String(ahora.getHours() * 60 + ahora.getMinutes()).padStart(4, '0')}`;
  const fechaFmt = ahora.toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="pt-root">
      <VeraBrandBar
        product="Vera Intelligence"
        tagline="Tu operación comparada con la industria inmobiliaria chilena"
      />

      {loading ? (
        <div className="pt-loading">Cargando datos…</div>
      ) : (
        <article className="pt-report">
          <header className="pt-report-head">
            <div className="pt-report-head-left">
              <div className="pt-report-doctype">Benchmark sectorial</div>
              <h1 className="pt-report-title">Posición de tu inmobiliaria</h1>
              <div className="pt-report-meta">
                <span><strong>Referencia:</strong> CChC / GFK Adimark 2015</span>
                <span className="pt-report-meta-sep">·</span>
                <span><strong>Emitido:</strong> {fechaFmt}</span>
                <span className="pt-report-meta-sep">·</span>
                <span className="pt-report-folio">Folio {folio}</span>
              </div>
            </div>
            <div className="pt-report-head-right">
              <img src="/vera.png" alt="" className="pt-report-watermark" width={72} height={72} aria-hidden="true" />
            </div>
          </header>

          <div className="pt-report-section-title">
            <span className="pt-report-section-num">01</span>
            Resumen ejecutivo de Vera
          </div>
          <p className="pt-report-resumen">{resumen}</p>

          <div className="pt-report-section-title">
            <span className="pt-report-section-num">02</span>
            Indicadores comparados
          </div>
          <div className="pt-bench-grid">
            {BENCHMARKS_CCHC.map((b) => (
              <BenchmarkCard key={b.key} benchmark={b} valorPropio={kpisPropio[b.key]} isDark={isDark} />
            ))}
          </div>

          <div className="pt-fuente-nota">
            <span className="pt-fuente-icon">📊</span>
            <div>
              <div className="pt-fuente-title">Fuente de los benchmarks de industria</div>
              <div>
                Estudio de Percepción de Satisfacción de Clientes de Empresas
                Inmobiliarias ({' '}
                <a href="https://www.cchc.cl" target="_blank" rel="noopener noreferrer">CChC</a>
                {' '}/{' '}
                <a href="https://www.gfk.com" target="_blank" rel="noopener noreferrer">GFK Adimark</a>
                , 2015). Muestra: 410 encuestados, 71 inmobiliarias (40 socias CChC).
              </div>
            </div>
          </div>

          {/* ── Promo Premium ──────────────────────────────────────── */}
          <div
            onClick={() => onNavegar?.('premium')}
            style={{
              marginTop: 24,
              padding: '18px 20px',
              background: isDark
                ? 'linear-gradient(135deg, var(--bg-card) 0%, var(--bg-muted) 100%)'
                : 'linear-gradient(135deg, #fafafa 0%, var(--surface-50) 100%)',
              border: '0.5px solid var(--border-200)',
              borderLeft: '3px solid var(--vera-sun, #FFA028)',
              borderRadius: 12,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              flexWrap: 'wrap',
              cursor: 'pointer',
            }}
          >
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
              <span style={{ fontSize: 28 }}>✨</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink-900)', marginBottom: 2 }}>
                  Análisis avanzado y sugerencias con IA
                </div>
                <div style={{ fontSize: 12, color: 'var(--ink-500, #5f5e5a)' }}>
                  Plan Premium — causa raíz, reincidencia por vivienda, SLA compliance y sugerencias de mejora continua generadas con Claude.
                </div>
              </div>
            </div>
            <span style={{
              fontSize: 12,
              color: 'var(--ink-400)',
              fontStyle: 'italic',
              whiteSpace: 'nowrap',
            }}>
              Ver pestaña ✨ Premium →
            </span>
          </div>

          <footer className="pt-report-foot">
            <div className="pt-report-firma">
              <img src="/vera.png" alt="" className="pt-firma-logo" width={32} height={32} aria-hidden="true" />
              <div className="pt-firma-text">
                <div className="pt-firma-nombre">Vera Intelligence</div>
                <div className="pt-firma-rol">Análisis de postventa inmobiliaria</div>
              </div>
            </div>
          </footer>
        </article>
      )}
    </div>
  );
}
