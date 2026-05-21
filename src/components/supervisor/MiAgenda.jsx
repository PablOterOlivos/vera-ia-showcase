import React, { useState, useEffect, useCallback, useMemo, lazy, Suspense } from 'react';
import { supabase } from '../../lib/supabase';
import './MiAgenda.css';

const ChecklistInspeccion = lazy(() => import('../ChecklistInspeccion'));

/* ── Helpers de fecha ────────────────────────────────────────────────────── */
function startOfDay(d) { const r = new Date(d); r.setHours(0,0,0,0); return r; }
function endOfDay(d)   { const r = new Date(d); r.setHours(23,59,59,999); return r; }
function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
function isSameDay(a, b) {
  return startOfDay(a).getTime() === startOfDay(b).getTime();
}
function getMondayOfWeek(d) {
  const r = new Date(d);
  const day = r.getDay();
  r.setDate(r.getDate() - (day === 0 ? 6 : day - 1));
  r.setHours(0,0,0,0);
  return r;
}
function getFirstOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
function getDaysInMonth(d)   { return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); }

// ── Disparo de notificación de visita reprogramada (B3.3.b.ii) ──────────────
// Pegada al endpoint dispatcher en /api/cotizacion-notify (modo dispatcher).
// Best-effort: cualquier fallo se loguea pero no propaga (la BD ya tiene la
// nueva fecha al llegar aquí).
async function dispararNotifVisita(casoId, fechaISO, nombreSupervisor) {
  try {
    const { data: caso } = await supabase
      .from('casos_postventa')
      .select(`
        folio,
        propietario:propietarios(nombre_completo, email),
        vivienda:viviendas(inmobiliaria_id)
      `)
      .eq('id', casoId)
      .single();

    if (!caso?.propietario?.email)        return; // sin email, no hay nada que mandar
    if (!caso?.vivienda?.inmobiliaria_id) return; // sin tenant, no podemos resolver config

    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) return;

    const fechaFmt = new Date(fechaISO).toLocaleString('es-CL', {
      dateStyle: 'long', timeStyle: 'short',
    });

    await fetch('/api/cotizacion-notify', {
      method:  'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tipo_key:           'visita_programada',
        inmobiliaria_id:    caso.vivienda.inmobiliaria_id,
        destinatario_email: caso.propietario.email,
        caso_id:            casoId,
        vars: {
          nombre_cliente:    caso.propietario.nombre_completo || 'estimado/a',
          folio:             caso.folio,
          fecha_visita:      fechaFmt,
          nombre_supervisor: nombreSupervisor || 'el equipo técnico',
        },
      }),
    });
  } catch (e) {
    console.warn('[notif visita_programada]', e?.message || e);
  }
}

