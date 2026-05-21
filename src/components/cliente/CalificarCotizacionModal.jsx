// CalificarCotizacionModal — modal donde el cliente cierra una solicitud
// adjudicada con nota 1-5 + comentario al proveedor (Sprint 14 Bloque F).
//
// El trigger BD on_solicitud_cerrada se encarga de recalcular el rating
// y trabajos_count del proveedor automáticamente. Al cliente solo le
// pedimos la nota; el cálculo es transparente.

import React, { useState, useEffect } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import './CalificarCotizacionModal.css';

const ETIQUETAS_NOTA = {
  1: 'Muy malo',
  2: 'Malo',
  3: 'Aceptable',
  4: 'Bueno',
  5: 'Excelente',
};

export default function CalificarCotizacionModal({ solicitud, propuesta, onClose, onCerrado }) {
  const { fetchAuth } = useClienteAuth();
  const [rating, setRating]     = useState(0);
  const [hover, setHover]       = useState(0);
  const [comentario, setComent] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError]       = useState(null);

  // Cerrar con ESC
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !enviando) onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enviando, onClose]);

  async function enviar() {
    if (rating < 1 || rating > 5) {
      setError('Selecciona una nota de 1 a 5 estrellas');
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const res = await fetchAuth('/api/cliente/accion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipo:         'cerrar_cotizacion',
          solicitud_id: solicitud.id,
          rating,
          comentario:   comentario.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar');
      onCerrado?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  }

  const notaActiva = hover || rating;
  const etiqueta = notaActiva ? ETIQUETAS_NOTA[notaActiva] : 'Toca una estrella para calificar';

  return (
    <div className="ccm-overlay" role="dialog" aria-modal="true">
      <div className="ccm-card">
        <div className="ccm-header">
          <h2>⭐ Calificar trabajo</h2>
          <button type="button" className="ccm-close"
            onClick={() => !enviando && onClose?.()}
            disabled={enviando}
            aria-label="Cerrar"
          >✕</button>
        </div>

        <div className="ccm-prov">
          <strong>{propuesta?.proveedor?.nombre || 'Proveedor'}</strong>
          <p>
            {solicitud?.mantencion_tipo?.nombre || 'Mantención'}{' '}
            · {fmtCLP(propuesta?.monto_clp)} · garantía {propuesta?.garantia_meses || 6} meses
          </p>
        </div>

        <div className="ccm-stars-wrap">
          <div className="ccm-stars" role="radiogroup" aria-label="Nota">
            {[1, 2, 3, 4, 5].map(n => {
              const activo = n <= notaActiva;
              return (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  className={`ccm-star${activo ? ' ccm-star--on' : ''}`}
                  onClick={() => setRating(n)}
                  onMouseEnter={() => setHover(n)}
                  onMouseLeave={() => setHover(0)}
                  disabled={enviando}
                >
                  ★
                </button>
              );
            })}
          </div>
          <div className="ccm-stars-label">{etiqueta}</div>
        </div>

        <div className="ccm-field">
          <label htmlFor="ccm-coment">Comentario (opcional)</label>
          <textarea
            id="ccm-coment"
            rows={4}
            value={comentario}
            maxLength={1000}
            onChange={e => setComent(e.target.value)}
            placeholder="¿Cómo fue la experiencia? Puntualidad, calidad, prolijidad, comunicación…"
            disabled={enviando}
          />
          <div className="ccm-field-hint">{comentario.length}/1000 caracteres</div>
        </div>

        {error && <div className="ccm-error">⚠ {error}</div>}

        <div className="ccm-info">
          Tu calificación se suma al rating público del proveedor para que
          otros propietarios puedan tomar decisiones informadas. Una vez
          enviada, la solicitud queda cerrada y no se puede modificar.
        </div>

        <div className="ccm-actions">
          <button type="button" className="ccm-btn-secondary"
            onClick={() => !enviando && onClose?.()}
            disabled={enviando}
          >
            Cerrar sin calificar
          </button>
          <button
            type="button"
            className="ccm-btn-primary"
            onClick={enviar}
            disabled={rating === 0 || enviando}
          >
            {enviando ? 'Enviando…' : `Calificar y cerrar${rating > 0 ? ` (${rating}★)` : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function fmtCLP(n) {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency', currency: 'CLP', maximumFractionDigits: 0,
  }).format(n || 0);
}
