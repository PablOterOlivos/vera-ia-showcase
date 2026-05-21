// ClienteCaso — vista detalle de un caso desde el panel cliente.
//
// Acepta props.id con el UUID del caso. Carga el detalle completo desde
// /api/cliente/caso?id=... y, según el estado, muestra:
//
//   Entrega pendiente              → ChecklistRecepcion (modo cliente)
//   Resuelta + sin firma_propietario → FirmaDigital (modo cliente)
//   Cerrada (sin evaluación todavía) → EvaluacionCierre (modo cliente)
//   Cerrada y ya evaluado            → estado final solo lectura
//
// Reusamos los mismos 3 componentes que usa el supervisor — solo le pasamos
// el prop onSubmit que llama al endpoint backend autenticado en lugar de
// tocar Supabase directo.

import React, { useEffect, useState, useCallback } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import { useUi } from '../../context/UiContext';
import VeraLogo from '../VeraLogo';
import MiCuentaMenuCliente from './MiCuentaMenuCliente';
import ChecklistRecepcion from '../supervisor/ChecklistRecepcion';
import FirmaDigital from '../supervisor/FirmaDigital';
import EvaluacionCierre from '../supervisor/EvaluacionCierre';
import CasoEstado from './CasoEstado';
import { abrirActa } from '../../lib/actaPdf';
import { filtrarDocsPorPartida } from '../../lib/docsTecnicosPorPartida';
import './ClienteCaso.css';

function formatFecha(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-CL', {
    day: 'numeric', month: 'long', year: 'numeric',
  });
}

function navegarA(path) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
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

