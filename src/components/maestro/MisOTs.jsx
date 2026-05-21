import React, { useState, useEffect, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { supabase } from '../../lib/supabase';
import ChatOT from '../shared/ChatOT';
import './MisOTs.css';

// Origin canónico del portal del cliente. NO usar window.location.origin —
// el portal del maestro puede estar en www.ia-vera.com y el portal del
// cliente vive en ia-vera.com (sin www): localStorage no se comparte entre
// subdominios, así que el QR debe apuntar siempre al dominio canónico.
const ORIGIN = 'https://ia-vera.com';

const ESTADOS_ACTIVOS   = ['OT emitida', 'En ejecución', 'Reparación en ejecución', 'QC rechazado'];
const ESTADOS_HISTORIAL = ['QC pendiente', 'Entrega pendiente', 'Resuelta', 'Cerrada', 'Evaluación', 'En revisión'];

function formatFecha(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: '2-digit' });
}

const ESTADO_CLS = {
  'OT emitida':              'mot-estado--emitida',
  'En ejecución':            'mot-estado--ejecucion',
  'Reparación en ejecución': 'mot-estado--ejecucion',
  'QC rechazado':            'mot-estado--rechazado',
  'QC pendiente':            'mot-estado--qc',
  'Entrega pendiente':       'mot-estado--entrega',
  'Resuelta':                'mot-estado--resuelta',
  'Cerrada':                 'mot-estado--resuelta',
};

