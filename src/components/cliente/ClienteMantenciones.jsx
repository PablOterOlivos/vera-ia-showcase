// ClienteMantenciones — vista detalle del propietario sobre su manual de
// mantenciones (Sprint 8).
//
// Muestra:
//   1. Pentagrama (radar 5 ejes CCHC) con score general de su vivienda
//   2. Sección "Pendientes" — recordatorios vencidos o de hoy aún no marcados
//   3. Sección "Próximas" — los que vienen, ordenados por fecha (top 8)
//
// Acción del cliente: marcar como hecha → POST /api/cliente/accion
//   {tipo:'completar_mantencion', recordatorio_id}.

import React, { useEffect, useState, useCallback } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import { useUi } from '../../context/UiContext';
import VeraLogo from '../VeraLogo';
import MiCuentaMenuCliente from './MiCuentaMenuCliente';
import PentagramaMantencion from '../PentagramaMantencion';
import CompletarMantencionModal from './CompletarMantencionModal';
import SolicitarPresupuestoModal from './SolicitarPresupuestoModal';
import MisCotizacionesCard from './MisCotizacionesCard';
import ClienteTabBar from './ClienteTabBar';
import { calcularScoresDesde } from '../../lib/scoring';
import './ClienteMantenciones.css';
import './ClienteTabBar.css';

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

function formatFecha(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: '2-digit' });
}

