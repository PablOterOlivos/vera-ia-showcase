import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { ESTADOS_CERRADOS, normalizarSolicitud, calcPrescripcion } from '../../lib/casos';
import ProcedimientoSelector from './ProcedimientoSelector';
import { filtrarDocsPorPartida } from '../../lib/docsTecnicosPorPartida';
import OTGenerator from './OTGenerator';
import CotizacionGenerador from './CotizacionGenerador';
import ChecklistQC from './ChecklistQC';
import ChatOT from '../shared/ChatOT';
import EntregaCoordinacion from './EntregaCoordinacion';
import ChecklistRecepcion from './ChecklistRecepcion';
import FirmaDigital from './FirmaDigital';
import EvaluacionCierre from './EvaluacionCierre';
import KpisCaso from './KpisCaso';
import './MisCasos.css';

const SLA_HORAS = 48;

// Caso "crítico" en el mini-dashboard: prioridad === 'Crítica' en el
// caso (mismo campo que pinta el badge rojo "CRÍTICA" en cada fila).
// Mantener este string en sync con PRIO_CLS arriba.
const PRIORIDAD_CRITICA = 'Crítica';

const ESTADOS_PROGRESION = [
  { key: 'ingresado',    label: 'Caso ingresado',       icon: '📥' },
  { key: 'asignado',     label: 'Asignado a supervisor', icon: '👤' },
  { key: 'visita',       label: 'Visita programada',     icon: '📅' },
  { key: 'visita_curso', label: 'Visita en curso',       icon: '🔍' },
  { key: 'diagnostico',  label: 'En diagnóstico',        icon: '🛠' },
  { key: 'ot_emitida',   label: 'OT emitida',           icon: '📋' },
  { key: 'ejecucion',    label: 'Reparación en curso',   icon: '⚙️' },
  { key: 'qc',           label: 'Control de calidad',    icon: '✔️' },
  { key: 'entrega',      label: 'Entrega al propietario', icon: '🤝' },
  { key: 'cierre',       label: 'Caso cerrado',          icon: '✅' },
];

const ESTADOS_COMPLETADOS = {
  'Abierta':                 ['ingresado'],
  'Asignada':                ['ingresado', 'asignado'],
  'Visita programada':       ['ingresado', 'asignado', 'visita'],
  'Visita en curso':         ['ingresado', 'asignado', 'visita', 'visita_curso'],
  'No aplica en terreno':    ['ingresado', 'asignado', 'visita', 'visita_curso', 'cierre'],
  'En diagnóstico':          ['ingresado', 'asignado', 'visita', 'visita_curso', 'diagnostico'],
  'OT emitida':              ['ingresado', 'asignado', 'visita', 'visita_curso', 'diagnostico', 'ot_emitida'],
  'En ejecución':            ['ingresado', 'asignado', 'visita', 'visita_curso', 'diagnostico', 'ot_emitida', 'ejecucion'],
  'Reparación en ejecución': ['ingresado', 'asignado', 'visita', 'visita_curso', 'diagnostico', 'ot_emitida', 'ejecucion'],
  'QC pendiente':            ['ingresado', 'asignado', 'visita', 'visita_curso', 'diagnostico', 'ot_emitida', 'ejecucion', 'qc'],
  'QC rechazado':            ['ingresado', 'asignado', 'visita', 'visita_curso', 'diagnostico', 'ot_emitida', 'ejecucion', 'qc'],
  'Entrega pendiente':       ['ingresado', 'asignado', 'visita', 'visita_curso', 'diagnostico', 'ot_emitida', 'ejecucion', 'qc', 'entrega'],
  'Evaluación':              ['ingresado', 'asignado', 'visita', 'visita_curso', 'diagnostico', 'ot_emitida', 'ejecucion', 'qc', 'entrega'],
  'En revisión':             ['ingresado', 'asignado', 'visita', 'visita_curso', 'diagnostico', 'ot_emitida', 'ejecucion', 'qc', 'entrega'],
  'Resuelta':                ['ingresado', 'asignado', 'visita', 'visita_curso', 'diagnostico', 'ot_emitida', 'ejecucion', 'qc', 'entrega', 'cierre'],
  'Cerrada':                 ['ingresado', 'asignado', 'visita', 'visita_curso', 'diagnostico', 'ot_emitida', 'ejecucion', 'qc', 'entrega', 'cierre'],
  'Rechazada':               ['ingresado', 'asignado', 'cierre'],
};

const PRIO_CLS = {
  'Crítica': 'sv-prio--critica',
  'Alta':    'sv-prio--alta',
  'Media':   'sv-prio--media',
  'Baja':    'sv-prio--baja',
};

const ESTADO_COLOR = {
  'Abierta':                 '#6b7280',
  'Asignada':                '#3b82f6',
  'Visita programada':       '#8b5cf6',
  'Visita en curso':         '#16a34a',
  'En diagnóstico':          '#f59e0b',
  'OT emitida':              '#f97316',
  'En ejecución':            '#ef4444',
  'Reparación en ejecución': '#ef4444',
  'QC pendiente':            '#ec4899',
  'Resuelta':                '#10b981',
  'Cerrada':                 '#10b981',
  'Rechazada':               '#9ca3af',
};