/* ── Modal de avance ─────────────────────────────────────────────────────── */
function ModalAvance({ caso, onClose, onGuardado }) {
  const [nota,     setNota]     = useState('');
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    if (!nota.trim()) return;
    setGuardando(true);
    await supabase
      .from('casos_postventa')
      .update({
        estado:          'En ejecución',
        avance_notas:    nota.trim(),
        avance_fecha:    new Date().toISOString(),
      })
      .eq('id', caso.id);
    setGuardando(false);
    onGuardado({ estado: 'En ejecución', avance_notas: nota.trim() });
    onClose();
  }

  return (
    <div className="mot-modal-overlay" onClick={onClose}>
      <div className="mot-modal" onClick={e => e.stopPropagation()}>
        <div className="mot-modal-header">
          <span className="mot-modal-titulo">📝 Registrar avance</span>
          <button type="button" className="mot-modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="mot-modal-body">
          <div className="mot-modal-ot">{caso.ot_numero || 'OT sin número'}</div>
          <label className="mot-field-label">Nota de avance *</label>
          <textarea
            className="mot-textarea"
            rows={5}
            placeholder="Describe lo que se realizó, materiales usados, observaciones…"
            value={nota}
            onChange={e => setNota(e.target.value)}
            autoFocus
          />
        </div>
        <div className="mot-modal-footer">
          <button type="button" className="mot-btn-cancel" onClick={onClose} disabled={guardando}>Cancelar</button>
          <button
            type="button"
            className="mot-btn-guardar"
            onClick={guardar}
            disabled={!nota.trim() || guardando}
          >
            {guardando ? 'Guardando…' : '✓ Guardar avance'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Confirmación de término ─────────────────────────────────────────────── */
function ModalTermino({ caso, onClose, onConfirmado }) {
  const [enviando, setEnviando] = useState(false);

  async function confirmar() {
    setEnviando(true);
    await supabase
      .from('casos_postventa')
      .update({
        estado:               'QC pendiente',
        termino_reportado_en: new Date().toISOString(),
      })
      .eq('id', caso.id);
    setEnviando(false);
    onConfirmado({ estado: 'QC pendiente' });
    onClose();
  }

  return (
    <div className="mot-modal-overlay" onClick={onClose}>
      <div className="mot-modal" onClick={e => e.stopPropagation()}>
        <div className="mot-modal-header">
          <span className="mot-modal-titulo">✅ Reportar término</span>
          <button type="button" className="mot-modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="mot-modal-body">
          <div className="mot-modal-ot">{caso.ot_numero || 'OT sin número'}</div>
          <p className="mot-modal-texto">
            ¿Confirmas que la reparación está completa y lista para revisión del supervisor?
          </p>
          <div className="mot-termino-info">
            <span>🔧 {caso.procedimiento_nombre || 'Procedimiento'}</span>
            {caso.vivienda?.codigo_vivienda && <span>🏠 {caso.vivienda.codigo_vivienda}</span>}
          </div>
        </div>
        <div className="mot-modal-footer">
          <button type="button" className="mot-btn-cancel" onClick={onClose} disabled={enviando}>Cancelar</button>
          <button
            type="button"
            className="mot-btn-termino"
            onClick={confirmar}
            disabled={enviando}
          >
            {enviando ? 'Enviando…' : '✅ Confirmar término'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── QR de validación para el cliente ────────────────────────────────────── */
function ModalQR({ caso, onClose }) {
  const url = `${ORIGIN}/cliente/validar/${caso.validation_token}`;
  return (
    <div className="mot-modal-overlay" onClick={onClose}>
      <div
        className="mot-modal mot-modal--qr"
        onClick={e => e.stopPropagation()}
      >
        <div className="mot-modal-header">
          <span className="mot-modal-titulo">📲 Mostrar al cliente</span>
          <button type="button" className="mot-modal-close" onClick={onClose}>✕</button>
        </div>
        <div
          className="mot-modal-body"
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}
        >
          <p
            style={{
              fontSize: 13, lineHeight: 1.55, color: 'var(--text-soft)',
              textAlign: 'center', margin: '0 0 4px',
            }}
          >
            Pídele al cliente que apunte la cámara de su teléfono al código.
            Se abrirá su portal con tu identidad y el detalle del trabajo.
          </p>
          <div
            style={{
              background: '#fff', padding: 16, borderRadius: 12,
              boxShadow: '0 2px 8px rgba(0,0,0,.08)',
            }}
          >
            <QRCodeSVG value={url} size={232} level="M" includeMargin={false} />
          </div>
          <div
            style={{
              fontSize: 11, color: 'var(--text-soft)', textAlign: 'center',
              wordBreak: 'break-all', maxWidth: 260,
            }}
          >
            {url}
          </div>
        </div>
        <div className="mot-modal-footer">
          <button type="button" className="mot-btn-cancel" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}

/* ── Tarjeta de OT ───────────────────────────────────────────────────────── */
export function OTCard({ caso, ejecutivo, onUpdate }) {
  const [expanded,     setExpanded]     = useState(false);
  const [modalAvance,  setModalAvance]  = useState(false);
  const [modalTermino, setModalTermino] = useState(false);
  const [modalQR,      setModalQR]      = useState(false);
  const [casoLocal,    setCasoLocal]    = useState(caso);

  useEffect(() => { setCasoLocal(caso); }, [caso]);

  const estado   = casoLocal.estado;
  const materiales = casoLocal.procedimiento_materiales?.split(' · ') ?? [];

  const handleUpdate = (payload) => {
    setCasoLocal(prev => ({ ...prev, ...payload }));
    onUpdate?.(casoLocal.id, payload);
  };

  return (
    <div className={`mot-card${expanded ? ' expanded' : ''}`}>
      {/* ── Cabecera ── */}
      <button type="button" className="mot-card-top" onClick={() => setExpanded(x => !x)}>
        <div className="mot-card-left">
          <span className="mot-ot-num">{casoLocal.ot_numero || '—'}</span>
          <span className={`mot-estado ${ESTADO_CLS[estado] || ''}`}>{estado}</span>
        </div>
        <div className="mot-card-right">
          <span className="mot-fecha">{formatFecha(casoLocal.ot_fecha)}</span>
          <span className="mot-chevron">{expanded ? '▲' : '▼'}</span>
        </div>
      </button>

      {/* ── Resumen siempre visible ── */}
      <div className="mot-card-summary">
        {casoLocal.vivienda?.codigo_vivienda && (
          <span className="mot-meta">🏠 {casoLocal.vivienda.codigo_vivienda}
            {casoLocal.vivienda.proyecto_edificio ? ` · ${casoLocal.vivienda.proyecto_edificio}` : ''}
          </span>
        )}
        {casoLocal.propietario?.nombre_completo && (
          <span className="mot-meta">👤 {casoLocal.propietario.nombre_completo}</span>
        )}
        {casoLocal.supervisor?.nombre && (
          <span className="mot-meta mot-meta--supervisor">🧑‍💼 Supervisor: {casoLocal.supervisor.nombre}</span>
        )}
        {casoLocal.procedimiento_nombre && (
          <span className="mot-procedimiento">🔧 {casoLocal.procedimiento_nombre}</span>
        )}
      </div>

      {/* ── Detalle expandido ── */}
      {expanded && (
        <div className="mot-card-detalle">
          {casoLocal.procedimiento_plazo_dias && (
            <div className="mot-det-row">
              <span className="mot-det-key">Plazo estimado</span>
              <span className="mot-det-val">{casoLocal.procedimiento_plazo_dias} días</span>
            </div>
          )}
          {casoLocal.vivienda?.direccion && (
            <div className="mot-det-row">
              <span className="mot-det-key">Dirección</span>
              <span className="mot-det-val">{casoLocal.vivienda.direccion}</span>
            </div>
          )}
          {casoLocal.partida && (
            <div className="mot-det-row">
              <span className="mot-det-key">Partida</span>
              <span className="mot-det-val">{casoLocal.partida}</span>
            </div>
          )}
          {materiales.length > 0 && (
            <div className="mot-det-materiales">
              <span className="mot-det-key">Materiales</span>
              <ul className="mot-materiales-list">
                {materiales.map((m, i) => <li key={i}>{m}</li>)}
              </ul>
            </div>
          )}
          {casoLocal.avance_notas && (
            <div className="mot-det-avance">
              <span className="mot-det-key">Último avance</span>
              <p className="mot-avance-texto">{casoLocal.avance_notas}</p>
              {casoLocal.avance_fecha && (
                <span className="mot-avance-fecha">{formatFecha(casoLocal.avance_fecha)}</span>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Chat con supervisor ── */}
      {expanded && ejecutivo && (
        <div style={{ padding: '0 14px 10px' }}>
          <ChatOT
            casoId={casoLocal.id}
            autorId={ejecutivo.id}
            autorNombre={ejecutivo.nombre}
            autorRol="maestro"
          />
        </div>
      )}

      {/* ── Banner QC rechazado ── */}
      {estado === 'QC rechazado' && casoLocal.observaciones_qc && (
        <div className="mot-qc-rechazo">
          <div className="mot-qc-rechazo-titulo">❌ QC rechazado — observaciones del supervisor</div>
          <p className="mot-qc-rechazo-obs">{casoLocal.observaciones_qc}</p>
        </div>
      )}

      {/* ── Acciones ── */}
      <div className="mot-acciones">
        {(estado === 'OT emitida' || estado === 'En ejecución' || estado === 'Reparación en ejecución') && casoLocal.validation_token && (
          <button
            type="button"
            className="mot-btn mot-btn--qr"
            onClick={() => setModalQR(true)}
          >
            📲 Validar identidad con cliente
          </button>
        )}
        {(estado === 'OT emitida') && (
          <button
            type="button"
            className="mot-btn mot-btn--iniciar"
            onClick={async () => {
              await supabase.from('casos_postventa').update({ estado: 'En ejecución' }).eq('id', casoLocal.id);
              handleUpdate({ estado: 'En ejecución' });
            }}
          >
            🚀 Iniciar ejecución
          </button>
        )}
        {(estado === 'En ejecución' || estado === 'Reparación en ejecución') && (
          <>
            <button type="button" className="mot-btn mot-btn--avance" onClick={() => setModalAvance(true)}>
              📝 Registrar avance
            </button>
            <button type="button" className="mot-btn mot-btn--termino" onClick={() => setModalTermino(true)}>
              ✅ Reportar término
            </button>
          </>
        )}
        {estado === 'QC rechazado' && (
          <button
            type="button"
            className="mot-btn mot-btn--correccion"
            onClick={async () => {
              // Al iniciar corrección: reset campos QC para que supervisor vea
              // checklist en blanco en la re-evaluación
              await supabase.from('casos_postventa').update({
                estado:           'Reparación en ejecución',
                qc_aprobado:      null,
                qc_fecha:         null,
                observaciones_qc: null,
              }).eq('id', casoLocal.id);
              handleUpdate({
                estado:           'Reparación en ejecución',
                qc_aprobado:      null,
                observaciones_qc: null,
              });
            }}
          >
            🔄 Iniciar corrección
          </button>
        )}
        {estado === 'QC pendiente' && (
          <div className="mot-qc-espera">⏳ Esperando revisión del supervisor</div>
        )}
      </div>

      {/* ── Modales ── */}
      {modalAvance  && <ModalAvance  caso={casoLocal} onClose={() => setModalAvance(false)}  onGuardado={handleUpdate} />}
      {modalTermino && <ModalTermino caso={casoLocal} onClose={() => setModalTermino(false)} onConfirmado={handleUpdate} />}
      {modalQR      && <ModalQR      caso={casoLocal} onClose={() => setModalQR(false)} />}
    </div>
  );
}

/* ── Componente principal ─────────────────────────────────────────────────── */
export default function MisOTs({ ejecutivo, modo }) {
  // ejecutivo tiene: id, nombre, rol, trabajador_id
  const [ots,     setOts]     = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  const cargar = useCallback(async () => {
    if (!ejecutivo) return;
    setLoading(true); setError(null);
    try {
      // Buscar el trabajador vinculado al ejecutivo
      let trabajadorId = ejecutivo.trabajador_id ?? null;

      if (!trabajadorId) {
        // Fallback: match por nombre en tabla trabajadores
        const { data: trab } = await supabase
          .from('trabajadores')
          .select('id')
          .ilike('nombre', ejecutivo.nombre)
          .limit(1)
          .single();
        trabajadorId = trab?.id ?? null;
      }

      if (!trabajadorId) {
        setOts([]); setLoading(false); return;
      }

      const estados = modo === 'historial' ? ESTADOS_HISTORIAL : ESTADOS_ACTIVOS;

      const { data, error: err } = await supabase
        .from('casos_postventa')
        .select(`
          id, estado, ot_numero, ot_fecha, partida, validation_token,
          procedimiento_nombre, procedimiento_materiales, procedimiento_plazo_dias,
          avance_notas, avance_fecha, termino_reportado_en,
          observaciones_qc, qc_aprobado,
          vivienda:viviendas(codigo_vivienda, proyecto_edificio, direccion),
          propietario:propietarios(nombre_completo),
          supervisor:ejecutivos!supervisor_id(id, nombre)
        `)
        .eq('trabajador_id', trabajadorId)
        .in('estado', estados)
        .order('ot_fecha', { ascending: false });

      if (err) throw err;
      setOts(data ?? []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [ejecutivo, modo]);

  useEffect(() => { cargar(); }, [cargar]);

  const handleUpdate = (casoId, payload) => {
    setOts(prev => prev.map(o => o.id === casoId ? { ...o, ...payload } : o));
  };

  if (loading) return <div className="mot-loading">Cargando…</div>;
  if (error)   return <div className="mot-error">⚠ {error} <button type="button" onClick={cargar}>Reintentar</button></div>;

  if (ots.length === 0) return (
    <div className="mot-empty">
      <div className="mot-empty-icon">{modo === 'historial' ? '📂' : '🔧'}</div>
      <div className="mot-empty-titulo">
        {modo === 'historial' ? 'Sin OTs en historial' : 'Sin OTs asignadas'}
      </div>
      <div className="mot-empty-sub">
        {modo === 'historial'
          ? 'Las OTs completadas aparecerán aquí.'
          : 'Cuando el supervisor emita una OT para ti, aparecerá aquí.'}
      </div>
    </div>
  );

  return (
    <div className="mot-list">
      {ots.map(o => (
        <OTCard key={o.id} caso={o} ejecutivo={ejecutivo} onUpdate={handleUpdate} />
      ))}
    </div>
  );
}
