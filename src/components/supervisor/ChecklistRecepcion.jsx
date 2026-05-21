import React, { useState, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { partidaAEspecialidad } from '../../lib/partidas';
import './ChecklistRecepcion.css';

/* ── Items generales de recepción ──────────────────────────────────────────── */
const ITEMS_GENERALES = [
  { id: 'r1', label: 'La reparación fue realizada según lo acordado en la OT' },
  { id: 'r2', label: 'El área de trabajo está limpia y sin residuos' },
  { id: 'r3', label: 'No se observan daños adicionales en la vivienda' },
  { id: 'r4', label: 'El propietario revisó el trabajo y está conforme con el resultado' },
];

/* ── Items específicos por partida (desde perspectiva del propietario) ─────── */
const ITEMS_PARTIDA = {
  'Terminaciones': [
    { id: 'rt1', label: 'Las terminaciones se ven parejas, sin fisuras ni manchas visibles' },
    { id: 'rt2', label: 'El color y textura coinciden con el resto del recinto' },
  ],
  'Instalaciones': [
    { id: 'ri1', label: 'No hay goteras, fugas ni manchas de humedad nueva' },
    { id: 'ri2', label: 'El agua caliente, fría y desagüe funcionan correctamente' },
  ],
  'Estructural': [
    { id: 're1', label: 'La fisura o grieta está completamente sellada y sin movimiento' },
    { id: 're2', label: 'El acabado superficial se ve continuo y sin irregularidades' },
  ],
  'Impermeabilización': [
    { id: 'rim1', label: 'La zona reparada está seca y sin humedad visible' },
    { id: 'rim2', label: 'La membrana o sello está bien aplicado, sin bordes levantados' },
  ],
  'Carpintería': [
    { id: 'rc1', label: 'La puerta o ventana abre y cierra sin esfuerzo' },
    { id: 'rc2', label: 'Los herrajes y cerraduras funcionan correctamente' },
  ],
  'Climatización': [
    { id: 'rcl1', label: 'El sistema ventila correctamente sin ruidos extraños' },
    { id: 'rcl2', label: 'No se perciben filtraciones de aire desde el exterior' },
  ],
};

function CheckItem({ item, checked, onChange, disabled }) {
  return (
    <label
      className={`cr-item${checked ? ' cr-item--ok' : ''}`}
      onClick={() => !disabled && onChange(!checked)}
    >
      <div className={`cr-checkbox${checked ? ' checked' : ''}`} role="checkbox" aria-checked={checked}>
        {checked && <span className="cr-check-mark">✓</span>}
      </div>
      <span className="cr-item-label">{item.label}</span>
    </label>
  );
}

/**
 * Props:
 * - caso: el caso a procesar
 * - onResultado(payload): callback que recibe el payload guardado
 * - onSubmit(payload): si se pasa, se usa en lugar del UPDATE directo a Supabase.
 *   El cliente lo usa para enviar el payload a /api/cliente/recepcion (que
 *   valida JWT y permisos antes de tocar la DB). Sin este prop, el componente
 *   usa supabase directo (modo supervisor, retrocompat).
 */
export default function ChecklistRecepcion({ caso, onResultado, onSubmit }) {
  // Mapeamos la partida granular del caso (Estructura, Sanitario, Pinturas...)
  // a la especialidad agrupadora (Estructural, Instalaciones, Terminaciones...)
  // que es la clave de ITEMS_PARTIDA. Sin esto, el checklist mostraba solo
  // los 4 ítems generales para casos con partida='Estructura'.
  const items = useMemo(() => {
    const especialidad = partidaAEspecialidad(caso.partida);
    return [
      ...ITEMS_GENERALES,
      ...(especialidad && ITEMS_PARTIDA[especialidad] ? ITEMS_PARTIDA[especialidad] : []),
    ];
  }, [caso.partida]);

  const [checks,    setChecks]    = useState(() =>
    Object.fromEntries(items.map(i => [i.id, false]))
  );
  const [modo,      setModo]      = useState(null); // null | 'aprobar' | 'obs'
  const [obs,       setObs]       = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error,     setError]     = useState(null);

  const yaResuelto = caso.recepcion_aprobada === true;
  const conObs     = caso.recepcion_aprobada === false && caso.recepcion_obs;

  const total       = items.length;
  const marcados    = Object.values(checks).filter(Boolean).length;
  const todoOk      = marcados === total;

  async function guardar(aprobado) {
    setGuardando(true);
    setError(null);
    const payload = {
      recepcion_aprobada: aprobado,
      recepcion_fecha:    new Date().toISOString(),
      recepcion_obs:      aprobado ? null : (obs.trim() || null),
      ...(aprobado ? { estado: 'Resuelta', fecha_cierre: new Date().toISOString() } : {}),
    };
    try {
      if (onSubmit) {
        // Modo cliente: el wrapper externo guarda vía endpoint backend
        await onSubmit({ aprobada: aprobado, obs: aprobado ? '' : obs.trim() });
      } else {
        // Modo supervisor: UPDATE directo (RLS permite al supervisor)
        const { error: err } = await supabase
          .from('casos_postventa')
          .update(payload)
          .eq('id', caso.id);
        if (err) throw err;
      }
      onResultado?.(payload);
    } catch (e) {
      setError(e.message ?? 'Error al guardar');
    } finally {
      setGuardando(false);
    }
  }

  /* ── Ya resuelto ── */
  if (yaResuelto) {
    return (
      <div className="cr-wrap">
        <div className="cr-label">✅ Recepción del propietario</div>
        <div className="cr-resultado cr-resultado--ok">
          <span className="cr-resultado-icon">✅</span>
          <div>
            <div className="cr-resultado-titulo">Recepción aprobada — caso cerrado</div>
            <div className="cr-resultado-sub">
              {caso.recepcion_fecha
                ? new Date(caso.recepcion_fecha).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })
                : ''}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ── Con observaciones pendientes ── */
  if (conObs) {
    return (
      <div className="cr-wrap">
        <div className="cr-label">📋 Recepción del propietario</div>
        <div className="cr-resultado cr-resultado--obs">
          <span className="cr-resultado-icon">📝</span>
          <div>
            <div className="cr-resultado-titulo">Recepción con observaciones</div>
            <div className="cr-resultado-sub">{caso.recepcion_obs}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="cr-wrap">
      <div className="cr-label">📋 Recepción del propietario</div>

      {/* Progreso */}
      <div className="cr-progress-row">
        <div className="cr-progress-track">
          <div
            className="cr-progress-fill"
            style={{ width: `${total > 0 ? (marcados / total) * 100 : 0}%` }}
          />
        </div>
        <span className="cr-progress-label">{marcados}/{total}</span>
      </div>

      {/* Items */}
      <div className="cr-items">
        {items.map(item => (
          <CheckItem
            key={item.id}
            item={item}
            checked={checks[item.id]}
            onChange={val => setChecks(prev => ({ ...prev, [item.id]: val }))}
            disabled={modo !== null || guardando}
          />
        ))}
      </div>

      {/* Botones principales */}
      {modo === null && (
        <div className="cr-decisiones">
          <button
            className="cr-btn cr-btn--rechazar"
            onClick={() => setModo('obs')}
            disabled={guardando}
          >
            📝 Registrar observaciones
          </button>
          <button
            className="cr-btn cr-btn--aprobar"
            onClick={() => setModo('aprobar')}
            disabled={!todoOk || guardando}
            title={!todoOk ? 'Completa todos los puntos primero' : ''}
          >
            ✅ Aprobar recepción
          </button>
        </div>
      )}

      {/* Confirmar aprobación */}
      {modo === 'aprobar' && (
        <div className="cr-confirm cr-confirm--aprobar">
          <p className="cr-confirm-texto">
            ¿El propietario confirma que está conforme con la reparación? El caso quedará <strong>Resuelto</strong> y se registrará la fecha de cierre.
          </p>
          <div className="cr-confirm-btns">
            <button type="button" className="cr-btn cr-btn--cancel" onClick={() => setModo(null)} disabled={guardando}>Volver</button>
            <button type="button" className="cr-btn cr-btn--confirmar-ok" onClick={() => guardar(true)} disabled={guardando}>
              {guardando ? 'Guardando…' : '✅ Confirmar cierre'}
            </button>
          </div>
        </div>
      )}

      {/* Registrar observaciones */}
      {modo === 'obs' && (
        <div className="cr-confirm cr-confirm--obs">
          <label className="cr-obs-label">Observaciones del propietario</label>
          <textarea
            className="cr-obs-textarea"
            rows={3}
            placeholder="¿Qué puntos quedan pendientes o no conformes?"
            value={obs}
            onChange={e => setObs(e.target.value)}
            autoFocus
          />
          <div className="cr-confirm-btns">
            <button type="button" className="cr-btn cr-btn--cancel" onClick={() => setModo(null)} disabled={guardando}>Volver</button>
            <button
              className="cr-btn cr-btn--confirmar-obs"
              onClick={() => guardar(false)}
              disabled={!obs.trim() || guardando}
            >
              {guardando ? 'Guardando…' : '📝 Guardar observaciones'}
            </button>
          </div>
        </div>
      )}

      {error && <p className="cr-error">⚠ {error}</p>}
    </div>
  );
}
