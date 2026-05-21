// ComparadorPropuestasModal — modal donde el cliente compara las propuestas
// recibidas para una solicitud y adjudica a un proveedor (Sprint 14
// Bloque D).
//
// Layout: grid de cards con monto, plazo, garantía, rating del proveedor
// y CTA "Adjudicar a este proveedor". Al adjudicar, llama al endpoint
// /api/cliente/accion con tipo='adjudicar_propuesta' que dispara el
// trigger BD: cambia estado de solicitud + marca propuesta ganadora +
// expira las otras propuestas.

import React, { useState, useEffect, useMemo } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import './ComparadorPropuestasModal.css';

function fmtCLP(n) {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency', currency: 'CLP', maximumFractionDigits: 0,
  }).format(n || 0);
}

function StarRating({ rating, total }) {
  if (!total || total === 0) {
    return <span className="cpm-rating cpm-rating--mut">Sin trabajos previos</span>;
  }
  const r = Number(rating || 0);
  return (
    <span className="cpm-rating">
      ★ {r.toFixed(1)} <span className="cpm-rating-mut">· {total} trabajo{total === 1 ? '' : 's'}</span>
    </span>
  );
}

export default function ComparadorPropuestasModal({
  solicitudId, propuestas, solicitud, onClose, onAdjudicado,
}) {
  const { fetchAuth } = useClienteAuth();
  const [seleccionada, setSeleccionada] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState(null);

  // Cerrar con ESC
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !confirmando) onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmando, onClose]);

  // Solo propuestas en estado 'enviada' son adjudicables
  const enviadas = useMemo(
    () => (propuestas || []).filter(p => p.estado === 'enviada'),
    [propuestas]
  );

  // Para resaltar el "más barato" y "más rápido"
  const minMonto = useMemo(
    () => enviadas.length > 0 ? Math.min(...enviadas.map(p => Number(p.monto_clp))) : null,
    [enviadas]
  );
  const minPlazo = useMemo(
    () => enviadas.length > 0 ? Math.min(...enviadas.map(p => Number(p.plazo_dias))) : null,
    [enviadas]
  );

  async function adjudicar() {
    if (!seleccionada) return;
    setConfirmando(true);
    setError(null);
    try {
      const res = await fetchAuth('/api/cliente/accion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipo:         'adjudicar_propuesta',
          solicitud_id: solicitudId,
          propuesta_id: seleccionada,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo adjudicar');
      onAdjudicado?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setConfirmando(false);
    }
  }

  return (
    <div className="cpm-overlay" role="dialog" aria-modal="true">
      <div className="cpm-card">
        <div className="cpm-header">
          <div>
            <h2 className="cpm-titulo">💰 Comparar propuestas</h2>
            {solicitud?.mantencion_tipo?.nombre && (
              <p className="cpm-sub">
                Para: <strong>{solicitud.mantencion_tipo.nombre}</strong>
              </p>
            )}
          </div>
          <button type="button" className="cpm-close"
            onClick={() => !confirmando && onClose?.()}
            disabled={confirmando}
            aria-label="Cerrar"
          >✕</button>
        </div>

        {enviadas.length === 0 ? (
          <div className="cpm-empty">
            Aún no hay propuestas para comparar. Cuando los proveedores
            respondan, vas a verlas acá.
          </div>
        ) : (
          <>
            <div className="cpm-info">
              Compará monto, plazo y garantía de cada propuesta. Una vez que
              adjudiques, las demás propuestas quedan automáticamente
              rechazadas y el proveedor ganador recibe los datos para
              contactarte.
            </div>

            <div className="cpm-grid">
              {enviadas.map(p => {
                const esMinMonto = Number(p.monto_clp) === minMonto;
                const esMinPlazo = Number(p.plazo_dias) === minPlazo;
                const elegido = seleccionada === p.id;
                return (
                  <article
                    key={p.id}
                    className={`cpm-prop${elegido ? ' cpm-prop--sel' : ''}`}
                    onClick={() => !confirmando && setSeleccionada(p.id)}
                  >
                    <header className="cpm-prop-header">
                      <strong>{p.proveedor?.nombre || '—'}</strong>
                      <StarRating
                        rating={p.proveedor?.rating}
                        total={p.proveedor?.trabajos_count}
                      />
                    </header>

                    <div className="cpm-prop-monto">
                      {fmtCLP(Number(p.monto_clp))}
                      {esMinMonto && enviadas.length > 1 && (
                        <span className="cpm-tag cpm-tag--ok">💸 Más bajo</span>
                      )}
                    </div>

                    <div className="cpm-prop-meta">
                      <div>
                        <span className="cpm-prop-meta-label">Plazo</span>
                        <span>
                          {p.plazo_dias} día{p.plazo_dias === 1 ? '' : 's'}
                          {esMinPlazo && enviadas.length > 1 && (
                            <span className="cpm-tag cpm-tag--ok">⚡ Más rápido</span>
                          )}
                        </span>
                      </div>
                      <div>
                        <span className="cpm-prop-meta-label">Garantía</span>
                        <span>
                          {p.garantia_meses} {p.garantia_meses === 1 ? 'mes' : 'meses'}
                        </span>
                      </div>
                    </div>

                    <div className="cpm-prop-detalle">
                      {p.detalle}
                    </div>

                    <div className="cpm-prop-radio">
                      <input
                        type="radio"
                        name="propuesta"
                        checked={elegido}
                        onChange={() => setSeleccionada(p.id)}
                        disabled={confirmando}
                      />
                      <span>{elegido ? '✓ Seleccionada' : 'Seleccionar'}</span>
                    </div>
                  </article>
                );
              })}
            </div>

            {error && <div className="cpm-error">⚠ {error}</div>}

            <div className="cpm-actions">
              <button type="button" className="cpm-btn-secondary"
                onClick={() => !confirmando && onClose?.()}
                disabled={confirmando}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="cpm-btn-primary"
                onClick={adjudicar}
                disabled={!seleccionada || confirmando}
              >
                {confirmando
                  ? 'Adjudicando…'
                  : seleccionada
                  ? '🏆 Adjudicar a este proveedor'
                  : 'Selecciona una propuesta'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
