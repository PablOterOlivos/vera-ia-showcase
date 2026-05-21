import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import './EntregaCoordinacion.css';

function formatFechaLarga(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('es-CL', {
    weekday: 'long', day: 'numeric', month: 'long',
    hour: '2-digit', minute: '2-digit',
  });
}

// Datetime-local mínimo = ahora
function ahoraLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export default function EntregaCoordinacion({ caso, supervisorNombre, onActualizado }) {
  const yaProgamada   = !!caso.fecha_entrega;
  const [editando,    setEditando]    = useState(!yaProgamada);
  const [fecha,       setFecha]       = useState(caso.fecha_entrega ? caso.fecha_entrega.slice(0, 16) : '');
  const [notificar,   setNotificar]   = useState(true);
  const [guardando,   setGuardando]   = useState(false);
  const [error,       setError]       = useState(null);
  const [notifEnv,    setNotifEnv]    = useState(false);

  const emailProp = caso.propietario?.email ?? null;

  async function guardar() {
    if (!fecha) return;
    setGuardando(true);
    setError(null);

    try {
      const fechaISO = new Date(fecha).toISOString();

      const { error: err } = await supabase
        .from('casos_postventa')
        .update({ fecha_entrega: fechaISO })
        .eq('id', caso.id);
      if (err) throw err;

      // Notificar al cliente por email si tiene correo y checkbox marcado
      if (notificar && emailProp) {
        await fetch('/api/send-reminder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tipo:         'notificacion_entrega',
            email:        emailProp,
            nombre:       caso.propietario?.nombre_completo ?? 'Propietario',
            folio:        caso.folio,
            supervisor:   supervisorNombre,
            direccion:    caso.vivienda?.direccion ?? '',
            fechaEntrega: fechaISO,
          }),
        });
        setNotifEnv(true);
      }

      onActualizado?.({ fecha_entrega: fechaISO });
      setEditando(false);
    } catch (e) {
      setError(e.message ?? 'Error al guardar');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="ec-wrap">
      <div className="ec-label">🤝 Entrega al propietario</div>

      {/* Fecha ya programada */}
      {!editando && caso.fecha_entrega && (
        <div>
          <div className="ec-programada">
            <span className="ec-programada-icon">📅</span>
            <div>
              <div className="ec-programada-fecha">{formatFechaLarga(caso.fecha_entrega)}</div>
              <div className="ec-programada-sub">Fecha de entrega programada</div>
              {notifEnv && (
                <div className="ec-notificado">✓ Notificación enviada al propietario</div>
              )}
            </div>
          </div>
          <button type="button" className="ec-btn-reprogramar" onClick={() => setEditando(true)}>
            Reprogramar
          </button>
        </div>
      )}

      {/* Formulario */}
      {editando && (
        <div className="ec-form">
          <div className="ec-field">
            <label className="ec-field-label">Fecha y hora de entrega</label>
            <input
              type="datetime-local"
              className="ec-input"
              min={ahoraLocal()}
              value={fecha}
              onChange={e => setFecha(e.target.value)}
            />
          </div>

          {emailProp ? (
            <label className="ec-checkbox-row">
              <input
                type="checkbox"
                checked={notificar}
                onChange={e => setNotificar(e.target.checked)}
              />
              <span className="ec-checkbox-label">
                Notificar al propietario por email ({emailProp})
              </span>
            </label>
          ) : (
            <p className="ec-no-email">El propietario no tiene email registrado — no se enviará notificación.</p>
          )}

          {error && <p className="ec-error">⚠ {error}</p>}

          <div className="ec-btns">
            {yaProgamada && (
              <button type="button" className="ec-btn-cancel" onClick={() => setEditando(false)} disabled={guardando}>
                Cancelar
              </button>
            )}
            <button
              className="ec-btn-guardar"
              onClick={guardar}
              disabled={!fecha || guardando}
            >
              {guardando ? 'Guardando…' : notificar && emailProp ? '📅 Programar y notificar' : '📅 Programar entrega'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
