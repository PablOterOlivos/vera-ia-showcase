import React, { useState } from 'react';
import './AdminFlujo.css';

/* ─────────────────────────────────────────────
   ROLES
───────────────────────────────────────────── */
const ROLES = {
  vera:        { label: 'Vera.ia',     icon: '🤖', color: 'var(--vera-orange)' },
  propietario: { label: 'Propietario', icon: '🏠', color: '#7c3aed' },
  supervisor:  { label: 'Supervisor',  icon: '👤', color: '#2563eb' },
  maestro:     { label: 'Técnico',     icon: '🔧', color: '#16a34a' },
  sistema:     { label: 'Sistema',     icon: '⚙️', color: 'var(--ink-400)' },
};

/* ─────────────────────────────────────────────
   ESTADOS DEL CASO
───────────────────────────────────────────── */
const ESTADOS_CASO = [
  { estado: 'Recibido',               color: '#64748b', bg: 'rgba(100,116,139,.12)', border: 'rgba(100,116,139,.3)' },
  { estado: 'Pendiente de asignación',color: '#d97706', bg: 'rgba(245,158,11,.12)', border: 'rgba(245,158,11,.3)' },
  { estado: 'Asignado',               color: '#2563eb', bg: 'rgba(37,99,235,.12)',   border: 'rgba(37,99,235,.3)'  },
  { estado: 'Visita agendada',         color: '#7c3aed', bg: 'rgba(124,58,237,.12)', border: 'rgba(124,58,237,.3)' },
  { estado: 'Visita confirmada',       color: '#2563eb', bg: 'rgba(37,99,235,.12)',  border: 'rgba(37,99,235,.3)'  },
  { estado: 'En visita',               color: '#0891b2', bg: 'rgba(8,145,178,.12)',  border: 'rgba(8,145,178,.3)'  },
  { estado: 'En ejecución',            color: '#d97706', bg: 'rgba(245,158,11,.12)', border: 'rgba(245,158,11,.3)' },
  { estado: 'Requiere corrección',     color: '#dc2626', bg: 'rgba(220,38,38,.12)',  border: 'rgba(220,38,38,.3)'  },
  { estado: 'En QC',                   color: '#db2777', bg: 'rgba(219,39,119,.12)', border: 'rgba(219,39,119,.3)' },
  { estado: 'Entrega pendiente',       color: '#7c3aed', bg: 'rgba(124,58,237,.12)', border: 'rgba(124,58,237,.3)' },
  { estado: 'Entrega agendada',        color: '#2563eb', bg: 'rgba(37,99,235,.12)',  border: 'rgba(37,99,235,.3)'  },
  { estado: 'Resuelta',               color: '#10b981', bg: 'rgba(16,185,129,.12)', border: 'rgba(16,185,129,.3)' },
  { estado: 'No aplica',              color: '#64748b', bg: 'rgba(100,116,139,.12)', border: 'rgba(100,116,139,.3)', cerrada: true },
  { estado: 'Rechazada',              color: '#dc2626', bg: 'rgba(220,38,38,.12)',   border: 'rgba(220,38,38,.3)',  cerrada: true },
];

const ESTADOS_OT = [
  { estado: 'Emitida',      color: '#3b82f6', bg: 'rgba(59,130,246,.12)',  border: 'rgba(59,130,246,.3)'  },
  { estado: 'En ejecución', color: '#d97706', bg: 'rgba(245,158,11,.12)',  border: 'rgba(245,158,11,.3)'  },
  { estado: 'En QC',        color: '#db2777', bg: 'rgba(219,39,119,.12)',  border: 'rgba(219,39,119,.3)'  },
  { estado: 'Rechazado',    color: '#dc2626', bg: 'rgba(220,38,38,.12)',   border: 'rgba(220,38,38,.3)'   },
  { estado: 'Entrega',      color: '#7c3aed', bg: 'rgba(124,58,237,.12)',  border: 'rgba(124,58,237,.3)'  },
  { estado: 'Resuelta',     color: '#10b981', bg: 'rgba(16,185,129,.12)',  border: 'rgba(16,185,129,.3)'  },
];

