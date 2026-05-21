// CasoEstado — timeline + bloque contextual del caso para el cliente.
//
// Renderiza dos cosas en la vista detalle del caso:
//   1. Un strip horizontal con los 8 hitos del flujo, marcando cuál está
//      activo y cuáles ya pasaron.
//   2. Un bloque "Estado actual" que explica qué está pasando ahora y qué
//      sigue, usando los datos disponibles (fecha de visita, supervisor,
//      OT, procedimiento, etc).
//
// Para los estados que requieren acción del cliente (Entrega pendiente,
// Resuelta sin firma, Cerrada para evaluar), no mostramos el bloque
// contextual — esos se manejan con los componentes interactivos
// (ChecklistRecepcion, FirmaDigital, EvaluacionCierre).

import React from 'react';

// ── Configuración de hitos ─────────────────────────────────────────────────

// Cada hito agrupa los estados que pertenecen a esa fase del flujo.
// `keyFor(caso)` devuelve el índice del hito activo según el caso.
const HITOS = [
  { key: 'reportado',  label: 'Reportado'   },
  { key: 'revision',   label: 'En revisión' },
  { key: 'visita',     label: 'Visita'      },
  { key: 'ot',         label: 'OT emitida'  },
  { key: 'reparacion', label: 'Reparación'  },
  { key: 'qc',         label: 'Control QC'  },
  { key: 'entrega',    label: 'Entrega'     },
  { key: 'cerrado',    label: 'Cerrado'     },
];

const ESTADO_TO_HITO = {
  // Fase 1: ingreso/triage
  'Nueva':                   1,
  'Abierta':                 1,
  'En revisión':             1,
  'Evaluación':              1,
  // Fase 2: visita técnica + diagnóstico
  'Visita programada':       2,
  'visita_en_curso':         2,
  'En diagnóstico':          2,
  // Fase 3: OT emitida (espera para iniciar trabajos)
  'OT emitida':              3,
  // Fase 4: ejecución de la reparación
  'En ejecución':            4,
  'Reparación en ejecución': 4,
  // Fase 5: control de calidad
  'QC pendiente':            5,
  'QC rechazado':            5,
  // Fase 6: entrega al propietario
  'Entrega pendiente':       6,
  'Resuelta':                6,
  // Fase 7: cierre formal con firma + evaluación
  'Cerrada':                 7,
};

const ESTADOS_NO_APLICA = new Set(['No aplica', 'No aplica en terreno']);

function hitoIndex(estado) {
  return ESTADO_TO_HITO[estado] ?? 0;
}

// ── Mensaje contextual por estado ──────────────────────────────────────────

function fmt(iso, opts) {
  if (!iso) return null;
  const d = new Date(iso);
  return d.toLocaleDateString('es-CL', opts || { day: 'numeric', month: 'long' });
}

function plazoLabel(plazoDias) {
  if (!plazoDias || plazoDias < 1) return null;
  if (plazoDias === 1) return '1 día';
  return `${plazoDias} días`;
}

