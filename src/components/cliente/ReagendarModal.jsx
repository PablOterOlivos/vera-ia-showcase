// ReagendarModal — Sprint 13.1.
//
// Permite al propietario reagendar la visita técnica programada del supervisor.
// Reusa la lógica de 3 alternativas de horario del Sprint 11.1
// (`generarAlternativasHorario`). El backend valida estado del caso, mínimo
// 2 días de anticipación y notifica al supervisor.

import React, { useMemo, useState } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import { generarAlternativasHorario } from '../../lib/veraFlow';
import './ReagendarModal.css';

function formatFechaActual(iso) {
  if (!iso) return '—';
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('es-CL', {
    weekday: 'long', day: 'numeric', month: 'long',
  });
}

export default function ReagendarModal({ caso, onClose, onSuccess }) {
  const { fetchAuth } = useClienteAuth();
  const alternativas = useMemo(() => generarAlternativasHorario(new Date()), []);
  const [seleccionada, setSeleccionada] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);

  const handleConfirmar = async () => {
    if (seleccionada == null) return;
    const alt = alternativas[seleccionada];
    if (!alt) return;
    setError(null);
    setEnviando(true);
    try {
      const res = await fetchAuth('/api/cliente/accion', {
        method: 'POST',
        body: JSON.stringify({
          tipo: 'reagendar',
          caso_id: caso.id,
          fecha_iso: alt.iso,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'No se pudo reagendar. Prueba de nuevo.');
        return;
      }
      onSuccess?.(data.payload);
      onClose?.();
    } catch (err) {
      if (err.message !== 'Sesión expirada') {
        setError('Error de conexión. Prueba de nuevo.');
      }
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="rm-overlay" role="dialog" aria-modal="true" aria-labelledby="rm-titulo">
      <div className="rm-card">
        <div className="rm-emoji">📅</div>
        <h2 id="rm-titulo" className="rm-titulo">Reagendar visita</h2>
        <p className="rm-sub">
          {caso.fecha_visita_tecnica
            ? <>Tu visita actual es el <b>{formatFechaActual(caso.fecha_visita_tecnica)}</b>. Elige un nuevo horario:</>
            : 'Elige un nuevo horario para tu visita técnica:'}
        </p>

        <ul className="rm-list">
          {alternativas.map((a, i) => {
            const isActive = seleccionada === i;
            return (
              <li key={a.iso}>
                <button
                  type="button"
                  className={`rm-opt${isActive ? ' rm-opt--active' : ''}`}
                  onClick={() => setSeleccionada(i)}
                  aria-pressed={isActive}
                >
                  <span className="rm-opt-radio" aria-hidden="true">
                    {isActive ? '●' : '○'}
                  </span>
                  <span className="rm-opt-label">{a.label}</span>
                </button>
              </li>
            );
          })}
        </ul>

        {error && <div className="rm-error">⚠ {error}</div>}

        <div className="rm-actions">
          <button
            type="button"
            className="rm-btn rm-btn--secondary"
            onClick={onClose}
            disabled={enviando}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="rm-btn rm-btn--primary"
            onClick={handleConfirmar}
            disabled={enviando || seleccionada == null}
          >
            {enviando ? 'Reagendando…' : 'Confirmar reagendamiento'}
          </button>
        </div>

        <p className="rm-hint">
          El supervisor recibirá la nueva fecha automáticamente.
        </p>
      </div>
    </div>
  );
}