/* ─────────────────────────────────────────────
   FASES
───────────────────────────────────────────── */
const FASES = [
  {
    numero: 1,
    nombre: 'Ingreso del caso',
    icon: '📩',
    color: '#f97316',
    desc: 'El propietario reporta un problema. Vera.ia lo clasifica automáticamente y crea el caso en el sistema.',
    pasos: [
      {
        actor: 'propietario',
        titulo: 'Propietario reporta falla',
        detalle: 'Envía mensaje vía WhatsApp o web describiendo el problema. Vera.ia responde y solicita información adicional si es necesario.',
      },
      {
        actor: 'vera',
        titulo: 'Vera clasifica y crea el caso',
        detalle: 'IA analiza el mensaje, categoriza el tipo de falla, determina la urgencia y crea el caso en la plataforma.',
        estado: 'Recibido',
      },
      {
        actor: 'vera',
        titulo: 'Validación de garantía',
        detalle: 'Vera verifica si la falla está cubierta por garantía del proyecto. Si no aplica, cierra el caso automáticamente.',
        alts: [
          { tipo: 'cierre', estado: 'No aplica', detalle: 'Falla fuera de garantía, no corresponde al proyecto, o propietario reincidente. Caso cerrado.' },
        ],
      },
      {
        actor: 'vera',
        titulo: 'Notificación al supervisor',
        detalle: 'Se notifica al supervisor de guardia sobre el nuevo caso pendiente de asignación.',
        estado: 'Pendiente de asignación',
      },
    ],
  },
  {
    numero: 2,
    nombre: 'Asignación y coordinación',
    icon: '📋',
    color: '#2563eb',
    desc: 'El supervisor asigna el caso a un técnico disponible y agenda la visita técnica.',
    pasos: [
      {
        actor: 'supervisor',
        titulo: 'Supervisor revisa el caso',
        detalle: 'Accede al dashboard, lee la descripción, revisa el historial del propietario y la vivienda.',
      },
      {
        actor: 'supervisor',
        titulo: 'Asigna técnico y genera OT',
        detalle: 'Selecciona al técnico más adecuado según especialidad y carga de trabajo. Genera la Orden de Trabajo (OT) con materiales estimados y procedimiento.',
        estado: 'Asignado',
      },
      {
        actor: 'supervisor',
        titulo: 'Agenda la visita',
        detalle: 'Elige fecha y hora en la agenda, confirma disponibilidad del técnico y del propietario.',
        estado: 'Visita agendada',
      },
      {
        actor: 'vera',
        titulo: 'Confirmación automática',
        detalle: 'Vera envía mensaje al propietario con fecha, hora y nombre del técnico asignado. Solicita confirmación.',
        estado: 'Visita confirmada',
      },
    ],
  },
  {
    numero: 3,
    nombre: 'Visita técnica',
    icon: '🔍',
    color: '#0891b2',
    desc: 'El técnico visita la propiedad, diagnostica el problema y obtiene la firma del propietario.',
    pasos: [
      {
        actor: 'maestro',
        titulo: 'Técnico llega y hace check-in',
        detalle: 'Registra su llegada desde la app. El sistema actualiza el estado en tiempo real.',
        estado: 'En visita',
      },
      {
        actor: 'maestro',
        titulo: 'Diagnóstico en sitio',
        detalle: 'Evalúa la falla, confirma o corrige el procedimiento de la OT, ajusta lista de materiales si es necesario.',
      },
      {
        actor: 'propietario',
        titulo: 'Firma digital del propietario',
        detalle: 'El propietario firma en el dispositivo del técnico, confirmando que el diagnóstico fue realizado.',
        alts: [
          { tipo: 'cierre', estado: 'Rechazada', detalle: 'El propietario rechaza la visita, no permite acceso, o la falla no es responsabilidad de la empresa. Caso cerrado.' },
        ],
      },
      {
        actor: 'sistema',
        titulo: 'OT queda en estado "Emitida"',
        detalle: 'Con la firma confirmada, la OT queda lista para comenzar la ejecución.',
      },
    ],
  },
  {
    numero: 4,
    nombre: 'Ejecución del trabajo',
    icon: '🔧',
    color: '#16a34a',
    desc: 'El técnico ejecuta la reparación, reporta avances y notifica el término para pasar a control de calidad.',
    pasos: [
      {
        actor: 'maestro',
        titulo: 'Técnico inicia la OT',
        detalle: 'Confirma inicio desde la app. La OT pasa a "En ejecución". El supervisor puede ver el progreso en tiempo real.',
        estado: 'En ejecución',
      },
      {
        actor: 'maestro',
        titulo: 'Reporte de avance (opcional)',
        detalle: 'El técnico puede registrar avances intermedios con texto o fotos, visibles para el supervisor.',
      },
      {
        actor: 'maestro',
        titulo: 'Técnico notifica término',
        detalle: 'Al terminar el trabajo, notifica desde la app. La OT pasa a revisión QC.',
        estado: 'En QC',
      },
      {
        actor: 'vera',
        titulo: 'Caso actualizado',
        detalle: 'El estado del caso se actualiza automáticamente para reflejar que el trabajo está en revisión.',
      },
    ],
  },
  {
    numero: 5,
    nombre: 'Control de calidad (QC)',
    icon: '✅',
    color: '#db2777',
    desc: 'El supervisor inspecciona el trabajo terminado. Si no cumple los estándares, el técnico debe corregir.',
    pasos: [
      {
        actor: 'supervisor',
        titulo: 'Inspección del trabajo',
        detalle: 'El supervisor visita la propiedad o revisa fotos/videos del trabajo realizado.',
      },
      {
        actor: 'supervisor',
        titulo: 'Aprobación QC',
        detalle: 'El trabajo cumple los estándares. La OT queda aprobada y se procede a la entrega.',
        estado: 'Entrega pendiente',
      },
      {
        actor: 'supervisor',
        titulo: 'Rechazo QC',
        detalle: 'El trabajo presenta deficiencias. Se registran las observaciones en la OT y se devuelve al técnico.',
        tipo: 'rechazo',
        estado: 'Requiere corrección',
        loop: 'Vuelve a Fase 4 — el técnico debe corregir y notificar término nuevamente',
      },
    ],
  },
  {
    numero: 6,
    nombre: 'Entrega y cierre',
    icon: '🎉',
    color: '#10b981',
    desc: 'El supervisor coordina la entrega formal con el propietario, quien evalúa el servicio recibido.',
    pasos: [
      {
        actor: 'supervisor',
        titulo: 'Agenda la entrega',
        detalle: 'Coordina fecha y hora con el propietario para la entrega formal del trabajo.',
        estado: 'Entrega agendada',
      },
      {
        actor: 'supervisor',
        titulo: 'Entrega y firma del propietario',
        detalle: 'En la visita de entrega, el propietario verifica el trabajo y firma la conformidad.',
      },
      {
        actor: 'vera',
        titulo: 'Encuesta de satisfacción',
        detalle: 'Vera envía automáticamente una encuesta CSAT al propietario. La calificación queda asociada al técnico y al caso.',
      },
      {
        actor: 'sistema',
        titulo: 'Caso cerrado',
        detalle: 'El caso queda en estado Resuelta. Los KPIs del supervisor y el técnico se actualizan en el ranking.',
        estado: 'Resuelta',
      },
    ],
  },
];

