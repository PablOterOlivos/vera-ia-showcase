import React, { useState, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { partidaAEspecialidad } from '../../lib/partidas';
import './ChecklistQC.css';

/* ── Items de QC por partida ─────────────────────────────────────────────── */
const ITEMS_GENERALES = [
  { id: 'g1', label: 'El trabajo fue ejecutado según el procedimiento indicado en la OT' },
  { id: 'g2', label: 'Los materiales utilizados corresponden a los especificados' },
  { id: 'g3', label: 'El área de trabajo quedó limpia y sin residuos' },
  { id: 'g4', label: 'No hay daños colaterales visibles en zonas adyacentes' },
];

const ITEMS_PARTIDA = {
  'Terminaciones': [
    { id: 'te1', label: 'Las terminaciones son parejas, sin fisuras ni defectos visibles' },
    { id: 'te2', label: 'El color y textura coinciden con el resto del recinto' },
    { id: 'te3', label: 'Las juntas y encuentros están bien sellados' },
  ],
  'Instalaciones': [
    { id: 'in1', label: 'No hay fugas de agua visibles ni manchas de humedad nueva' },
    { id: 'in2', label: 'La presión y flujo son normales en los artefactos verificados' },
    { id: 'in3', label: 'Los artefactos eléctricos o sanitarios funcionan correctamente' },
  ],
  'Estructural': [
    { id: 'es1', label: 'La fisura o grieta está completamente sellada o inyectada' },
    { id: 'es2', label: 'No hay movimiento activo ni nuevas fisuras adyacentes' },
    { id: 'es3', label: 'El acabado superficial es continuo y sin irregularidades' },
  ],
  'Impermeabilización': [
    { id: 'im1', label: 'La zona reparada está completamente seca al tacto' },
    { id: 'im2', label: 'La membrana o sello está bien adherido, sin burbujas ni bordes levantados' },
    { id: 'im3', label: 'Los traslapes y encuentros con muros están correctamente sellados' },
  ],
  'Carpintería': [
    { id: 'ca1', label: 'La puerta o ventana abre y cierra suavemente sin fuerza' },
    { id: 'ca2', label: 'Los herrajes, cerraduras y bisagras funcionan sin esfuerzo' },
    { id: 'ca3', label: 'El sello perimetral o burletes están correctamente instalados' },
  ],
  'Climatización': [
    { id: 'cl1', label: 'El sistema ventila o extrae correctamente sin ruido anormal' },
    { id: 'cl2', label: 'No hay filtraciones de aire desde el exterior por la zona reparada' },
    { id: 'cl3', label: 'Los ductos o rejillas están correctamente fijados' },
  ],
};

// Disparo de notificación qc_rechazado al maestro (Sprint B3.3.b.ii).
// Best-effort: cualquier fallo se loguea sin bloquear el flujo principal.
// Requiere que el trabajador asignado al caso tenga email cargado.
async function dispararNotifQcRechazado(caso, observaciones) {
  try {
    const trabId = caso.trabajador_id || caso.trabajador?.id;
    if (!trabId) return;

    const { data: trab } = await supabase
      .from('trabajadores')
      .select('id, nombre, email, supervisor_id, supervisor:ejecutivos!supervisor_id(inmobiliaria_id)')
      .eq('id', trabId)
      .single();
    if (!trab?.email)                       return; // bloquea silenciosamente
    const inmId = trab.supervisor?.inmobiliaria_id;
    if (!inmId)                             return;

    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) return;

    await fetch('/api/cotizacion-notify', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tipo_key:           'qc_rechazado',
        inmobiliaria_id:    inmId,
        destinatario_email: trab.email,
        destinatario_id:    trab.id,
        caso_id:            caso.id,
        vars: {
          nombre_maestro: trab.nombre || 'maestro',
          folio:          caso.folio || `caso-${caso.id?.slice(0,8)}`,
          observaciones,
        },
      }),
    });
  } catch (e) {
    console.warn('[notif qc_rechazado]', e?.message || e);
  }
}

function CheckItem({ item, checked, onChange }) {
  return (
    <label className={`qc-item${checked ? ' qc-item--ok' : ''}`}>
      <div
        className={`qc-checkbox${checked ? ' checked' : ''}`}
        role="checkbox"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
      >
        {checked && <span className="qc-check-mark">✓</span>}
      </div>
      <span className="qc-item-label">{item.label}</span>
    </label>
  );
}