function diasRespectoHoy(iso) {
  if (!iso) return null;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const fp = new Date(iso);
  fp.setHours(0, 0, 0, 0);
  return Math.round((fp.getTime() - hoy.getTime()) / 86400000);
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

function MantencionCard({ rec, onAbrirValidar, onPedirPresupuesto }) {
  const dias = diasRespectoHoy(rec.fecha_programada);
  const vencida = dias != null && dias < 0;
  const hoy = dias === 0;
  const t = rec.mantencion_tipo;

  let etiquetaFecha;
  if (vencida) {
    etiquetaFecha = `Vencida hace ${Math.abs(dias)} día${Math.abs(dias) === 1 ? '' : 's'}`;
  } else if (hoy) {
    etiquetaFecha = 'Programada para hoy';
  } else if (dias != null && dias > 0 && dias <= 30) {
    etiquetaFecha = `En ${dias} día${dias === 1 ? '' : 's'}`;
  } else if (t?.mes) {
    etiquetaFecha = `En ${MESES[t.mes - 1]}`;
  } else {
    etiquetaFecha = formatFecha(rec.fecha_programada);
  }

  return (
    <div className={`cm-card${vencida ? ' cm-card--vencida' : ''}`}>
      <div className="cm-card-top">
        <div className="cm-card-tit">{t?.nombre || 'Mantención'}</div>
        {t?.categoria && <span className="cm-card-cat">{t.categoria}</span>}
      </div>

      {t?.descripcion && (
        <p className="cm-card-desc">{t.descripcion}</p>
      )}

      <div className="cm-card-bottom">
        <span className={`cm-card-fecha${vencida ? ' cm-card-fecha--vencida' : ''}`}>
          {vencida ? '⚠ ' : '📅 '}{etiquetaFecha}
        </span>
        <div className="cm-card-actions">
          {onPedirPresupuesto && (
            <button
              type="button"
              className="cm-card-btn cm-card-btn--secundario"
              onClick={() => onPedirPresupuesto(rec)}
              title="Solicita cotización a técnicos certificados de tu ciudad"
            >
              💰 Pedir presupuesto
            </button>
          )}
          {onAbrirValidar && (
            <button
              type="button"
              className="cm-card-btn"
              onClick={() => onAbrirValidar(rec)}
            >
              ✓ Ya la hice
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function HechaCard({ rec, onEvaluacionLista }) {
  const t = rec.mantencion_tipo;
  const { fetchAuth } = useClienteAuth();
  const [evaluando, setEvaluando] = useState(false);
  const [evalLocal, setEvalLocal] = useState(null);

  const tieneFotos = !!(rec.foto_antes_url && rec.foto_despues_url);
  const evaluacion = evalLocal || (rec.evaluacion_ia
    ? { veredicto: rec.evaluacion_ia, comentario: rec.evaluacion_ia_obs }
    : null);

  async function pedirEvaluacion() {
    if (evaluando) return;
    setEvaluando(true);
    try {
      const res = await fetchAuth('/api/cliente/casos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'evaluar_mantencion', recordatorio_id: rec.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo evaluar');
      setEvalLocal({ veredicto: data.veredicto, comentario: data.comentario });
      onEvaluacionLista?.();
    } catch (e) {
      alert('Vera no pudo evaluar: ' + e.message);
    } finally {
      setEvaluando(false);
    }
  }

  return (
    <div className="cm-hecha">
      <div className="cm-hecha-fotos">
        {rec.foto_antes_url && (
          <a className="cm-hecha-foto" href={rec.foto_antes_url} target="_blank" rel="noreferrer">
            <img src={rec.foto_antes_url} alt="Antes" loading="lazy" />
            <span className="cm-hecha-foto-tag">Antes</span>
          </a>
        )}
        {rec.foto_despues_url && (
          <a className="cm-hecha-foto" href={rec.foto_despues_url} target="_blank" rel="noreferrer">
            <img src={rec.foto_despues_url} alt="Después" loading="lazy" />
            <span className="cm-hecha-foto-tag">Después</span>
          </a>
        )}
      </div>
      <div className="cm-hecha-body">
        <div className="cm-hecha-tit">{t?.nombre || 'Mantención'}</div>
        <div className="cm-hecha-meta">
          {t?.categoria && <span>{t.categoria}</span>}
          {rec.completado_en && <span>Validada: {formatFecha(rec.completado_en)}</span>}
        </div>
        {(rec.maestro_nombre || rec.maestro_rut) && (
          <div className="cm-hecha-maestro">
            <span className="cm-hecha-maestro-label">Ejecutó:</span>{' '}
            {rec.maestro_nombre}
            {rec.maestro_rut && <span className="cm-hecha-maestro-rut"> · {rec.maestro_rut}</span>}
          </div>
        )}

        {/* Vera Vision: revisar fotos antes/después con IA */}
        {tieneFotos && !evaluacion && (
          <button
            type="button"
            className="cm-vera-eval-btn"
            onClick={pedirEvaluacion}
            disabled={evaluando}
          >
            {evaluando ? 'Vera está revisando…' : '✨ Pedir evaluación a Vera'}
          </button>
        )}
        {evaluacion && <EvaluacionBadge eval={evaluacion} />}
      </div>
    </div>
  );
}

function EvaluacionBadge({ eval: ev }) {
  const map = {
    aprobada:      { icono: '✅', label: 'Vera aprobó la mantención',     color: '#059669', bg: 'rgba(16,185,129,0.10)' },
    observaciones: { icono: '⚠',  label: 'Vera te dejó observaciones',     color: '#b45309', bg: 'rgba(245,158,11,0.10)' },
    rechazada:     { icono: '❌', label: 'Vera necesita que la rehagas',   color: '#dc2626', bg: 'rgba(220,38,38,0.10)' },
  };
  const s = map[ev.veredicto] || { icono: '🤖', label: 'Evaluación de Vera', color: 'var(--text-muted)', bg: 'var(--bg-muted)' };
  return (
    <div className="cm-vera-eval" style={{ background: s.bg, color: s.color }}>
      <div className="cm-vera-eval-titulo">
        <span style={{ fontSize: 18 }}>{s.icono}</span>
        <strong>{s.label}</strong>
      </div>
      {ev.comentario && (
        <div className="cm-vera-eval-coment">{ev.comentario}</div>
      )}
    </div>
  );
}

export default function ClienteMantenciones() {
  const { fetchAuth, cliente } = useClienteAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [marcadoOk, setMarcadoOk] = useState(null);
  const [validandoRec, setValidandoRec] = useState(null); // recordatorio que se está validando en el modal
  const [pidiendoPresupuestoRec, setPidiendoPresupuestoRec] = useState(null); // recordatorio para solicitar cotización

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAuth('/api/cliente/casos?view=mantenciones');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = body.detail ? ` · ${body.detail}` : '';
        setError((body.error || 'No se pudo cargar') + detail);
        return;
      }
      setData(body);
    } catch (err) {
      if (err.message !== 'Sesión expirada') {
        setError('Error de conexión. Prueba de nuevo.');
      }
    } finally {
      setLoading(false);
    }
  }, [fetchAuth]);

  useEffect(() => { cargar(); }, [cargar]);

  // Llamado por el modal cuando el cliente tiene los 4 campos completos.
  // Lanza el POST y recarga la vista. Si falla, propaga el error al modal
  // (throw) para que muestre el detalle al usuario.
  const submitValidacion = useCallback(async ({ foto_antes, foto_despues, maestro_nombre, maestro_rut }) => {
    if (!validandoRec) return;
    const res = await fetchAuth('/api/cliente/accion', {
      method: 'POST',
      body: JSON.stringify({
        tipo: 'completar_mantencion',
        recordatorio_id: validandoRec.id,
        foto_antes,
        foto_despues,
        maestro_nombre,
        maestro_rut,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body.error || 'No se pudo validar la mantención');
    }
    setMarcadoOk(validandoRec.id);
    setValidandoRec(null);
    await cargar();
    setTimeout(() => setMarcadoOk(null), 2500);
  }, [fetchAuth, cargar, validandoRec]);

  const pendientes = data?.pendientes ?? [];
  const proximas   = data?.proximas   ?? [];
  const hechas     = data?.hechas     ?? [];
  const scores     = data ? calcularScoresDesde(data.recordatorios_score || []) : null;
  const codigoViv  = data?.vivienda?.codigo_vivienda || cliente?.vivienda?.codigo_vivienda;

  return (
    <div className="cm-root cliente-with-tabbar">
      <header className="cm-header">
        <button type="button" className="cm-back" onClick={() => navegarA('/cliente')}>
          ← Volver
        </button>
        <div className="cm-header-logo"><VeraLogo size={16} /></div>
        <div className="cm-header-actions">
          <ThemeToggle />
          <MiCuentaMenuCliente />
        </div>
      </header>

      <main className="cm-main">
        {loading && <div className="cm-loading">Cargando tus mantenciones…</div>}

        {error && (
          <div className="cm-error">
            ⚠ {error}
            <button type="button" onClick={cargar}>Reintentar</button>
          </div>
        )}

        {!loading && !error && data && (
          <>
            <section className="cm-intro">
              <h1 className="cm-titulo">Mis mantenciones</h1>
              <p className="cm-sub">
                {codigoViv
                  ? `Manual del propietario aplicado a ${codigoViv}.`
                  : 'Manual del propietario aplicado a tu vivienda.'}
                {' '}Marca como hecha cada vez que completes una.
              </p>
            </section>

            {scores && (
              <section className="cm-pentagrama">
                <PentagramaMantencion
                  scores={scores}
                  codigoVivienda={codigoViv}
                  propietarioNombre={cliente?.nombre_completo}
                  size="md"
                />
              </section>
            )}

            {marcadoOk && (
              <div className="cm-toast" role="status">
                ✓ Mantención validada con respaldos
              </div>
            )}

            {/* Sprint 14 Bloque D: solicitudes de cotización del cliente.
                Solo se renderiza si hay alguna activa. */}
            <MisCotizacionesCard />

            <section className="cm-section">
              <h2 className="cm-section-titulo">
                ⚠ Pendientes {pendientes.length > 0 && <span className="cm-section-count">{pendientes.length}</span>}
              </h2>
              {pendientes.length === 0 ? (
                <div className="cm-empty cm-empty--ok">
                  <div className="cm-empty-icon">✓</div>
                  <div className="cm-empty-text">Estás al día. No hay mantenciones vencidas.</div>
                </div>
              ) : (
                <div className="cm-list">
                  {pendientes.map(rec => (
                    <MantencionCard
                      key={rec.id}
                      rec={rec}
                      onAbrirValidar={setValidandoRec}
                      onPedirPresupuesto={setPidiendoPresupuestoRec}
                    />
                  ))}
                </div>
              )}
            </section>

            <section className="cm-section">
              <h2 className="cm-section-titulo">📅 Próximas</h2>
              {proximas.length === 0 ? (
                <div className="cm-empty">
                  <div className="cm-empty-text">Sin mantenciones programadas en el horizonte cercano.</div>
                </div>
              ) : (
                <div className="cm-list">
                  {proximas.map(rec => (
                    <MantencionCard
                      key={rec.id}
                      rec={rec}
                      /* No permitimos marcar lo que aún no toca; quedará como
                         futura cuando llegue su fecha. Pero sí permitimos pedir
                         presupuesto con anticipación para ir comparando. */
                      onPedirPresupuesto={setPidiendoPresupuestoRec}
                    />
                  ))}
                </div>
              )}
            </section>

            {hechas.length > 0 && (
              <section className="cm-section">
                <h2 className="cm-section-titulo">
                  ✓ Hechas <span className="cm-section-count">{hechas.length}</span>
                </h2>
                <div className="cm-list">
                  {hechas.map(rec => <HechaCard key={rec.id} rec={rec} onEvaluacionLista={cargar} />)}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      {validandoRec && (
        <CompletarMantencionModal
          rec={validandoRec}
          onClose={() => setValidandoRec(null)}
          onSubmit={submitValidacion}
        />
      )}

      {pidiendoPresupuestoRec && (
        <SolicitarPresupuestoModal
          rec={pidiendoPresupuestoRec}
          onClose={() => setPidiendoPresupuestoRec(null)}
          onSuccess={cargar}
        />
      )}

      <ClienteTabBar activeTab="mantenciones" />
    </div>
  );
}