/* ─────────────────────────────────────────────
   SUB-COMPONENTES
───────────────────────────────────────────── */
function EstadoBadge({ estado, color, bg, border, small }) {
  return (
    <span
      className={`af-estado-badge${small ? ' af-estado-badge--sm' : ''}`}
      style={{ color, background: bg, borderColor: border }}
    >
      {estado}
    </span>
  );
}

function ActorChip({ rolKey }) {
  const rol = ROLES[rolKey];
  if (!rol) return null;
  return (
    <span className="af-actor-chip" style={{ '--actor-color': rol.color }}>
      {rol.icon} {rol.label}
    </span>
  );
}

function PasoCard({ paso }) {
  const isRechazo = paso.tipo === 'rechazo';
  const estadoInfo = ESTADOS_CASO.find(e => e.estado === paso.estado);
  return (
    <div className={`af-paso${isRechazo ? ' af-paso--rechazo' : ''}`}>
      <div className="af-paso-header">
        <ActorChip rolKey={paso.actor} />
        {paso.estado && estadoInfo && (
          <EstadoBadge
            estado={paso.estado}
            color={estadoInfo.color}
            bg={estadoInfo.bg}
            border={estadoInfo.border}
            small
          />
        )}
      </div>
      <p className="af-paso-titulo">{paso.titulo}</p>
      <p className="af-paso-detalle">{paso.detalle}</p>
      {paso.loop && (
        <div className="af-loop-banner">
          <span className="af-loop-icon">↩</span>
          {paso.loop}
        </div>
      )}
      {paso.alts && paso.alts.map((alt, i) => {
        const altEstado = ESTADOS_CASO.find(e => e.estado === alt.estado);
        return (
          <div key={i} className="af-alt-path">
            <div className="af-alt-header">
              <span className="af-alt-label">Camino alternativo</span>
              {altEstado && (
                <EstadoBadge
                  estado={alt.estado}
                  color={altEstado.color}
                  bg={altEstado.bg}
                  border={altEstado.border}
                  small
                />
              )}
            </div>
            <p className="af-alt-detalle">{alt.detalle}</p>
          </div>
        );
      })}
    </div>
  );
}