function formatHora(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
}
function formatDiaCorto(d) {
  return d.toLocaleDateString('es-CL', { weekday: 'short' });
}
function formatDiaLargo(d) {
  return d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
function formatSemana(lunes) {
  const domingo = addDays(lunes, 6);
  const l = lunes.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' });
  const s = domingo.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
  return `${l} – ${s}`;
}
function formatMesLargo(d) {
  return d.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
}
function esHoy(d) { return isSameDay(d, new Date()); }

const ESTADO_CLS = {
  'Confirmado': 'sv-vbadge--confirmado',
  'Pendiente':  'sv-vbadge--pendiente',
  'Reservado':  'sv-vbadge--pendiente',
  'En curso':   'sv-vbadge--encurso',
  'Realizada':  'sv-vbadge--realizada',
  'Realizado':  'sv-vbadge--realizada',
  'Cancelada':  'sv-vbadge--cancelada',
  'Cancelado':  'sv-vbadge--cancelada',
  'Disponible': 'sv-vbadge--pendiente',
};

const ESTADO_COLOR = {
  'Confirmado': 'var(--sev-ok)',
  'Pendiente':  'var(--sev-medio)',
  'Reservado':  'var(--sev-medio)',
  'En curso':   '#16a34a',
  'Realizada':  'var(--sev-ok)',
  'Realizado':  'var(--sev-ok)',
  'Cancelada':  'var(--sev-critico)',
  'Cancelado':  'var(--sev-critico)',
  'Disponible': 'var(--ink-300)',
};

const ESP_ICON = {
  'General': '🔧', 'Electricidad': '⚡', 'Gasfitería': '🚿', 'Pintura': '🖌',
  'Carpintería': '🪵', 'Albañilería': '🧱', 'Climatización': '❄️',
  'Impermeabilización': '💧', 'Vidriería': '🪟', 'Jardinería': '🌿',
};

/* ── Asignar trabajador ──────────────────────────────────────────────────── */
function AsignarTrabajador({ visita, supervisorId, onAsignado }) {
  const [trabajadores, setTrabajadores] = useState([]);
  const [seleccion,    setSeleccion]    = useState(visita.trabajador_id ?? '');
  const [guardando,    setGuardando]    = useState(false);
  const pasada = new Date(visita.fecha_visita) < startOfDay(new Date()) &&
                 !esHoy(new Date(visita.fecha_visita));

  useEffect(() => {
    if (!supervisorId) return;
    supabase.from('trabajadores')
      .select('id, nombre, especialidad, activo')
      .eq('supervisor_id', supervisorId).eq('activo', true).order('nombre')
      .then(({ data }) => setTrabajadores(data ?? []));
  }, [supervisorId]);

  async function guardar() {
    setGuardando(true);
    await supabase.from('agenda_supervisores')
      .update({ trabajador_id: seleccion || null }).eq('id', visita.id);
    setGuardando(false);
    const trab = trabajadores.find(t => t.id === seleccion) ?? null;
    onAsignado(visita.id, seleccion || null, trab);
  }

  const cambio = seleccion !== (visita.trabajador_id ?? '');

  return (
    <div className="sv-agn-asignar">
      <span className="sv-vdet-key">👷 Trabajador asignado</span>
      {visita.trabajador && (
        <div className="sv-agn-trab-actual">
          <span>{ESP_ICON[visita.trabajador.especialidad] ?? '🔧'}</span>
          <span className="sv-agn-trab-nombre">{visita.trabajador.nombre}</span>
          <span className="sv-agn-trab-esp">{visita.trabajador.especialidad}</span>
          {visita.trabajador.telefono && (
            <a href={`tel:${visita.trabajador.telefono}`} className="sv-vdet-link sv-agn-trab-tel">
              📞 {visita.trabajador.telefono}
            </a>
          )}
        </div>
      )}
      {!pasada && (
        <div className="sv-agn-asignar-row">
          <select
            className="sv-asignar-select"
            value={seleccion}
            onChange={e => setSeleccion(e.target.value)}
            disabled={guardando || !trabajadores.length}
          >
            <option value="">— Sin asignar —</option>
            {trabajadores.map(t => (
              <option key={t.id} value={t.id}>
                {ESP_ICON[t.especialidad] ?? '🔧'} {t.nombre} · {t.especialidad}
              </option>
            ))}
          </select>
          {cambio && (
            <button type="button" className="sv-asignar-btn" onClick={guardar} disabled={guardando}>
              {guardando ? '…' : 'Guardar'}
            </button>
          )}
        </div>
      )}
      {!trabajadores.length && !pasada && (
        <p className="sv-agn-trab-sin">
          Sin trabajadores activos. <span style={{color:'var(--vera-orange)'}}>Agrégalos en Mi Equipo.</span>
        </p>
      )}
    </div>
  );
}

/* ── Tarjeta de visita expandible ───────────────────────────────────────── */
function VisitaCard({ visita, isOpen, onToggle, supervisorId, onAsignado, compact, onInspeccion, onIniciarVisita, onReprogramar }) {
  const [iniciando, setIniciando] = useState(false);
  const [showRepro, setShowRepro] = useState(false);
  const [nuevaFecha, setNuevaFecha] = useState('');
  const [motivoRepro, setMotivoRepro] = useState('Cliente canceló');
  const [reprogramando, setReprogramando] = useState(false);
  const [errorRepro, setErrorRepro] = useState(null);
  const p       = visita.propietario;
  const trab    = visita.trabajador;
  const estaCls = ESTADO_CLS[visita.estado] || 'sv-vbadge--pendiente';

  async function handleReprogramarClick() {
    if (!nuevaFecha) { setErrorRepro('Selecciona la nueva fecha y hora'); return; }
    setReprogramando(true);
    setErrorRepro(null);
    try {
      await onReprogramar?.(visita.id, visita.caso_id ?? null, new Date(nuevaFecha).toISOString(), motivoRepro);
      setShowRepro(false);
      setNuevaFecha('');
    } catch (e) {
      setErrorRepro(e?.message || 'No se pudo reprogramar');
    } finally {
      setReprogramando(false);
    }
  }

  // Mostrar botón solo para visitas Confirmadas de hoy (±4 h antes también)
  const esHoyOCerca = (() => {
    const fv  = new Date(visita.fecha_visita);
    const now = new Date();
    const diffH = (fv - now) / 3_600_000;
    return diffH <= 4 && diffH > -12; // desde 4h antes hasta 12h después
  })();
  const puedeIniciar = visita.estado === 'Confirmado' && esHoyOCerca;
  const enCurso      = visita.estado === 'En curso';

  async function handleIniciar(e) {
    e.stopPropagation();
    setIniciando(true);
    await onIniciarVisita?.(visita.id, visita.caso_id ?? null);
    setIniciando(false);
  }

  if (compact) {
    return (
      <div
        className={`sv-vcmp${isOpen ? ' open' : ''}`}
        style={{ borderLeftColor: ESTADO_COLOR[visita.estado] ?? 'var(--border-200)' }}
        onClick={onToggle}
      >
        <div className="sv-vcmp-hora">{formatHora(visita.fecha_visita)}</div>
        <div className="sv-vcmp-body">
          <span className="sv-vcmp-titulo">{visita.titulo || 'Visita'}</span>
          {trab && <span className="sv-vcmp-trab">{ESP_ICON[trab.especialidad] ?? '🔧'} {trab.nombre}</span>}
        </div>
        <span className={`sv-vbadge-sm ${estaCls}`}>{visita.estado}</span>
      </div>
    );
  }

  return (
    <div className={`sv-visita-card${isOpen ? ' open' : ''}`}>
      <button type="button" className="sv-visita-main" onClick={onToggle}>
        <div className="sv-visita-tiempo">
          <span className="sv-visita-hora">{formatHora(visita.fecha_visita)}</span>
          {visita.duracion_hrs && <span className="sv-visita-dur">{visita.duracion_hrs}h</span>}
        </div>
        <div className="sv-visita-body">
          <div className="sv-visita-titulo">{visita.titulo || 'Visita técnica'}</div>
          {visita.tipo_visita && <div className="sv-visita-tipo">{visita.tipo_visita}</div>}
          {visita.direccion && <div className="sv-visita-dir">📍 {visita.direccion}</div>}
          {trab && (
            <div className="sv-visita-trab-chip">
              {ESP_ICON[trab.especialidad] ?? '🔧'} {trab.nombre}
            </div>
          )}
        </div>
        <div className="sv-visita-right">
          <span className={`sv-vbadge ${estaCls}`}>{visita.estado || 'Pendiente'}</span>
          <span className="sv-chevron">{isOpen ? '▲' : '▼'}</span>
        </div>
      </button>

      {isOpen && (
        <div className="sv-visita-detalle">
          {p?.nombre_completo && (
            <div className="sv-vdet-row"><span className="sv-vdet-key">👤 Propietario</span>
              <span className="sv-vdet-val">{p.nombre_completo}</span></div>
          )}
          {p?.telefono && (
            <div className="sv-vdet-row"><span className="sv-vdet-key">📞 Teléfono</span>
              <a href={`tel:${p.telefono}`} className="sv-vdet-link">{p.telefono}</a></div>
          )}
          {p?.email && (
            <div className="sv-vdet-row"><span className="sv-vdet-key">✉ Email</span>
              <a href={`mailto:${p.email}`} className="sv-vdet-link">{p.email}</a></div>
          )}
          {visita.confirmado_propietario !== null && visita.confirmado_propietario !== undefined && (
            <div className="sv-vdet-row"><span className="sv-vdet-key">✔ Confirmado</span>
              <span className={`sv-vdet-val ${visita.confirmado_propietario ? 'sv-ok' : 'sv-pending'}`}>
                {visita.confirmado_propietario ? 'Sí, confirmado' : 'Pendiente confirmación'}
              </span></div>
          )}
          {visita.notas && (
            <div className="sv-vdet-notas"><span className="sv-vdet-key">📝 Notas</span>
              <p className="sv-vdet-notas-text">{visita.notas}</p></div>
          )}
          {supervisorId && (
            <AsignarTrabajador visita={visita} supervisorId={supervisorId} onAsignado={onAsignado} />
          )}

          {/* Botón Check-in / Iniciar visita */}
          {puedeIniciar && onIniciarVisita && (
            <button
              type="button"
              className="sv-btn-checkin"
              onClick={handleIniciar}
              disabled={iniciando}
            >
              <span className="sv-btn-checkin-icon">{iniciando ? '⏳' : '🚀'}</span>
              <span>{iniciando ? 'Iniciando…' : 'Iniciar visita'}</span>
              <span className="sv-btn-insp-arrow">→</span>
            </button>
          )}
          {enCurso && (
            <div className="sv-checkin-activo">
              <span>🟢</span>
              <span>Visita en curso</span>
              {visita.inicio_real && (
                <span className="sv-checkin-hora">
                  desde {new Date(visita.inicio_real).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </div>
          )}

          {/* Botón Inspección Técnica */}
          {visita.caso_id && onInspeccion && (
            <button
              type="button"
              className="sv-btn-inspeccion"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onInspeccion(visita.caso_id);
              }}
            >
              <span className="sv-btn-insp-icon">🔬</span>
              <span>Inspección técnica</span>
              <span className="sv-btn-insp-arrow">→</span>
            </button>
          )}

          {/* Botón Reprogramar (solo visitas no iniciadas) */}
          {onReprogramar && visita.estado !== 'En curso' && visita.estado !== 'Completada' && (
            <button
              type="button"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setShowRepro(true); }}
              style={{
                width: '100%', padding: '8px 12px', marginTop: 8,
                border: '0.5px solid var(--border-200)', borderRadius: 6,
                background: 'transparent', color: 'var(--ink-500)', fontSize: 12,
                cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
                display: 'flex', alignItems: 'center', gap: 6,
              }}
            >
              🔄 Reprogramar visita
            </button>
          )}
        </div>
      )}

      {/* Modal Reprogramar */}
      {showRepro && (
        <div
          onClick={(e) => { e.stopPropagation(); if (!reprogramando) setShowRepro(false); }}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 9999, padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--bg-card)', borderRadius: 12, padding: 22,
              width: '100%', maxWidth: 420, border: '0.5px solid var(--border-200)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 17, color: 'var(--text-strong)' }}>
                🔄 Reprogramar visita
              </h2>
              <button type="button" onClick={() => setShowRepro(false)} disabled={reprogramando}
                style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--ink-400)' }}>✕</button>
            </div>
            <p style={{ fontSize: 12, color: 'var(--ink-500)', marginBottom: 14, lineHeight: 1.5 }}>
              Cambia la fecha y hora de esta visita. La visita anterior queda sobrescrita y vuelve al estado <b>Reservado</b>.
            </p>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--ink-500)', marginBottom: 6 }}>
              Nueva fecha y hora *
            </label>
            <input
              type="datetime-local"
              value={nuevaFecha}
              onChange={e => setNuevaFecha(e.target.value)}
              style={{
                width: '100%', padding: '9px 11px', marginBottom: 12,
                border: '0.5px solid var(--border-200)', borderRadius: 6,
                background: 'var(--bg-app)', color: 'var(--text-strong)', fontSize: 14,
                fontFamily: 'inherit', boxSizing: 'border-box',
              }}
            />
            <label style={{ display: 'block', fontSize: 12, color: 'var(--ink-500)', marginBottom: 6 }}>
              Motivo
            </label>
            <select
              value={motivoRepro}
              onChange={e => setMotivoRepro(e.target.value)}
              style={{
                width: '100%', padding: '9px 11px', marginBottom: 12,
                border: '0.5px solid var(--border-200)', borderRadius: 6,
                background: 'var(--bg-app)', color: 'var(--text-strong)', fontSize: 14,
                fontFamily: 'inherit', boxSizing: 'border-box',
              }}
            >
              <option>Cliente canceló</option>
              <option>Cliente solicitó cambio de fecha</option>
              <option>Imprevisto del supervisor</option>
              <option>Condiciones climáticas</option>
              <option>Otro</option>
            </select>
            {errorRepro && (
              <div style={{
                padding: '8px 12px', background: 'var(--sev-critico-bg)', color: 'var(--sev-critico)',
                borderRadius: 6, fontSize: 12, marginBottom: 10,
              }}>{errorRepro}</div>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setShowRepro(false)} disabled={reprogramando}
                style={{
                  padding: '8px 14px', border: '0.5px solid var(--border-200)',
                  borderRadius: 6, background: 'transparent', color: 'var(--ink-400)',
                  fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
                }}>Cancelar</button>
              <button type="button" onClick={handleReprogramarClick} disabled={reprogramando || !nuevaFecha}
                style={{
                  padding: '8px 14px', border: 'none', borderRadius: 6,
                  background: 'var(--accent)', color: 'white', fontSize: 13,
                  cursor: reprogramando ? 'wait' : 'pointer', fontFamily: 'inherit',
                  opacity: (reprogramando || !nuevaFecha) ? 0.6 : 1,
                }}>
                {reprogramando ? 'Guardando…' : 'Reprogramar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Vista Diaria ───────────────────────────────────────────────────────── */
function VistaDia({ visitas, fecha, supervisorId, expandida, onToggle, onAsignado, onInspeccion, onIniciarVisita, onReprogramar }) {
  const del = useMemo(() =>
    visitas.filter(v => isSameDay(new Date(v.fecha_visita), fecha))
           .sort((a, b) => new Date(a.fecha_visita) - new Date(b.fecha_visita))
  , [visitas, fecha]);

  return (
    <div className="sv-vista-dia">
      <div className="sv-vista-title">{formatDiaLargo(fecha)}</div>
      {del.length === 0 ? (
        <div className="sv-agenda-empty">
          <span>📅</span>
          <p>Sin visitas para este día</p>
        </div>
      ) : (
        <div className="sv-visitas-list">
          {del.map(v => (
            <VisitaCard
              key={v.id} visita={v}
              isOpen={expandida === v.id} onToggle={() => onToggle(v.id)}
              supervisorId={supervisorId} onAsignado={onAsignado}
              onInspeccion={onInspeccion} onIniciarVisita={onIniciarVisita} onReprogramar={onReprogramar}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Vista Semanal ──────────────────────────────────────────────────────── */
function VistaSemana({ visitas, lunes, supervisorId, expandida, onToggle, onAsignado, onInspeccion, onIniciarVisita, onReprogramar }) {
  const dias = Array.from({ length: 7 }, (_, i) => addDays(lunes, i));

  return (
    <div className="sv-vista-semana">
      {dias.map((dia, i) => {
        const del = visitas
          .filter(v => isSameDay(new Date(v.fecha_visita), dia))
          .sort((a, b) => new Date(a.fecha_visita) - new Date(b.fecha_visita));
        const hoy = esHoy(dia);

        return (
          <div key={i} className={`sv-week-col${hoy ? ' today' : ''}`}>
            <div className="sv-week-col-header">
              <span className="sv-week-dayname">{formatDiaCorto(dia)}</span>
              <span className={`sv-week-daynum${hoy ? ' today' : ''}`}>{dia.getDate()}</span>
            </div>
            <div className="sv-week-events">
              {del.length === 0 ? (
                <div className="sv-week-empty">—</div>
              ) : (
                del.map(v => (
                  <VisitaCard
                    key={v.id} visita={v} compact
                    isOpen={expandida === v.id} onToggle={() => onToggle(v.id)}
                    supervisorId={supervisorId} onAsignado={onAsignado}
                    onInspeccion={onInspeccion} onIniciarVisita={onIniciarVisita} onReprogramar={onReprogramar}
                  />
                ))
              )}
            </div>
          </div>
        );
      })}

      {/* Panel de detalle expandido fuera del grid */}
      {expandida && (() => {
        const v = visitas.find(x => x.id === expandida);
        if (!v) return null;
        return (
          <div className="sv-week-detail-panel">
            <VisitaCard
              visita={v} isOpen={true} onToggle={() => onToggle(v.id)}
              supervisorId={supervisorId} onAsignado={onAsignado}
              onInspeccion={onInspeccion} onIniciarVisita={onIniciarVisita} onReprogramar={onReprogramar}
            />
          </div>
        );
      })()}
    </div>
  );
}

/* ── Vista Mensual ──────────────────────────────────────────────────────── */
function VistaMes({ visitas, mes, onSelectDia }) {
  const primerDia = getFirstOfMonth(mes);
  const totalDias = getDaysInMonth(mes);
  // Día de la semana del primer día (0=Dom → convertir a lunes primero)
  const offsetInicio = (primerDia.getDay() + 6) % 7; // 0=lun, 6=dom

  const celdas = [];
  for (let i = 0; i < offsetInicio; i++) celdas.push(null);
  for (let d = 1; d <= totalDias; d++) celdas.push(new Date(mes.getFullYear(), mes.getMonth(), d));

  const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

  return (
    <div className="sv-vista-mes">
      <div className="sv-cal-header">
        {DIAS_SEMANA.map(d => <span key={d} className="sv-cal-dayname">{d}</span>)}
      </div>
      <div className="sv-cal-grid">
        {celdas.map((dia, i) => {
          if (!dia) return <div key={`e-${i}`} className="sv-cal-day empty" />;
          const del = visitas.filter(v => isSameDay(new Date(v.fecha_visita), dia));
          const hoy = esHoy(dia);
          return (
            <div
              key={dia.getDate()}
              className={`sv-cal-day${hoy ? ' today' : ''}${del.length ? ' has-events' : ''}`}
              onClick={() => del.length && onSelectDia(dia)}
            >
              <span className={`sv-cal-num${hoy ? ' today' : ''}`}>{dia.getDate()}</span>
              <div className="sv-cal-dots">
                {del.slice(0, 3).map((v, j) => (
                  <span key={j} className="sv-cal-dot"
                    style={{ background: ESTADO_COLOR[v.estado] ?? 'var(--vera-orange)' }}
                    title={v.titulo}
                  />
                ))}
                {del.length > 3 && <span className="sv-cal-more">+{del.length - 3}</span>}
              </div>
              {del.length > 0 && (
                <div className="sv-cal-events-mini">
                  {del.slice(0, 2).map((v, j) => (
                    <div key={j} className="sv-cal-ev-mini"
                      style={{ borderLeftColor: ESTADO_COLOR[v.estado] ?? 'var(--vera-orange)' }}>
                      <span className="sv-cal-ev-hora">{formatHora(v.fecha_visita)}</span>
                      <span className="sv-cal-ev-tit">{v.titulo}</span>
                    </div>
                  ))}
                  {del.length > 2 && (
                    <div className="sv-cal-ev-mini sv-cal-ev-more">+{del.length - 2} más</div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── Componente principal ────────────────────────────────────────────────── */
export default function MiAgenda({ ejecutivo }) {
  const [visitas,         setVisitas]         = useState([]);
  const [loading,         setLoading]         = useState(true);
  const [error,           setError]           = useState(null);
  const [vista,           setVista]           = useState('dia'); // dia | semana | mes
  const [fechaRef,        setFechaRef]        = useState(new Date());
  const [expandida,       setExpandida]       = useState(null);
  const [checklistCasoId, setChecklistCasoId] = useState(null);

  const cargar = useCallback(async () => {
    if (!ejecutivo?.nombre) return;
    setLoading(true); setError(null);
    try {
      const { data, error } = await supabase
        .from('agenda_supervisores')
        .select(`*, caso_id, propietario:propietarios(nombre_completo, telefono, email),
                    trabajador:trabajadores(id, nombre, especialidad, telefono)`)
        .eq('supervisor', ejecutivo.nombre)
        .order('fecha_visita', { ascending: true });
      if (error) throw error;
      setVisitas(data || []);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [ejecutivo?.nombre]);

  useEffect(() => { cargar(); }, [cargar]);

  const handleAsignado = (id, trabId, trab) => {
    setVisitas(prev => prev.map(v =>
      v.id === id ? { ...v, trabajador_id: trabId, trabajador: trab } : v
    ));
  };

  const handleReprogramar = async (visitaId, casoId, nuevaFechaISO, motivo) => {
    // 1. Actualizar agenda_supervisores con la nueva fecha
    const { error: errAgenda } = await supabase
      .from('agenda_supervisores')
      .update({
        fecha_visita: nuevaFechaISO,
        estado:       'Reservado',
        notas:        motivo || null,
      })
      .eq('id', visitaId);
    if (errAgenda) throw new Error(errAgenda.message);

    // 2. Actualizar fecha_visita_tecnica del caso (best-effort)
    if (casoId) {
      await supabase.from('casos_postventa')
        .update({ fecha_visita_tecnica: nuevaFechaISO })
        .eq('id', casoId);

      // 3. Notificar al propietario que la visita fue reprogramada
      // (B3.3.b.ii — best-effort, cualquier fallo solo loguea).
      dispararNotifVisita(casoId, nuevaFechaISO, ejecutivo?.nombre);
    }

    // 4. Refrescar la lista para que se reordene
    await cargar();
  };

  const handleIniciarVisita = async (visitaId, casoId) => {
    const ahora = new Date().toISOString();

    // 1. Actualizar agenda_supervisores → En curso
    const { error: errAgenda } = await supabase
      .from('agenda_supervisores')
      .update({ estado: 'En curso', inicio_real: ahora })
      .eq('id', visitaId);

    if (errAgenda) {
      // inicio_real puede no existir — intentar solo con estado
      await supabase.from('agenda_supervisores')
        .update({ estado: 'En curso' }).eq('id', visitaId);
    }

    // 2. Actualizar caso → visita_en_curso (si hay caso_id)
    if (casoId) {
      await supabase.from('casos_postventa')
        .update({ estado: 'visita_en_curso', fecha_inicio_visita: ahora })
        .eq('id', casoId)
        .then(({ error }) => {
          if (error) {
            // fecha_inicio_visita puede no existir — intentar solo estado
            supabase.from('casos_postventa')
              .update({ estado: 'visita_en_curso' }).eq('id', casoId);
          }
        });
    }

    // 3. Actualizar estado local
    setVisitas(prev => prev.map(v =>
      v.id === visitaId
        ? { ...v, estado: 'En curso', inicio_real: ahora }
        : v
    ));
  };

  const toggle = (id) => setExpandida(p => p === id ? null : id);

  // Navegación según vista
  function navAnterior() {
    setExpandida(null);
    if (vista === 'dia')    setFechaRef(d => addDays(d, -1));
    if (vista === 'semana') setFechaRef(d => addDays(d, -7));
    if (vista === 'mes')    setFechaRef(d => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  }
  function navSiguiente() {
    setExpandida(null);
    if (vista === 'dia')    setFechaRef(d => addDays(d, 1));
    if (vista === 'semana') setFechaRef(d => addDays(d, 7));
    if (vista === 'mes')    setFechaRef(d => new Date(d.getFullYear(), d.getMonth() + 1, 1));
  }
  function irHoy() { setFechaRef(new Date()); setExpandida(null); }
  function cambiarVista(v) { setVista(v); setExpandida(null); }

  // Título de la barra de navegación
  const tituloNav = useMemo(() => {
    if (vista === 'dia')    return formatDiaLargo(fechaRef);
    if (vista === 'semana') return `Semana del ${formatSemana(getMondayOfWeek(fechaRef))}`;
    return formatMesLargo(fechaRef);
  }, [vista, fechaRef]);

  // KPIs globales
  const hoy    = useMemo(() => visitas.filter(v => isSameDay(new Date(v.fecha_visita), new Date())), [visitas]);
  const futuras = useMemo(() => visitas.filter(v => new Date(v.fecha_visita) > endOfDay(new Date())), [visitas]);
  const realizadas = useMemo(() => visitas.filter(v => v.estado === 'Realizada' || v.estado === 'Realizado'), [visitas]);
  const conTrab = useMemo(() => visitas.filter(v => v.trabajador_id), [visitas]);

  if (loading) return <div className="sv-loading">Cargando agenda…</div>;
  if (error)   return <div className="sv-error">⚠ {error} <button type="button" onClick={cargar} style={{marginLeft:8,cursor:'pointer'}}>Reintentar</button></div>;

  /* ── Overlay de inspección técnica ── */
  if (checklistCasoId) {
    return (
      <div className="sv-checklist-overlay">
        <Suspense fallback={<div className="sv-loading">Cargando inspección…</div>}>
          <ChecklistInspeccion
            casoId={checklistCasoId}
            onClose={() => setChecklistCasoId(null)}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="sv-agenda">
      {/* KPIs */}
      <div className="sv-agenda-kpis">
        <div className="sv-akpi">
          <span className="sv-akpi-val">{hoy.length}</span>
          <span className="sv-akpi-label">Hoy</span>
        </div>
        <div className="sv-akpi">
          <span className="sv-akpi-val">{futuras.length}</span>
          <span className="sv-akpi-label">Próximas</span>
        </div>
        <div className="sv-akpi sv-akpi--ok">
          <span className="sv-akpi-val">{realizadas.length}</span>
          <span className="sv-akpi-label">Realizadas</span>
        </div>
        <div className="sv-akpi">
          <span className="sv-akpi-val">{conTrab.length}</span>
          <span className="sv-akpi-label">Con trabajador</span>
        </div>
      </div>

      {/* Barra de navegación */}
      <div className="sv-agenda-nav">
        <div className="sv-anav-left">
          <button type="button" className="sv-anav-btn" onClick={navAnterior}>‹</button>
          <button type="button" className="sv-anav-btn" onClick={navSiguiente}>›</button>
          <button type="button" className="sv-anav-hoy" onClick={irHoy}>Hoy</button>
          <span className="sv-anav-titulo">{tituloNav}</span>
        </div>
        <div className="sv-anav-vistas">
          {[['dia','Día'], ['semana','Semana'], ['mes','Mes']].map(([v, l]) => (
            <button
              key={v}
              className={`sv-anav-vista-btn${vista === v ? ' active' : ''}`}
              onClick={() => cambiarVista(v)}
            >{l}</button>
          ))}
        </div>
        <button type="button" className="sv-btn-refresh" onClick={cargar} title="Actualizar">↺</button>
      </div>

      {/* Vistas */}
      {vista === 'dia' && (
        <VistaDia
          visitas={visitas} fecha={fechaRef}
          supervisorId={ejecutivo?.id} expandida={expandida}
          onToggle={toggle} onAsignado={handleAsignado}
          onInspeccion={setChecklistCasoId}
          onIniciarVisita={handleIniciarVisita}
          onReprogramar={handleReprogramar}
        />
      )}
      {vista === 'semana' && (
        <VistaSemana
          visitas={visitas} lunes={getMondayOfWeek(fechaRef)}
          supervisorId={ejecutivo?.id} expandida={expandida}
          onToggle={toggle} onAsignado={handleAsignado}
          onInspeccion={setChecklistCasoId}
          onIniciarVisita={handleIniciarVisita}
          onReprogramar={handleReprogramar}
        />
      )}
      {vista === 'mes' && (
        <VistaMes
          visitas={visitas} mes={fechaRef}
          onSelectDia={dia => { setFechaRef(dia); cambiarVista('dia'); }}
        />
      )}
    </div>
  );
}
