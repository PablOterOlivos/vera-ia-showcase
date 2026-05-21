import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import './EvaluacionCierre.css';

function Estrellas({ valor, onChange, disabled }) {
  const [hover, setHover] = useState(0);
  return (
    <div className="ec-estrellas">
      {[1, 2, 3, 4, 5].map(n => (
        <button
          key={n}
          type="button"
          className={`ec-estrella${n <= (hover || valor) ? ' activa' : ''}`}
          onClick={() => !disabled && onChange(n)}
          onMouseEnter={() => !disabled && setHover(n)}
          onMouseLeave={() => !disabled && setHover(0)}
          disabled={disabled}
          aria-label={`${n} estrella${n > 1 ? 's' : ''}`}
        >
          ★
        </button>
      ))}
      {valor > 0 && (
        <span className="ec-nota-txt">{valor}/5</span>
      )}
    </div>
  );
}

const LABELS = ['', 'Muy deficiente', 'Deficiente', 'Aceptable', 'Bueno', 'Excelente'];

/**
 * Props:
 * - caso: caso ya cerrado a evaluar
 * - onGuardado(payload): callback con payload guardado
 * - onSubmit(payload): si se pasa, delega el guardado a un wrapper externo
 *   (cliente lo usa para llamar /api/cliente/evaluacion). Sin esto, hace
 *   UPDATE directo (modo supervisor).
 */
export default function EvaluacionCierre({ caso, onGuardado, onSubmit }) {
  const yaEvaluado = caso.eval_maestro_nota != null || caso.eval_supervisor_nota != null;

  const [notaMaestro,    setNotaMaestro]    = useState(caso.eval_maestro_nota    ?? 0);
  const [obsMaestro,     setObsMaestro]     = useState(caso.eval_maestro_obs     ?? '');
  const [notaSupervisor, setNotaSupervisor] = useState(caso.eval_supervisor_nota ?? 0);
  const [obsSupervisor,  setObsSupervisor]  = useState(caso.eval_supervisor_obs  ?? '');
  const [guardando,      setGuardando]      = useState(false);
  const [error,          setError]          = useState(null);

  const puedeGuardar = notaMaestro > 0 && notaSupervisor > 0;

  /* ── Vista estática cuando ya evaluado ── */
  if (yaEvaluado) {
    return (
      <div className="ec-wrap">
        <div className="ec-label">⭐ Evaluación del equipo</div>
        <div className="ec-resultado">
          <div className="ec-res-bloque">
            <div className="ec-res-rol">Maestro / Trabajador</div>
            <div className="ec-res-estrellas">
              {[1,2,3,4,5].map(n => (
                <span key={n} className={`ec-estrella-static${n <= caso.eval_maestro_nota ? ' activa' : ''}`}>★</span>
              ))}
              <span className="ec-res-nota">{caso.eval_maestro_nota}/5 · {LABELS[caso.eval_maestro_nota]}</span>
            </div>
            {caso.eval_maestro_obs && (
              <p className="ec-res-obs">"{caso.eval_maestro_obs}"</p>
            )}
          </div>
          <div className="ec-res-divider" />
          <div className="ec-res-bloque">
            <div className="ec-res-rol">Supervisor</div>
            <div className="ec-res-estrellas">
              {[1,2,3,4,5].map(n => (
                <span key={n} className={`ec-estrella-static${n <= caso.eval_supervisor_nota ? ' activa' : ''}`}>★</span>
              ))}
              <span className="ec-res-nota">{caso.eval_supervisor_nota}/5 · {LABELS[caso.eval_supervisor_nota]}</span>
            </div>
            {caso.eval_supervisor_obs && (
              <p className="ec-res-obs">"{caso.eval_supervisor_obs}"</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  async function guardar() {
    if (!puedeGuardar) return;
    setGuardando(true);
    setError(null);
    try {
      const payload = {
        eval_maestro_nota:    notaMaestro,
        eval_maestro_obs:     obsMaestro.trim() || null,
        eval_supervisor_nota: notaSupervisor,
        eval_supervisor_obs:  obsSupervisor.trim() || null,
        eval_fecha:           new Date().toISOString(),
      };
      if (onSubmit) {
        await onSubmit(payload);
      } else {
        const { error: err } = await supabase
          .from('casos_postventa')
          .update(payload)
          .eq('id', caso.id);
        if (err) throw err;
      }
      onGuardado?.(payload);
    } catch (e) {
      setError(e.message ?? 'Error al guardar evaluación');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="ec-wrap">
      <div className="ec-label">⭐ Evaluación del equipo</div>
      <p className="ec-intro">
        Registra la satisfacción del propietario con el trabajo realizado.
      </p>

      {/* ── Maestro ── */}
      <div className="ec-bloque">
        <div className="ec-bloque-titulo">
          👷 Maestro / Trabajador
          {caso.trabajador?.nombre && (
            <span className="ec-bloque-nombre">{caso.trabajador.nombre}</span>
          )}
        </div>
        <Estrellas valor={notaMaestro} onChange={setNotaMaestro} />
        {notaMaestro > 0 && (
          <div className="ec-label-nota">{LABELS[notaMaestro]}</div>
        )}
        <textarea
          className="ec-textarea"
          placeholder="Comentario opcional del propietario…"
          value={obsMaestro}
          onChange={e => setObsMaestro(e.target.value)}
          rows={2}
        />
      </div>

      {/* ── Supervisor ── */}
      <div className="ec-bloque">
        <div className="ec-bloque-titulo">
          👤 Supervisor
          {caso.especialista_asignado && (
            <span className="ec-bloque-nombre">{caso.especialista_asignado}</span>
          )}
        </div>
        <Estrellas valor={notaSupervisor} onChange={setNotaSupervisor} />
        {notaSupervisor > 0 && (
          <div className="ec-label-nota">{LABELS[notaSupervisor]}</div>
        )}
        <textarea
          className="ec-textarea"
          placeholder="Comentario opcional del propietario…"
          value={obsSupervisor}
          onChange={e => setObsSupervisor(e.target.value)}
          rows={2}
        />
      </div>

      {error && <p className="ec-error">⚠ {error}</p>}

      <button
        className="ec-btn-guardar"
        onClick={guardar}
        disabled={!puedeGuardar || guardando}
      >
        {guardando ? 'Guardando…' : '⭐ Guardar evaluación'}
      </button>
    </div>
  );
}