const PARTIDA_ICON = {
  'Estructural':        '🏗',
  'Terminaciones':      '🎨',
  'Instalaciones':      '⚡',
  'Impermeabilización': '💧',
  'Climatización':      '❄️',
  'Carpintería':        '🪵',
};

function BarraHorizontal({ label, value, max, color, icon }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="sv-resumen-row">
      <div className="sv-resumen-label">
        {icon && <span>{icon}</span>}
        <span>{label}</span>
      </div>
      <div className="sv-resumen-track">
        <div className="sv-resumen-fill" style={{ width: `${pct}%`, background: color || 'var(--vera-orange)' }} />
      </div>
      <div className="sv-resumen-val">{value}</div>
    </div>
  );
}

// ── Línea de vida del caso (paridad con CasoEstado del cliente, tono
// gris sobrio en vez de naranja). 8 hitos: el dot lleno indica el actual,
// los anteriores van con check tenue. Si el caso no aplica postventa, se
// pinta toda la línea en gris desactivada.
const HITOS_TL = [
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
  'Nueva':                   1, 'Abierta': 1, 'En revisión': 1, 'Evaluación': 1,
  'Visita programada':       2, 'visita_en_curso': 2, 'En diagnóstico': 2,
  'OT emitida':              3,
  'En ejecución':            4, 'Reparación en ejecución': 4,
  'QC pendiente':            5, 'QC rechazado': 5,
  'Entrega pendiente':       6, 'Resuelta': 6,
  'Cerrada':                 7,
};
const ESTADOS_NO_APLICA_TL = new Set(['No aplica', 'No aplica en terreno']);

function TimelineMini({ caso }) {
  const noAplica = ESTADOS_NO_APLICA_TL.has(caso?.estado);
  const cerrado  = caso?.estado === 'Cerrada';
  const idx = noAplica ? -1 : (cerrado ? 7 : (ESTADO_TO_HITO[caso?.estado] ?? 0));

  return (
    <div className="sv-prog" role="list" aria-label="Progreso del caso">
      {HITOS_TL.map((h, i) => {
        const kind = idx === -1 ? 'pending'
          : i < idx  ? 'done'
          : i === idx ? 'active'
          : 'pending';
        return (
          <div
            key={h.key}
            className={`sv-prog-step sv-prog-step--${kind}`}
            role="listitem"
            aria-current={kind === 'active' ? 'step' : undefined}
          >
            <div className="sv-prog-dot">
              {kind === 'done'   && <span aria-hidden="true">✓</span>}
              {kind === 'active' && <span aria-hidden="true">●</span>}
            </div>
            <div className="sv-prog-label">{h.label}</div>
          </div>
        );
      })}
    </div>
  );
}

function formatFecha(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: '2-digit' });
}