export default function ClienteCaso({ id }) {
  const { fetchAuth, cliente } = useClienteAuth();
  const [caso, setCaso] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAuth(`/api/cliente/casos?id=${encodeURIComponent(id)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = data.detail ? ` · ${data.detail}` : '';
        setError((data.error || 'No se pudo cargar el caso') + detail);
        return;
      }
      setCaso(data.caso);
    } catch (err) {
      if (err.message !== 'Sesión expirada') {
        setError('Error de conexión. Intentá de nuevo.');
      }
    } finally {
      setLoading(false);
    }
  }, [fetchAuth, id]);

  useEffect(() => { cargar(); }, [cargar]);

  // ── Handlers que delegan en endpoints autenticados ──────────────────────
  // Wrapper común para las 3 acciones — todas llegan al mismo endpoint
  // /api/cliente/accion con un body { tipo, caso_id, ...payload }
  const submitAccion = useCallback(async (tipo, payload) => {
    const res = await fetchAuth('/api/cliente/accion', {
      method: 'POST',
      body: JSON.stringify({ tipo, caso_id: id, ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Error al guardar');
    setCaso(prev => ({ ...prev, ...data.payload }));
  }, [fetchAuth, id]);

  const submitRecepcion  = useCallback(({ aprobada, obs }) => submitAccion('recepcion', { aprobada, obs }), [submitAccion]);
  const submitFirma      = useCallback(({ firma_data }) => submitAccion('firma', { firma_data }), [submitAccion]);
  const submitEvaluacion = useCallback((payload) => submitAccion('evaluacion', {
    eval_maestro_nota:    payload.eval_maestro_nota,
    eval_maestro_obs:     payload.eval_maestro_obs,
    eval_supervisor_nota: payload.eval_supervisor_nota,
    eval_supervisor_obs:  payload.eval_supervisor_obs,
  }), [submitAccion]);

  // ── Render ──────────────────────────────────────────────────────────────
  return (
    <div className="cc-root">
      <header className="cc-header">
        <button type="button" className="cc-back" onClick={() => navegarA('/cliente')}>
          ← Volver
        </button>
        <div className="cc-header-logo"><VeraLogo size={16} /></div>
        <div className="cc-header-actions">
          <ThemeToggle />
          <MiCuentaMenuCliente />
        </div>
      </header>

      <main className="cc-main">
        {loading && <div className="cc-loading">Cargando caso…</div>}

        {error && (
          <div className="cc-error">
            ⚠ {error}
            <button type="button" onClick={cargar}>Reintentar</button>
          </div>
        )}

        {!loading && !error && caso && (
          <>
            <section className="cc-summary">
              <div className="cc-summary-folio">{caso.folio || `Caso ${caso.id.slice(0, 6)}`}</div>
              <div className="cc-summary-estado">{caso.estado}</div>
              {caso.vivienda?.codigo_vivienda && (
                <div className="cc-summary-row">
                  🏠 <strong>{caso.vivienda.codigo_vivienda}</strong>
                  {caso.vivienda.proyecto_edificio ? ` · ${caso.vivienda.proyecto_edificio}` : ''}
                </div>
              )}
              {caso.vivienda?.direccion && (
                <div className="cc-summary-row cc-summary-row--soft">{caso.vivienda.direccion}</div>
              )}
              {caso.partida && <div className="cc-summary-row cc-summary-row--soft">Partida: {caso.partida}</div>}
              {caso.procedimiento_nombre && (
                <div className="cc-summary-row">🔧 {caso.procedimiento_nombre}</div>
              )}
              {caso.supervisor?.nombre && (
                <div className="cc-summary-row cc-summary-row--soft">Supervisor: {caso.supervisor.nombre}</div>
              )}
              {caso.descripcion_problema && (
                <div className="cc-reporte">
                  <span className="cc-reporte-label">Tu reporte</span>
                  <p>{caso.descripcion_problema}</p>
                </div>
              )}
              <div className="cc-summary-fechas">
                {caso.created_at && <span>Ingresado: {formatFecha(caso.created_at)}</span>}
                {caso.fecha_entrega && <span>Entrega: {formatFecha(caso.fecha_entrega)}</span>}
                {caso.fecha_cierre && <span>Cerrado: {formatFecha(caso.fecha_cierre)}</span>}
              </div>
            </section>

            {/* ── Timeline + bloque contextual (Sprint 8.1) ───────────────── */}
            <CasoEstado caso={caso} />

            {/* ── Documentos técnicos relevantes (Sprint 15.13) ──────────── */}
            <DocsTecnicosRelevantesCaso caso={caso} fetchAuth={fetchAuth} />

            {/* ── Entrega pendiente: cliente revisa y aprueba/rechaza ─────── */}
            {caso.estado === 'Entrega pendiente' && (
              <section className="cc-action">
                <ChecklistRecepcion
                  caso={caso}
                  onSubmit={submitRecepcion}
                />
              </section>
            )}

            {/* ── Resuelta sin firma: cliente firma ─────────────────────── */}
            {caso.estado === 'Resuelta' && !caso.firma_propietario && (
              <section className="cc-action">
                <FirmaDigital
                  caso={{ ...caso, propietario: { nombre_completo: cliente?.nombre_completo } }}
                  onSubmit={submitFirma}
                />
              </section>
            )}

            {/* ── Cerrada: ver acta + evaluación ─────────────────────── */}
            {caso.estado === 'Cerrada' && caso.firma_propietario && caso.firma_data && (
              <section className="cc-action cc-acta-disponible">
                <div className="cc-acta-info">
                  <div className="cc-acta-titulo">📄 Acta de entrega firmada</div>
                  <div className="cc-acta-sub">
                    Caso cerrado conforme — puedes volver a verla cuando quieras
                  </div>
                </div>
                <button
                  type="button"
                  className="cc-acta-btn"
                  onClick={() => abrirActa({
                    caso: { ...caso, propietario: { nombre_completo: cliente?.nombre_completo } },
                    firmaData: caso.firma_data,
                  })}
                >
                  Ver acta
                </button>
              </section>
            )}

            {caso.estado === 'Cerrada' && (
              <section className="cc-action">
                <EvaluacionCierre
                  caso={caso}
                  onSubmit={submitEvaluacion}
                />
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

/**
 * Sprint 15.13: muestra los documentos técnicos del proyecto que aplican
 * a la partida del caso (planos vivienda + EETT siempre; gas/bombas si
 * es sanitario; condominio si es estructura; etc.). El propietario los
 * puede abrir como referencia mientras Vera maneja su caso.
 *
 * Se oculta silenciosamente si no hay documentos cargados o si la
 * carga falla.
 */
const TIPO_LABEL_DOC_TEC = {
  tecnico_planos_viviendas:   { icono: '📐', label: 'Planos de la vivienda' },
  tecnico_planos_condominio:  { icono: '🗺️', label: 'Planos del condominio' },
  tecnico_plan_emergencia:    { icono: '🚨', label: 'Plan de emergencia' },
  tecnico_eett:               { icono: '📋', label: 'Especificaciones técnicas (EETT)' },
  tecnico_red_gas:            { icono: '🔥', label: 'Red de gas' },
  tecnico_sala_bombas:        { icono: '⚙️', label: 'Sala de bombas' },
  tecnico_otros:              { icono: '📎', label: 'Otro documento técnico' },
};

function DocsTecnicosRelevantesCaso({ caso, fetchAuth }) {
  const [docs, setDocs]       = useState(null);
  const [opening, setOpening] = useState(null);

  useEffect(() => {
    if (!caso?.partida) { setDocs([]); return; }
    let cancelado = false;
    (async () => {
      try {
        const r = await fetchAuth('/api/cliente/casos?view=tecnicos');
        const j = await r.json();
        if (cancelado) return;
        if (!r.ok || !Array.isArray(j.items)) { setDocs([]); return; }
        const filtrados = filtrarDocsPorPartida(j.items, caso.partida, caso.prioridad);
        setDocs(filtrados);
      } catch { if (!cancelado) setDocs([]); }
    })();
    return () => { cancelado = true; };
  }, [caso?.partida, caso?.prioridad, fetchAuth]);

  if (!docs || docs.length === 0) return null;

  async function abrir(doc) {
    if (opening) return;
    setOpening(doc.id);
    try {
      const r = await fetchAuth(`/api/cliente/casos?view=tecnico_url&doc_id=${doc.id}`);
      const j = await r.json();
      if (!r.ok || !j.url) throw new Error(j.error || 'No se pudo abrir');
      window.open(j.url, '_blank', 'noopener');
    } catch (e) {
      alert('No se pudo abrir: ' + e.message);
    } finally {
      setOpening(null);
    }
  }

  return (
    <section className="cc-section cc-docs-tec">
      <h3 className="cc-section-titulo">📁 Documentos del proyecto que pueden servirte</h3>
      <p className="cc-section-sub">
        Documentos técnicos vinculados a la partida <strong>{caso.partida}</strong>{' '}
        de tu caso. Te sirven como referencia para hablar con el maestro o
        especialista.
      </p>
      <ul className="cc-docs-tec-list">
        {docs.map(d => {
          const info = TIPO_LABEL_DOC_TEC[d.tipo] || TIPO_LABEL_DOC_TEC.tecnico_otros;
          return (
            <li key={d.id}>
              <button
                type="button"
                className="cc-docs-tec-item"
                onClick={() => abrir(d)}
                disabled={opening === d.id}
              >
                <span className="cc-docs-tec-icono">{info.icono}</span>
                <span className="cc-docs-tec-text">
                  <span className="cc-docs-tec-titulo">{info.label}</span>
                  <span className="cc-docs-tec-sub">{d.nombre_archivo}</span>
                </span>
                <span className="cc-docs-tec-cta">
                  {opening === d.id ? '…' : 'Abrir →'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
