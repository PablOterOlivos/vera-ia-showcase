// MisCotizacionesCard — sección que aparece en ClienteMantenciones con
// las solicitudes de cotización activas del cliente (Sprint 14 Bloque D).
//
// Muestra:
//   - Solicitudes en estado 'abierta' (sin propuestas todavía) → estado de espera
//   - Solicitudes en estado 'con_propuestas' (1+ propuestas recibidas) → CTA
//     'Comparar y adjudicar' que abre el ComparadorPropuestasModal
//   - Solicitudes 'adjudicada' recientes → resumen "ya elegiste a X"
//
// El polling es manual (botón refrescar) para no spamear queries.
// Cuando se sume notificación push de "nueva propuesta", se puede
// auto-refrescar al recibirla.

import React, { useState, useEffect, useCallback } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import ComparadorPropuestasModal from './ComparadorPropuestasModal';
import CalificarCotizacionModal from './CalificarCotizacionModal';
import './MisCotizacionesCard.css';

function fechaCorta(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-CL', {
    day: 'numeric', month: 'short',
  });
}

export default function MisCotizacionesCard() {
  const { fetchAuth } = useClienteAuth();
  const [solicitudes, setSolicitudes] = useState([]);
  const [propuestasPorSol, setPropuestasPorSol] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [comparandoSolId, setComparandoSolId] = useState(null);
  const [calificandoSolId, setCalificandoSolId] = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAuth('/api/cliente/casos?view=cotizaciones');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudieron cargar las cotizaciones');
      }
      setSolicitudes(data.solicitudes || []);
      setPropuestasPorSol(data.propuestas_por_solicitud || {});
    } catch (e) {
      // Si la sesión expiró, fetchAuth ya hizo logout — no mostramos error
      if (e.message !== 'Sesión expirada') setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [fetchAuth]);

  useEffect(() => { cargar(); }, [cargar]);

  if (loading && solicitudes.length === 0) return null;
  if (solicitudes.length === 0) return null;

  return (
    <section className="mc-section">
      <div className="mc-section-header">
        <h2 className="mc-section-titulo">💰 Tus solicitudes de cotización</h2>
        <button type="button" className="mc-btn-refresh" onClick={cargar} disabled={loading}>
          {loading ? '⟳' : '🔄'}
        </button>
      </div>
      {error && <div className="mc-error">⚠ {error}</div>}

      <div className="mc-list">
        {solicitudes.map(s => {
          const props = propuestasPorSol[s.id] || [];
          const propsEnviadas = props.filter(p => p.estado === 'enviada');
          const propAdjudicada = props.find(p => p.estado === 'adjudicada');

          return (
            <article key={s.id} className="mc-card">
              <div className="mc-card-top">
                <span className="mc-card-cat">{s.mantencion_tipo?.categoria || '—'}</span>
                <span className="mc-card-fecha">Pedida {fechaCorta(s.created_at)}</span>
              </div>
              <h3 className="mc-card-titulo">{s.mantencion_tipo?.nombre || 'Mantención'}</h3>

              {s.estado === 'abierta' && (
                <div className="mc-card-estado">
                  <span className="mc-status-icon mc-status-icon--esperando">⏳</span>
                  <div>
                    <strong>Esperando propuestas</strong>
                    <div className="mc-card-sub">
                      Los proveedores tienen 72h para responder. Te avisamos cuando llegue alguna.
                    </div>
                  </div>
                </div>
              )}

              {s.estado === 'con_propuestas' && (
                <>
                  <div className="mc-card-estado">
                    <span className="mc-status-icon mc-status-icon--listo">✓</span>
                    <div>
                      <strong>{propsEnviadas.length} propuesta{propsEnviadas.length === 1 ? '' : 's'} recibida{propsEnviadas.length === 1 ? '' : 's'}</strong>
                      <div className="mc-card-sub">
                        Compará monto, plazo, garantía y rating del proveedor antes de adjudicar.
                      </div>
                    </div>
                  </div>
                  <div className="mc-card-actions">
                    <button
                      type="button"
                      className="mc-btn-primary"
                      onClick={() => setComparandoSolId(s.id)}
                    >
                      Comparar y adjudicar →
                    </button>
                  </div>
                </>
              )}

              {s.estado === 'adjudicada' && propAdjudicada && (
                <>
                  <div className="mc-card-estado">
                    <span className="mc-status-icon mc-status-icon--ok">🏆</span>
                    <div>
                      <strong>Adjudicada a {propAdjudicada.proveedor?.nombre || 'proveedor'}</strong>
                      <div className="mc-card-sub">
                        ${Number(propAdjudicada.monto_clp).toLocaleString('es-CL')} CLP · {propAdjudicada.plazo_dias} días · garantía {propAdjudicada.garantia_meses}m
                      </div>
                    </div>
                  </div>
                  <div className="mc-card-actions">
                    <button
                      type="button"
                      className="mc-btn-primary"
                      onClick={() => setCalificandoSolId(s.id)}
                      title="Cierra la solicitud y deja una calificación al proveedor"
                    >
                      ⭐ Calificar trabajo y cerrar
                    </button>
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>

      {comparandoSolId && (
        <ComparadorPropuestasModal
          solicitudId={comparandoSolId}
          propuestas={propuestasPorSol[comparandoSolId] || []}
          solicitud={solicitudes.find(s => s.id === comparandoSolId)}
          onClose={() => setComparandoSolId(null)}
          onAdjudicado={() => { setComparandoSolId(null); cargar(); }}
        />
      )}

      {calificandoSolId && (() => {
        const sol = solicitudes.find(s => s.id === calificandoSolId);
        const props = propuestasPorSol[calificandoSolId] || [];
        const propAdjudicada = props.find(p => p.estado === 'adjudicada');
        if (!sol || !propAdjudicada) return null;
        return (
          <CalificarCotizacionModal
            solicitud={sol}
            propuesta={propAdjudicada}
            onClose={() => setCalificandoSolId(null)}
            onCerrado={() => { setCalificandoSolId(null); cargar(); }}
          />
        );
      })()}
    </section>
  );
}