// Devuelve { titulo, mensaje, items[] } o null si el estado no requiere
// bloque (porque ya hay un componente interactivo para ese estado).
export function mensajeEstadoCliente(caso) {
  if (!caso) return null;
  const e = caso.estado;
  const sup = caso.supervisor?.nombre;
  const trab = caso.trabajador?.nombre;

  // Estados con componente interactivo → no mostrar bloque genérico
  if (e === 'Entrega pendiente') return null;
  if (e === 'Resuelta' && !caso.firma_propietario) return null;
  if (e === 'Cerrada') return null;

  if (ESTADOS_NO_APLICA.has(e)) {
    return {
      titulo: 'No aplica postventa',
      mensaje: 'Tras revisar tu reporte, este caso no corresponde a una garantía o intervención de postventa. Si tienes dudas, contacta a tu inmobiliaria.',
      icon: 'ℹ️',
    };
  }

  if (e === 'Nueva' || e === 'Abierta' || e === 'En revisión' || e === 'Evaluación') {
    return {
      titulo: 'Tu caso está en revisión',
      mensaje: 'Estamos revisando tu reporte para determinar el plan de trabajo. Te avisamos en cuanto agendemos la visita técnica.',
      icon: '🔍',
    };
  }

  if (e === 'Visita programada') {
    const fecha = fmt(caso.fecha_visita_tecnica, { weekday: 'long', day: 'numeric', month: 'long' });
    return {
      titulo: 'Visita técnica agendada',
      mensaje: fecha
        ? `Vamos a ir a tu vivienda el ${fecha} para revisar y proponer el procedimiento.`
        : 'Vamos a ir a tu vivienda a revisar y proponer el procedimiento.',
      icon: '📅',
      items: [
        sup && { label: 'Te visita', valor: sup },
      ].filter(Boolean),
    };
  }

  if (e === 'visita_en_curso') {
    return {
      titulo: 'Tu supervisor está en terreno',
      mensaje: sup
        ? `${sup} está revisando tu vivienda en este momento.`
        : 'El supervisor está revisando tu vivienda en este momento.',
      icon: '🏠',
    };
  }

  if (e === 'En diagnóstico') {
    return {
      titulo: 'En diagnóstico',
      mensaje: sup
        ? `${sup} está armando el procedimiento. Te avisamos cuando emitamos la OT.`
        : 'Estamos armando el procedimiento. Te avisamos cuando emitamos la OT.',
      icon: '🧐',
    };
  }

  if (e === 'OT emitida') {
    return {
      titulo: 'Orden de trabajo emitida',
      mensaje: 'La OT está lista. Asignaremos al trabajador y te avisamos cuando empiecen.',
      icon: '📋',
      items: [
        caso.ot_numero       && { label: 'OT número',     valor: `#${caso.ot_numero}` },
        caso.procedimiento_nombre && { label: 'Procedimiento', valor: caso.procedimiento_nombre },
        plazoLabel(caso.procedimiento_plazo_dias) && { label: 'Plazo estimado', valor: plazoLabel(caso.procedimiento_plazo_dias) },
        sup && { label: 'Supervisor', valor: sup },
      ].filter(Boolean),
    };
  }

  if (e === 'En ejecución' || e === 'Reparación en ejecución') {
    return {
      titulo: 'Reparación en curso',
      mensaje: trab
        ? `${trab} está ejecutando los trabajos.`
        : 'El maestro está ejecutando los trabajos.',
      icon: '🛠️',
      items: [
        caso.procedimiento_nombre && { label: 'Procedimiento', valor: caso.procedimiento_nombre },
        plazoLabel(caso.procedimiento_plazo_dias) && { label: 'Plazo estimado', valor: plazoLabel(caso.procedimiento_plazo_dias) },
      ].filter(Boolean),
    };
  }

  if (e === 'QC pendiente') {
    return {
      titulo: 'Control de calidad final',
      mensaje: sup
        ? `${sup} está revisando que todo haya quedado bien antes de entregártelo.`
        : 'Estamos revisando que todo haya quedado bien antes de entregártelo.',
      icon: '✅',
    };
  }

  if (e === 'QC rechazado') {
    return {
      titulo: 'Re-trabajo en curso',
      mensaje: 'Detectamos que algo no quedó como debía. Estamos volviendo a ejecutar para entregártelo bien.',
      icon: '🔁',
    };
  }

  // Resuelta CON firma_propietario (excepción rara) — caso firmado pero
  // todavía sin estado Cerrada. Mostramos algo neutro.
  if (e === 'Resuelta' && caso.firma_propietario) {
    return {
      titulo: 'Esperando cierre formal',
      mensaje: 'Ya firmaste el acta. En breve marcamos el caso como cerrado.',
      icon: '✍️',
    };
  }

  return null;
}

// ── Componentes ─────────────────────────────────────────────────────────────

function Timeline({ caso }) {
  const noAplica = ESTADOS_NO_APLICA.has(caso?.estado);
  const cerrado  = caso?.estado === 'Cerrada';
  const idx = noAplica ? -1 : (cerrado ? 7 : hitoIndex(caso?.estado));

  return (
    <div className="ce-timeline" role="list" aria-label="Progreso del caso">
      {HITOS.map((h, i) => {
        let kind = 'pending';
        if (idx === -1) kind = 'pending'; // No aplica → todos en gris
        else if (i < idx)  kind = 'done';
        else if (i === idx) kind = 'active';

        return (
          <div
            key={h.key}
            className={`ce-step ce-step--${kind}`}
            role="listitem"
            aria-current={kind === 'active' ? 'step' : undefined}
          >
            <div className="ce-step-dot">
              {kind === 'done' && <span aria-hidden="true">✓</span>}
              {kind === 'active' && <span aria-hidden="true">●</span>}
            </div>
            <div className="ce-step-label">{h.label}</div>
          </div>
        );
      })}
    </div>
  );
}

function BloqueEstado({ caso }) {
  const msg = mensajeEstadoCliente(caso);
  if (!msg) return null;
  return (
    <div className="ce-bloque">
      <div className="ce-bloque-header">
        <span className="ce-bloque-icon" aria-hidden="true">{msg.icon}</span>
        <div className="ce-bloque-titulo">{msg.titulo}</div>
      </div>
      <p className="ce-bloque-mensaje">{msg.mensaje}</p>
      {msg.items && msg.items.length > 0 && (
        <dl className="ce-bloque-items">
          {msg.items.map((it) => (
            <div key={it.label} className="ce-bloque-item">
              <dt>{it.label}</dt>
              <dd>{it.valor}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export default function CasoEstado({ caso }) {
  if (!caso) return null;
  return (
    <section className="ce-root" aria-label="Estado del caso">
      <Timeline caso={caso} />
      <BloqueEstado caso={caso} />
    </section>
  );
}