export default function ChecklistQC({ caso, onResultado }) {
  const items = useMemo(() => [
    ...ITEMS_GENERALES,
    ...((caso.partida && ITEMS_PARTIDA[partidaAEspecialidad(caso.partida)]) ?? []),
  ], [caso.partida]);

  const [checks,      setChecks]      = useState(() =>
    Object.fromEntries(items.map(i => [i.id, false]))
  );
  const [modo,        setModo]        = useState(null);  // null | 'aprobar' | 'rechazar'
  const [observacion, setObservacion] = useState('');
  // G9 — Eval del supervisor al maestro (calidad técnica). Se pide al
  // momento de aprobar QC (cuando ya vio el trabajo terminado).
  const [evalMaestroNota, setEvalMaestroNota] = useState(0);
  const [evalMaestroObs,  setEvalMaestroObs]  = useState('');
  const [guardando,   setGuardando]   = useState(false);
  const [error,       setError]       = useState(null);

  // QC "ya procesado" = aprobado, o rechazado pero el caso NO está de vuelta en QC pendiente
  // Cuando el caso vuelve a QC pendiente tras un rechazo → re-evaluación → mostrar checklist
  const esReEvaluacion = caso.qc_aprobado === false && caso.estado === 'QC pendiente';
  const qcYaProcesado  = caso.qc_aprobado === true ||
    (caso.qc_aprobado === false && caso.estado !== 'QC pendiente');

  const totalItems   = items.length;
  const checkedCount = Object.values(checks).filter(Boolean).length;
  const allChecked   = checkedCount === totalItems;

  function toggleCheck(id, val) {
    setChecks(prev => ({ ...prev, [id]: val }));
  }

  async function procesarQC(aprobado) {
    // Si aprueba, exigimos eval del maestro (1-5).
    if (aprobado && (!evalMaestroNota || evalMaestroNota < 1)) {
      setError('Para aprobar el QC necesitas evaluar al maestro (1 a 5 estrellas).');
      return;
    }
    setGuardando(true);
    setError(null);
    const obsQC = aprobado ? null : observacion.trim() || null;
    const payload = {
      estado:          aprobado ? 'Entrega pendiente' : 'QC rechazado',
      qc_aprobado:     aprobado,
      qc_fecha:        new Date().toISOString(),
      observaciones_qc: obsQC,
    };
    if (aprobado) {
      payload.eval_supervisor_a_maestro_nota  = evalMaestroNota;
      payload.eval_supervisor_a_maestro_obs   = evalMaestroObs.trim() || null;
      payload.eval_supervisor_a_maestro_fecha = new Date().toISOString();
    }
    try {
      const { error: err } = await supabase
        .from('casos_postventa')
        .update(payload)
        .eq('id', caso.id);
      if (err) throw err;
      onResultado?.(payload);
      // Notificar al maestro si rechazamos (best-effort, no bloquea).
      if (!aprobado) {
        dispararNotifQcRechazado(caso, obsQC || 'sin observaciones');
      }
    } catch (e) {
      setError(e.message ?? 'Error al guardar');
    } finally {
      setGuardando(false);
    }
  }

  /* ── QC ya procesado ── */
  // Si fue aprobado, vista informativa.
  // Si fue rechazado y el caso quedó en 'QC rechazado' (esperando que el
  // maestro corrija), el supervisor puede reenviarlo a ejecución para
  // re-evaluar tras la corrección. Antes este estado quedaba colgado sin
  // forma de salir desde el frontend (G7 audit fix B3.4).
  async function reenviarAEjecucion() {
    setGuardando(true);
    setError(null);
    try {
      const { error: err } = await supabase
        .from('casos_postventa')
        .update({
          estado: 'En ejecución',
          // observaciones_qc se mantiene como referencia histórica; no las
          // borramos. La próxima vez que se procese QC, se reescribirán.
        })
        .eq('id', caso.id);
      if (err) throw err;
      onResultado?.({ estado: 'En ejecución' });
    } catch (e) {
      setError(e.message ?? 'Error al reenviar');
    } finally {
      setGuardando(false);
    }
  }

  if (qcYaProcesado) {
    const aprobado = caso.qc_aprobado;
    return (
      <div className="qc-wrap">
        <div className="qc-label">✔️ Control de calidad</div>
        <div className={`qc-resultado${aprobado ? ' qc-resultado--ok' : ' qc-resultado--ko'}`}>
          <span className="qc-resultado-icon">{aprobado ? '✅' : '❌'}</span>
          <div style={{ flex: 1 }}>
            <div className="qc-resultado-titulo">{aprobado ? 'QC aprobado' : 'QC rechazado'}</div>
            {caso.observaciones_qc && (
              <div className="qc-resultado-obs">{caso.observaciones_qc}</div>
            )}
          </div>
        </div>

        {/* Botón "Reenviar a ejecución" cuando el QC fue rechazado y el maestro
            (idealmente) ya corrigió. Vuelve el estado a 'En ejecución' para
            que el maestro reporte término nuevamente. */}
        {!aprobado && caso.estado === 'QC rechazado' && (
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="qc-btn qc-btn--secondary"
              onClick={reenviarAEjecucion}
              disabled={guardando}
              title="Vuelve el caso a 'En ejecución' para que el maestro pueda corregir y reportar término nuevamente"
            >
              {guardando ? 'Reenviando…' : '↻ Reenviar a ejecución'}
            </button>
            {error && <div className="qc-error" style={{ marginTop: 8 }}>{error}</div>}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="qc-wrap">
      <div className="qc-label">✔️ Control de calidad</div>

      {/* Banner de re-evaluación tras rechazo anterior */}
      {esReEvaluacion && caso.observaciones_qc && (
        <div className="qc-reeval-banner">
          <span className="qc-reeval-icon">⚠️</span>
          <div>
            <div className="qc-reeval-titulo">Re-evaluación — QC anterior rechazado</div>
            <div className="qc-reeval-obs">{caso.observaciones_qc}</div>
          </div>
        </div>
      )}
      {esReEvaluacion && !caso.observaciones_qc && (
        <div className="qc-reeval-banner qc-reeval-banner--noobs">
          <span className="qc-reeval-icon">🔄</span>
          <div className="qc-reeval-titulo">Re-evaluación — el maestro corrigió la observación</div>
        </div>
      )}

      {/* Progreso */}
      <div className="qc-progress-row">
        <div className="qc-progress-track">
          <div
            className="qc-progress-fill"
            style={{ width: `${totalItems > 0 ? (checkedCount / totalItems) * 100 : 0}%` }}
          />
        </div>
        <span className="qc-progress-label">{checkedCount}/{totalItems}</span>
      </div>

      {/* Lista de items */}
      <div className="qc-items-list">
        {items.map(item => (
          <CheckItem
            key={item.id}
            item={item}
            checked={checks[item.id]}
            onChange={val => toggleCheck(item.id, val)}
          />
        ))}
      </div>

      {/* Botones de decisión */}
      {modo === null && (
        <div className="qc-decisiones">
          <button
            className="qc-btn qc-btn--rechazar"
            onClick={() => setModo('rechazar')}
            disabled={guardando}
          >
            ❌ Rechazar
          </button>
          <button
            className={`qc-btn qc-btn--aprobar${!allChecked ? ' disabled' : ''}`}
            onClick={() => allChecked && setModo('aprobar')}
            disabled={guardando || !allChecked}
            title={!allChecked ? 'Completa todos los puntos antes de aprobar' : ''}
          >
            ✅ Aprobar QC
          </button>
        </div>
      )}

      {/* Confirmación aprobación + evaluación al maestro (G9) */}
      {modo === 'aprobar' && (
        <div className="qc-confirm qc-confirm--aprobar">
          <p className="qc-confirm-texto">
            ¿Confirmas que la reparación cumple con todos los puntos del checklist? El caso avanzará a <strong>Entrega pendiente</strong>.
          </p>

          {/* Eval del supervisor al maestro — solo aparece si hay un trabajador
              ejecutor identificado y aún no se evaluó. La nota es obligatoria
              para aprobar (forzamos en procesarQC). */}
          {(caso.trabajador_id || caso.especialista_asignado) && (
            <div className="qc-eval-block">
              <div className="qc-eval-titulo">
                Evaluá el trabajo del maestro
                {caso.especialista_asignado ? <> · <strong>{caso.especialista_asignado}</strong></> : null}
              </div>
              <div className="qc-eval-stars" role="radiogroup" aria-label="Calidad técnica del trabajo del maestro">
                {[1,2,3,4,5].map(n => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={evalMaestroNota === n}
                    className={`qc-eval-star${n <= evalMaestroNota ? ' qc-eval-star--on' : ''}`}
                    onClick={() => setEvalMaestroNota(n)}
                    disabled={guardando}
                    title={`${n} estrella${n>1?'s':''}`}
                  >
                    ★
                  </button>
                ))}
                <span className="qc-eval-stars-label">
                  {evalMaestroNota > 0 ? `${evalMaestroNota} / 5` : 'Sin evaluar'}
                </span>
              </div>
              <textarea
                className="qc-obs-textarea"
                rows={2}
                placeholder="Comentario opcional (qué destacar, qué mejorar)…"
                value={evalMaestroObs}
                onChange={e => setEvalMaestroObs(e.target.value)}
                disabled={guardando}
              />
            </div>
          )}

          <div className="qc-confirm-btns">
            <button type="button" className="qc-btn qc-btn--cancel" onClick={() => setModo(null)} disabled={guardando}>Volver</button>
            <button type="button" className="qc-btn qc-btn--confirmar-ok" onClick={() => procesarQC(true)} disabled={guardando}>
              {guardando ? 'Guardando…' : '✅ Confirmar aprobación'}
            </button>
          </div>
          {error && <div className="qc-error" style={{ marginTop: 8 }}>{error}</div>}
        </div>
      )}

      {/* Formulario de rechazo */}
      {modo === 'rechazar' && (
        <div className="qc-confirm qc-confirm--rechazar">
          <label className="qc-obs-label">Observaciones para el trabajador *</label>
          <textarea
            className="qc-obs-textarea"
            rows={4}
            placeholder="Describe qué debe corregirse antes de la próxima revisión…"
            value={observacion}
            onChange={e => setObservacion(e.target.value)}
            autoFocus
          />
          <div className="qc-confirm-btns">
            <button type="button" className="qc-btn qc-btn--cancel" onClick={() => setModo(null)} disabled={guardando}>Volver</button>
            <button
              className="qc-btn qc-btn--confirmar-ko"
              onClick={() => procesarQC(false)}
              disabled={!observacion.trim() || guardando}
            >
              {guardando ? 'Guardando…' : '❌ Confirmar rechazo'}
            </button>
          </div>
        </div>
      )}

      {error && <p className="qc-error">⚠ {error}</p>}
    </div>
  );
}