function FaseCard({ fase }) {
  const [abierta, setAbierta] = useState(true);
  return (
    <div className="af-fase" style={{ '--fase-color': fase.color }}>
      <button
        className="af-fase-header"
        onClick={() => setAbierta(v => !v)}
        aria-expanded={abierta}
      >
        <div className="af-fase-num">{fase.numero}</div>
        <div className="af-fase-meta">
          <span className="af-fase-nombre">
            <span className="af-fase-icon">{fase.icon}</span>
            {fase.nombre}
          </span>
          <span className="af-fase-desc">{fase.desc}</span>
        </div>
        <span className="af-fase-chevron">{abierta ? '▲' : '▼'}</span>
      </button>
      {abierta && (
        <div className="af-fase-body">
          {fase.pasos.map((paso, i) => (
            <React.Fragment key={i}>
              {i > 0 && <div className="af-paso-connector" />}
              <PasoCard paso={paso} />
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────
   MAIN COMPONENT
───────────────────────────────────────────── */
export default function AdminFlujo() {
  return (
    <div className="af-root">

      {/* ── Cabecera ── */}
      <div className="af-page-header">
        <div>
          <h1 className="af-page-title">Flujo del proceso</h1>
          <p className="af-page-sub">
            Referencia completa del ciclo de vida de un caso postventa — desde el reporte hasta el cierre.
          </p>
        </div>
      </div>

      {/* ── Estados del caso ── */}
      <section className="af-section">
        <h2 className="af-section-titulo">Estados del caso</h2>
        <div className="af-estados-grid">
          {ESTADOS_CASO.map(e => (
            <EstadoBadge
              key={e.estado}
              estado={e.estado}
              color={e.color}
              bg={e.bg}
              border={e.border}
            />
          ))}
        </div>
      </section>

      {/* ── Estados de la OT ── */}
      <section className="af-section">
        <h2 className="af-section-titulo">Estados de la Orden de Trabajo (OT)</h2>
        <div className="af-estados-grid">
          {ESTADOS_OT.map(e => (
            <EstadoBadge
              key={e.estado}
              estado={e.estado}
              color={e.color}
              bg={e.bg}
              border={e.border}
            />
          ))}
        </div>
      </section>

      {/* ── Diagrama de flujo ── */}
      <section className="af-section">
        <div className="af-section-row">
          <h2 className="af-section-titulo">Fases del proceso</h2>
          <span className="af-section-hint">Haz clic en cada fase para expandir o colapsar</span>
        </div>
        <div className="af-fases-list">
          {FASES.map((fase, i) => (
            <React.Fragment key={fase.numero}>
              <FaseCard fase={fase} />
              {i < FASES.length - 1 && (
                <div className="af-fase-arrow">↓</div>
              )}
            </React.Fragment>
          ))}
        </div>
      </section>

      {/* ── Actores ── */}
      <section className="af-section">
        <h2 className="af-section-titulo">Actores del proceso</h2>
        <div className="af-roles-grid">
          {Object.entries(ROLES).map(([key, rol]) => (
            <div key={key} className="af-rol-card" style={{ '--actor-color': rol.color }}>
              <span className="af-rol-icon">{rol.icon}</span>
              <span className="af-rol-label">{rol.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* ── Notas ── */}
      <section className="af-section af-section--notas">
        <h2 className="af-section-titulo">Notas del sistema</h2>
        <ul className="af-notas-list">
          <li>Los casos marcados como <strong>No aplica</strong> o <strong>Rechazada</strong> quedan cerrados y no generan OT.</li>
          <li>El bucle de corrección QC (Fase 5 → Fase 4) puede ocurrir múltiples veces hasta que el trabajo sea aprobado.</li>
          <li>La encuesta CSAT se envía automáticamente al propietario 24 horas después del cierre del caso.</li>
          <li>Los tiempos de resolución y puntajes CSAT alimentan el Ranking de técnicos en tiempo real.</li>
          <li>Vera.ia opera las 24 hs y clasifica los casos con IA — los supervisores solo intervienen desde la asignación en adelante.</li>
        </ul>
      </section>

    </div>
  );
}