function diasDesde(iso) {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

function Timeline({ caso }) {
  const completados = ESTADOS_COMPLETADOS[caso.estado] || ['ingresado'];
  const esCerrado   = ESTADOS_CERRADOS.includes(caso.estado);

  const fechasPorKey = {
    ingresado:   caso.fecha_ingreso,
    visita:      caso.fecha_visita_tecnica,
    cierre:      caso.fecha_cierre,
  };

  return (
    <div className="sv-timeline">
      {ESTADOS_PROGRESION.map((step, i) => {
        const done    = completados.includes(step.key);
        const isCurrent = !esCerrado && step.key === completados[completados.length - 1];
        const fecha   = fechasPorKey[step.key];
        const isLast  = i === ESTADOS_PROGRESION.length - 1;

        return (
          <div key={step.key} className={`sv-tl-step${done ? ' done' : ''}${isCurrent ? ' current' : ''}`}>
            <div className="sv-tl-left">
              <div className="sv-tl-dot">
                {done && !isCurrent && <span className="sv-tl-check">✓</span>}
                {isCurrent && <span className="sv-tl-pulse" />}
              </div>
              {!isLast && <div className={`sv-tl-line${done ? ' done' : ''}`} />}
            </div>
            <div className="sv-tl-body">
              <span className="sv-tl-icon">{step.icon}</span>
              <div className="sv-tl-text">
                <span className="sv-tl-label">{step.label}</span>
                {fecha && <span className="sv-tl-fecha">{formatFecha(fecha)}</span>}
                {isCurrent && <span className="sv-tl-current-badge">En curso</span>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ── Hook: datos extra del caso (prescripción + historial propietario) ── */
function useCasoExtra(caso, isOpen) {
  const [extra, setExtra] = useState(null);

  useEffect(() => {
    if (!isOpen || extra) return;
    let cancelado = false;

    async function cargar() {
      const resultado = { prescripcion: null, historial: [] };

      // 1. Prescripción: buscar fecha_recepcion_municipal del proyecto de la vivienda
      if (caso.vivienda?.id) {
        try {
          const { data: viv } = await supabase
            .from('viviendas')
            .select('proyecto_id, proyectos(fecha_recepcion_municipal)')
            .eq('id', caso.vivienda.id)
            .single();
          const fecha = viv?.proyectos?.fecha_recepcion_municipal;
          if (fecha && caso.partida) {
            resultado.prescripcion = calcPrescripcion(fecha, caso.partida);
          }
        } catch (_) {}
      }

      // 2. Historial del propietario (últimos 5 casos)
      if (caso.propietario_id || caso.propietario?.nombre_completo) {
        try {
          let q = supabase
            .from('casos_postventa')
            .select('id, folio, estado, partida, fecha_ingreso')
            .neq('id', caso.id)
            .order('fecha_ingreso', { ascending: false })
            .limit(5);

          if (caso.propietario_id) {
            q = q.eq('propietario_id', caso.propietario_id);
          }
          const { data } = await q;
          resultado.historial = data ?? [];
        } catch (_) {}
      }

      if (!cancelado) setExtra(resultado);
    }

    cargar();
    return () => { cancelado = true; };
  }, [isOpen, caso, extra]);

  return extra;
}

const ESTADOS_CON_PROCEDIMIENTO = ['En diagnóstico', 'OT emitida', 'En ejecución', 'Reparación en ejecución', 'QC pendiente', 'QC rechazado', 'Entrega pendiente', 'Evaluación', 'En revisión'];

function CasoCard({ caso, isOpen, onToggle, supervisorId, supervisorNombre, onAsignado }) {
  const cerrado = ESTADOS_CERRADOS.includes(caso.estado);
  const dias    = diasDesde(caso.fecha_ingreso);
  const slaRojo = !cerrado && dias != null && (Date.now() - new Date(caso.fecha_ingreso).getTime()) / 3600000 > SLA_HORAS;
  const viv     = caso.vivienda;
  const prop    = caso.propietario;
  const extra   = useCasoExtra(caso, isOpen);
  const [casoLocal, setCasoLocal] = useState(caso);

  // Sync sólo campos que llegan del padre (no pisamos updates locales de procedimiento/OT)
  useEffect(() => {
    setCasoLocal(prev => ({
      ...prev,
      // Campos gestionados por el padre (recarga de lista)
      estado:    caso.estado,
      prioridad: caso.prioridad,
    }));
  }, [caso.estado, caso.prioridad]);

  return (
    <div className={`sv-caso-card${isOpen ? ' open' : ''}${cerrado ? ' cerrado' : ''}`}>
      <button type="button" className="sv-caso-main" onClick={onToggle}>
        <div className="sv-caso-info">
          <div className="sv-caso-row1">
            <span className="sv-caso-titulo">{caso.titulo || 'Sin título'}</span>
            {caso.prioridad && (
              <span className={`sv-prio ${PRIO_CLS[caso.prioridad] || ''}`}>
                {caso.prioridad}
              </span>
            )}
          </div>
          <div className="sv-caso-row2">
            {viv?.codigo_vivienda && (
              <span className="sv-caso-meta">🏠 {viv.codigo_vivienda}</span>
            )}
            {viv?.proyecto_edificio && (
              <span className="sv-caso-meta sv-caso-meta--soft">{viv.proyecto_edificio}</span>
            )}
            {prop?.nombre_completo && (
              <span className="sv-caso-meta">👤 {prop.nombre_completo}</span>
            )}
          </div>
        </div>
        <div className="sv-caso-right">
          <div className="sv-caso-fecha">{formatFecha(caso.fecha_ingreso)}</div>
          {dias != null && !cerrado && (
            <div className={`sv-caso-dias${slaRojo ? ' vencido' : ''}`}>{dias}d</div>
          )}
          {cerrado && <div className="sv-caso-dias cerrado">{dias}d</div>}
          <span className="sv-chevron">{isOpen ? '▲' : '▼'}</span>
        </div>
      </button>

      {/* Línea de vida — visible siempre en la lista para que el supervisor
          identifique el estado de un vistazo sin tener que expandir. */}
      <TimelineMini caso={casoLocal} />

      {isOpen && (
        <div className="sv-caso-detalle">

          {/* ── Lo que Vera reportó ── */}
          {caso.descripcion && (
            <div className="sv-caso-vera-bloque">
              <div className="sv-det-label">💬 Lo que reportó el propietario</div>
              <p className="sv-det-text sv-vera-texto">{caso.descripcion}</p>
              {caso.impacto_funcional != null && (
                <span className={`sv-impacto-badge ${caso.impacto_funcional ? 'sv-impacto--si' : 'sv-impacto--no'}`}>
                  {caso.impacto_funcional ? '⚠ Afecta el uso de la vivienda' : '✓ Sin impacto funcional'}
                </span>
              )}
            </div>
          )}

          {/* ── Datos del caso ── */}
          <div className="sv-caso-meta-grid">
            {caso.partida && (
              <div className="sv-cmeta-item">
                <span className="sv-cmeta-key">Partida</span>
                <span className="sv-cmeta-val">{caso.partida}</span>
              </div>
            )}
            {caso.recinto_afectado && (
              <div className="sv-cmeta-item">
                <span className="sv-cmeta-key">Recinto</span>
                <span className="sv-cmeta-val">{caso.recinto_afectado}</span>
              </div>
            )}
            {caso.fecha_visita_tecnica && (
              <div className="sv-cmeta-item">
                <span className="sv-cmeta-key">Fecha visita</span>
                <span className="sv-cmeta-val">{formatFecha(caso.fecha_visita_tecnica)}</span>
              </div>
            )}
            {caso.fecha_cierre && (
              <div className="sv-cmeta-item">
                <span className="sv-cmeta-key">Fecha cierre</span>
                <span className="sv-cmeta-val">{formatFecha(caso.fecha_cierre)}</span>
              </div>
            )}
          </div>

          {/* ── Vivienda ── */}
          {viv && (
            <div className="sv-caso-vivienda-bloque">
              <div className="sv-det-label">🏠 Vivienda</div>
              <div className="sv-caso-meta-grid" style={{ marginTop: 8 }}>
                {viv.codigo_vivienda && (
                  <div className="sv-cmeta-item">
                    <span className="sv-cmeta-key">Código</span>
                    <span className="sv-cmeta-val">{viv.codigo_vivienda}</span>
                  </div>
                )}
                {viv.proyecto_edificio && (
                  <div className="sv-cmeta-item">
                    <span className="sv-cmeta-key">Proyecto</span>
                    <span className="sv-cmeta-val">{viv.proyecto_edificio}</span>
                  </div>
                )}
                {viv.direccion && (
                  <div className="sv-cmeta-item sv-cmeta-item--wide">
                    <span className="sv-cmeta-key">Dirección</span>
                    <span className="sv-cmeta-val">{viv.direccion}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── Procedimiento de reparación ── */}
          {ESTADOS_CON_PROCEDIMIENTO.includes(caso.estado) && (
            <ProcedimientoSelector
              caso={casoLocal}
              onGuardado={payload => setCasoLocal(prev => ({ ...prev, ...payload }))}
            />
          )}

          {/* ── Documentos técnicos del proyecto relevantes (Sprint 15.13) ── */}
          <DocsTecnicosCasoStaff caso={caso} />


          {/* ── Prescripción legal ── */}
          {extra?.prescripcion && (
            <div className={`sv-prescripcion-bloque ${extra.prescripcion.vigente ? 'sv-presc--vigente' : 'sv-presc--vencida'}`}>
              <div className="sv-presc-left">
                <span className="sv-presc-icon">{extra.prescripcion.vigente ? '🛡' : '⏰'}</span>
                <div>
                  <div className="sv-presc-titulo">
                    Garantía legal — {extra.prescripcion.anos} años
                    <span className={`sv-presc-badge ${extra.prescripcion.vigente ? 'sv-presc-badge--ok' : 'sv-presc-badge--vencida'}`}>
                      {extra.prescripcion.vigente ? 'Vigente' : 'Vencida'}
                    </span>
                  </div>
                  <div className="sv-presc-sub">
                    {extra.prescripcion.vigente
                      ? `Vence el ${new Date(extra.prescripcion.fechaVencimiento).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })} · ${extra.prescripcion.diasRestantes} días restantes`
                      : `Venció el ${new Date(extra.prescripcion.fechaVencimiento).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })}`}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── Historial del propietario ── */}
          {extra?.historial?.length > 0 && (
            <div className="sv-historial-bloque">
              <div className="sv-det-label">📂 Casos anteriores del propietario</div>
              <div className="sv-historial-list">
                {extra.historial.map(h => (
                  <div key={h.id} className="sv-historial-item">
                    <span className="sv-hist-folio">{h.folio || h.id.slice(0, 8)}</span>
                    <span className="sv-hist-partida">{h.partida || '—'}</span>
                    <span className="sv-hist-estado">{h.estado}</span>
                    <span className="sv-hist-fecha">{formatFecha(h.fecha_ingreso)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {extra && extra.historial?.length === 0 && (
            <div className="sv-historial-bloque">
              <div className="sv-det-label">📂 Historial del propietario</div>
              <p className="sv-det-text" style={{ color: 'var(--ink-300)', marginTop: 6 }}>Sin casos anteriores</p>
            </div>
          )}

          {/* ── Asignación de trabajador ── */}
          {supervisorId && (
            <AsignarTrabajador
              caso={casoLocal}
              supervisorId={supervisorId}
              onAsignado={(casoId, trabajadorId, trabajador) => {
                setCasoLocal(prev => ({ ...prev, trabajador_id: trabajadorId, trabajador }));
                onAsignado(casoId, trabajadorId, trabajador);
              }}
            />
          )}

          {/* ── Cotización (opcional) ── */}
          {!cerrado && (
            <CotizacionGenerador
              caso={casoLocal}
              onActualizado={payload => setCasoLocal(prev => ({ ...prev, ...payload }))}
            />
          )}

          {/* ── Generador de OT ── (bloqueado si cotización está pendiente o rechazada) */}
          {!cerrado && casoLocal.estado !== 'Cotización pendiente' && casoLocal.estado !== 'Cotización rechazada' && (
            <OTGenerator
              caso={casoLocal}
              supervisorId={supervisorId}
              supervisorNombre={supervisorNombre}
              onOTGenerada={payload => setCasoLocal(prev => ({ ...prev, ...payload }))}
            />
          )}

          {/* ── Checklist QC ── */}
          {(casoLocal.estado === 'QC pendiente' || casoLocal.qc_aprobado != null) && (
            <ChecklistQC
              caso={casoLocal}
              onResultado={payload => setCasoLocal(prev => ({ ...prev, ...payload }))}
            />
          )}

          {/* ── Coordinación de entrega ── */}
          {(casoLocal.estado === 'Entrega pendiente' || casoLocal.fecha_entrega) && (
            <EntregaCoordinacion
              caso={casoLocal}
              supervisorNombre={supervisorNombre}
              onActualizado={payload => setCasoLocal(prev => ({ ...prev, ...payload }))}
            />
          )}

          {/* ── Checklist de recepción ── */}
          {(casoLocal.estado === 'Entrega pendiente' || casoLocal.recepcion_aprobada != null) && (
            <ChecklistRecepcion
              caso={casoLocal}
              onResultado={payload => setCasoLocal(prev => ({ ...prev, ...payload }))}
            />
          )}

          {/* ── Firma digital del propietario ── */}
          {(casoLocal.estado === 'Resuelta' || casoLocal.firma_propietario) && (
            <FirmaDigital
              caso={casoLocal}
              onFirmado={payload => setCasoLocal(prev => ({ ...prev, ...payload }))}
            />
          )}

          {/* ── Evaluación del equipo ── */}
          {(casoLocal.estado === 'Cerrada' || casoLocal.eval_maestro_nota != null) && (
            <EvaluacionCierre
              caso={casoLocal}
              onGuardado={payload => setCasoLocal(prev => ({ ...prev, ...payload }))}
            />
          )}

          {/* ── Chat con maestro ── */}
          {casoLocal.trabajador_id && supervisorId && (
            <ChatOT
              casoId={casoLocal.id}
              autorId={supervisorId}
              autorNombre={supervisorNombre}
              autorRol="supervisor"
            />
          )}

          {/* ── KPIs del caso cerrado ── */}
          {ESTADOS_CERRADOS.includes(casoLocal.estado) && (
            <KpisCaso caso={casoLocal} />
          )}

          {/* ── Timeline ── */}
          <div className="sv-caso-tl-wrap">
            <div className="sv-det-label" style={{ marginBottom: 12 }}>Historial del caso</div>
            <Timeline caso={casoLocal} />
          </div>
        </div>
      )}
    </div>
  );
}

async function cargarCasosSupervisor(nombre) {
  // casos_postventa: tabla canónica — sin columna "titulo", usa folio + especialidad
  const SEL_CP = `
    id, folio, estado, prioridad, fecha_ingreso, fecha_visita_tecnica,
    fecha_cierre, descripcion_problema, partida, plazo_legal_anos,
    impacto_funcional, especialista_asignado, trabajador_id,
    especialidad, recinto_afectado,
    procedimiento_nombre, procedimiento_materiales, procedimiento_plazo_dias,
    ot_numero, ot_fecha,
    qc_aprobado, qc_fecha, observaciones_qc,
    fecha_entrega, recepcion_aprobada, recepcion_fecha, recepcion_obs,
    firma_propietario, firma_data,
    eval_maestro_nota, eval_maestro_obs, eval_supervisor_nota, eval_supervisor_obs, eval_fecha,
    trabajador:trabajadores(id, nombre, especialidad, telefono),
    vivienda:viviendas(id, codigo_vivienda, proyecto_edificio, direccion),
    propietario:propietarios(nombre_completo, telefono, email)
  `;

  // solicitudes: tabla legacy — tiene "titulo", sin trabajador_id
  const SEL_SOL = `
    id, titulo, estado, prioridad, fecha_ingreso, fecha_visita_tecnica,
    fecha_cierre, descripcion_problema, partida, plazo_legal_anos, asignado_a,
    vivienda:viviendas(id, codigo_vivienda, proyecto_edificio, direccion),
    propietario:propietarios(nombre_completo, telefono)
  `;

  try {
    const { data, error } = await supabase
      .from('casos_postventa')
      .select(SEL_CP)
      .eq('especialista_asignado', nombre)
      .order('fecha_ingreso', { ascending: false });
    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map(c => ({
        ...c,
        titulo: c.folio
          ? `${c.folio}${c.especialidad ? ' — ' + c.especialidad : ''}${c.recinto_afectado ? ' · ' + c.recinto_afectado : ''}`
          : (c.descripcion_problema?.slice(0, 60) ?? 'Sin título'),
        descripcion: c.descripcion_problema,
      }));
    }
  } catch (_) {}

  try {
    const { data, error } = await supabase
      .from('solicitudes')
      .select(SEL_SOL)
      .eq('asignado_a', nombre)
      .order('fecha_ingreso', { ascending: false });
    if (!error && Array.isArray(data)) {
      return data.map(s => ({
        ...s,
        especialista_asignado: s.asignado_a,
        descripcion: s.descripcion_problema,
        impacto_funcional: null,
        trabajador_id: null,
        trabajador: null,
      }));
    }
  } catch (_) {}

  return [];
}

const ESP_ICON = {
  'General': '🔧', 'Electricidad': '⚡', 'Gasfitería': '🚿', 'Pintura': '🖌',
  'Carpintería': '🪵', 'Albañilería': '🧱', 'Climatización': '❄️',
  'Impermeabilización': '💧', 'Vidriería': '🪟', 'Jardinería': '🌿',
};

function AsignarTrabajador({ caso, supervisorId, onAsignado }) {
  const [trabajadores, setTrabajadores] = useState([]);
  const [seleccion, setSeleccion]       = useState(caso.trabajador_id ?? '');
  const [guardando, setGuardando]       = useState(false);
  const cerrado = ESTADOS_CERRADOS.includes(caso.estado);

  useEffect(() => {
    supabase
      .from('trabajadores')
      .select('id, nombre, especialidad, activo')
      .eq('supervisor_id', supervisorId)
      .eq('activo', true)
      .order('nombre')
      .then(({ data }) => setTrabajadores(data ?? []));
  }, [supervisorId]);

  async function asignar() {
    setGuardando(true);
    await supabase
      .from('casos_postventa')
      .update({ trabajador_id: seleccion || null })
      .eq('id', caso.id);
    setGuardando(false);
    onAsignado(caso.id, seleccion || null, trabajadores.find(t => t.id === seleccion) ?? null);
  }

  const cambio = seleccion !== (caso.trabajador_id ?? '');

  return (
    <div className="sv-asignar-wrap">
      <div className="sv-det-label" style={{ marginBottom: 8 }}>👷 Trabajador asignado</div>
      {caso.trabajador && !cerrado && (
        <div className="sv-asignado-actual">
          <span className="sv-asig-icon">{ESP_ICON[caso.trabajador.especialidad] ?? '🔧'}</span>
          <span className="sv-asig-nombre">{caso.trabajador.nombre}</span>
          <span className="sv-asig-esp">{caso.trabajador.especialidad}</span>
          {caso.trabajador.telefono && <span className="sv-asig-tel">📞 {caso.trabajador.telefono}</span>}
        </div>
      )}
      {!cerrado && (
        <div className="sv-asignar-row">
          <select
            className="sv-asignar-select"
            value={seleccion}
            onChange={e => setSeleccion(e.target.value)}
            disabled={guardando}
          >
            <option value="">— Sin asignar —</option>
            {trabajadores.map(t => (
              <option key={t.id} value={t.id}>
                {ESP_ICON[t.especialidad] ?? '🔧'} {t.nombre} · {t.especialidad}
              </option>
            ))}
          </select>
          {cambio && (
            <button type="button" className="sv-asignar-btn" onClick={asignar} disabled={guardando}>
              {guardando ? '…' : 'Guardar'}
            </button>
          )}
        </div>
      )}
      {cerrado && !caso.trabajador && (
        <p className="sv-asig-sin">Sin trabajador asignado</p>
      )}
    </div>
  );
}

export default function MisCasos({ ejecutivo }) {
  const [casos,     setCasos]     = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState(null);
  const [tab,       setTab]       = useState('activos');
  const [busqueda,  setBusqueda]  = useState('');
  const [expandido, setExpandido] = useState(null);

  // Actualiza el trabajador asignado en local state sin recargar todo
  const handleAsignado = useCallback((casoId, trabajadorId, trabajador) => {
    setCasos(prev => prev.map(c =>
      c.id === casoId ? { ...c, trabajador_id: trabajadorId, trabajador } : c
    ));
  }, []);

  const cargar = useCallback(async () => {
    if (!ejecutivo?.nombre) return;
    setLoading(true); setError(null);
    try {
      const data = await cargarCasosSupervisor(ejecutivo.nombre);
      setCasos(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [ejecutivo?.nombre]);

  useEffect(() => { cargar(); }, [cargar]);

  const toggle = (id) => setExpandido(p => p === id ? null : id);

  const filtrados = useMemo(() => {
    let list = casos;
    if (tab === 'activos')  list = list.filter(c => !ESTADOS_CERRADOS.includes(c.estado));
    if (tab === 'cerrados') list = list.filter(c =>  ESTADOS_CERRADOS.includes(c.estado));
    if (tab === 'criticos') list = list.filter(c => c.prioridad === PRIORIDAD_CRITICA);
    if (busqueda.trim()) {
      const q = busqueda.toLowerCase();
      list = list.filter(c =>
        c.titulo?.toLowerCase().includes(q) ||
        c.vivienda?.codigo_vivienda?.toLowerCase().includes(q) ||
        c.vivienda?.proyecto_edificio?.toLowerCase().includes(q) ||
        c.propietario?.nombre_completo?.toLowerCase().includes(q) ||
        c.partida?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [casos, tab, busqueda]);

  const activos  = useMemo(() => casos.filter(c => !ESTADOS_CERRADOS.includes(c.estado)), [casos]);
  const cerrados = useMemo(() => casos.filter(c =>  ESTADOS_CERRADOS.includes(c.estado)), [casos]);
  const criticos = useMemo(
    () => activos.filter(c => c.prioridad === PRIORIDAD_CRITICA),
    [activos]
  );

  // Distribución por estado (solo activos) y por partida (todos)
  const porEstado = useMemo(() => Object.entries(
    activos.reduce((acc, c) => { acc[c.estado] = (acc[c.estado] || 0) + 1; return acc; }, {})
  ).sort((a, b) => b[1] - a[1]).slice(0, 6), [activos]);

  const porPartida = useMemo(() => Object.entries(
    casos.reduce((acc, c) => {
      if (c.partida) acc[c.partida] = (acc[c.partida] || 0) + 1;
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1]).slice(0, 6), [casos]);

  const maxEstado  = porEstado[0]?.[1]  || 1;
  const maxPartida = porPartida[0]?.[1] || 1;

  if (loading) return <div className="sv-loading">Cargando casos…</div>;
  if (error)   return <div className="sv-error">⚠ {error} <button type="button" onClick={cargar} style={{ marginLeft: 8, cursor: 'pointer' }}>Reintentar</button></div>;

  return (
    <div className="sv-casos">
      {/* Mini-dashboard: 3 cards de counters (paridad con Inicio cliente) */}
      <div className="sv-dash">
        <button
          type="button"
          className={`sv-dash-card${tab === 'activos' ? ' sv-dash-card--on' : ''}`}
          onClick={() => setTab('activos')}
        >
          <div className="sv-dash-num">{activos.length}</div>
          <div className="sv-dash-lbl">{activos.length === 1 ? 'Activo' : 'Activos'}</div>
        </button>
        <button
          type="button"
          className={`sv-dash-card${criticos.length > 0 ? ' sv-dash-card--critico' : ''}${tab === 'criticos' ? ' sv-dash-card--on' : ''}`}
          onClick={() => setTab('criticos')}
          disabled={criticos.length === 0}
        >
          <div className="sv-dash-num">{criticos.length}</div>
          <div className="sv-dash-lbl">Críticos</div>
        </button>
        <button
          type="button"
          className={`sv-dash-card sv-dash-card--link${cerrados.length === 0 ? ' sv-dash-card--off' : ''}${tab === 'cerrados' ? ' sv-dash-card--on' : ''}`}
          onClick={() => setTab('cerrados')}
          disabled={cerrados.length === 0}
        >
          <div className="sv-dash-num">{cerrados.length}</div>
          <div className="sv-dash-lbl">Cerrados {cerrados.length > 0 && '→'}</div>
        </button>
      </div>

      {/* Distribución del trabajo: por estado (activos) y por partida (todos).
          Vista panorámica que reemplaza al módulo Dashboard separado. */}
      {(porEstado.length > 0 || porPartida.length > 0) && (
        <div className="sv-resumen-grid">
          {porEstado.length > 0 && (
            <div className="sv-resumen-card">
              <div className="sv-resumen-titulo">📊 Mis casos por estado</div>
              <div className="sv-resumen-barras">
                {porEstado.map(([estado, n]) => (
                  <BarraHorizontal
                    key={estado}
                    label={estado}
                    value={n}
                    max={maxEstado}
                    color={ESTADO_COLOR[estado] || 'var(--vera-orange)'}
                  />
                ))}
              </div>
            </div>
          )}
          {porPartida.length > 0 && (
            <div className="sv-resumen-card">
              <div className="sv-resumen-titulo">🏗 Distribución por partida</div>
              <div className="sv-resumen-barras">
                {porPartida.map(([partida, n]) => (
                  <BarraHorizontal
                    key={partida}
                    label={partida}
                    value={n}
                    max={maxPartida}
                    icon={PARTIDA_ICON[partida]}
                    color="var(--vera-orange)"
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Toolbar — los filtros viven en las cards de arriba; aquí solo
          quedan búsqueda + refresh. */}
      <div className="sv-casos-toolbar">
        <label className="sv-search">
          <span style={{ color: 'var(--ink-400)', fontSize: 13 }}>⌕</span>
          <input
            type="text"
            placeholder="Buscar por título, vivienda, propietario…"
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
          />
        </label>

        <button type="button" className="sv-btn-refresh" onClick={cargar} title="Actualizar">↺</button>
      </div>

      {/* Lista */}
      {filtrados.length === 0 ? (
        <div className="sv-empty-state">
          <div className="sv-empty-icon">📋</div>
          <div className="sv-empty-title">
            {casos.length === 0 ? 'Sin casos asignados' : 'Sin resultados'}
          </div>
          <div className="sv-empty-sub">
            {casos.length === 0
              ? 'Los casos que se te asignen aparecerán aquí.'
              : 'Ajusta los filtros para ver más resultados.'}
          </div>
        </div>
      ) : (
        <div className="sv-casos-list">
          {filtrados.map(c => (
            <CasoCard
              key={c.id}
              caso={c}
              isOpen={expandido === c.id}
              onToggle={() => toggle(c.id)}
              supervisorId={ejecutivo?.id}
              supervisorNombre={ejecutivo?.nombre}
              onAsignado={handleAsignado}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Sprint 15.13: muestra los documentos técnicos del proyecto que aplican
 * a la partida del caso, para que el supervisor (o el maestro asignado)
 * pueda revisarlos antes de ir a terreno. Lee desde documentos_cliente
 * directo (la RLS deja al ejecutivo ver solo los de su inmobiliaria).
 */
const _DOCTEC_LABEL = {
  tecnico_planos_viviendas:   { icono: '📐', label: 'Planos de la vivienda' },
  tecnico_planos_condominio:  { icono: '🗺️', label: 'Planos del condominio' },
  tecnico_plan_emergencia:    { icono: '🚨', label: 'Plan de emergencia' },
  tecnico_eett:               { icono: '📋', label: 'Especificaciones técnicas (EETT)' },
  tecnico_red_gas:            { icono: '🔥', label: 'Red de gas' },
  tecnico_sala_bombas:        { icono: '⚙️', label: 'Sala de bombas' },
  tecnico_otros:              { icono: '📎', label: 'Otro documento técnico' },
};

function DocsTecnicosCasoStaff({ caso }) {
  const [docs, setDocs]       = useState(null);
  const [opening, setOpening] = useState(null);
  const [error, setError]     = useState(null);

  useEffect(() => {
    if (!caso?.partida) { setDocs([]); return; }
    let cancelado = false;
    (async () => {
      try {
        // Resolvemos inmobiliaria_id vía la vivienda del caso. Si no
        // viene en el objeto, hacemos un lookup mínimo.
        let inmId = caso?.vivienda?.inmobiliaria_id;
        if (!inmId && caso?.vivienda_id) {
          const { data: v } = await supabase
            .from('viviendas').select('inmobiliaria_id')
            .eq('id', caso.vivienda_id).maybeSingle();
          inmId = v?.inmobiliaria_id;
        }
        if (!inmId) { if (!cancelado) setDocs([]); return; }

        const { data, error: err } = await supabase
          .from('documentos_cliente')
          .select('id, tipo, nombre_archivo, storage_path, tamano_bytes, subido_at, verificado_vera_at, verificado_cliente_at')
          .eq('inmobiliaria_id', inmId)
          .like('tipo', 'tecnico_%')
          .not('verificado_vera_at', 'is', null)
          .order('subido_at', { ascending: false });
        if (err) throw err;
        if (cancelado) return;
        const filtrados = filtrarDocsPorPartida(data || [], caso.partida, caso.prioridad);
        setDocs(filtrados);
      } catch (e) {
        if (!cancelado) { setError(e.message); setDocs([]); }
      }
    })();
    return () => { cancelado = true; };
  }, [caso?.partida, caso?.prioridad, caso?.vivienda_id, caso?.vivienda?.inmobiliaria_id]);

  if (!docs || docs.length === 0) return null;

  async function abrir(d) {
    if (opening) return;
    setOpening(d.id);
    try {
      const { data: signed, error: err } = await supabase
        .storage.from('cliente-documentos')
        .createSignedUrl(d.storage_path, 300);
      if (err) throw err;
      window.open(signed.signedUrl, '_blank', 'noopener');
    } catch (e) {
      alert('No se pudo abrir: ' + e.message);
    } finally {
      setOpening(null);
    }
  }

  return (
    <div className="sv-det-bloque sv-doctec-bloque">
      <div className="sv-det-label">📁 Documentos del proyecto · partida {caso.partida}</div>
      <p className="sv-doctec-sub">
        Planos y especificaciones técnicas vinculadas a la partida del caso.
        Útil antes de coordinar la visita o emitir la OT.
      </p>
      {error && <div className="sv-doctec-error">⚠ {error}</div>}
      <ul className="sv-doctec-list">
        {docs.map(d => {
          const info = _DOCTEC_LABEL[d.tipo] || _DOCTEC_LABEL.tecnico_otros;
          return (
            <li key={d.id}>
              <button
                type="button"
                className="sv-doctec-item"
                onClick={() => abrir(d)}
                disabled={opening === d.id}
              >
                <span className="sv-doctec-icono">{info.icono}</span>
                <span className="sv-doctec-text">
                  <span className="sv-doctec-titulo">{info.label}</span>
                  <span className="sv-doctec-sub-name">{d.nombre_archivo}</span>
                </span>
                <span className="sv-doctec-cta">
                  {opening === d.id ? '…' : 'Abrir →'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
