import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { calcPrescripcion } from '../lib/casos';
import './ChecklistInspeccion.css';

// ── Constantes ────────────────────────────────────────────────────────────────

const PROTOCOLO_ITEMS = [
  { key: 'saludo_presentacion',    label: 'Saludo y presentación con identificación visible' },
  { key: 'informo_alcance',        label: 'Informé alcance de la visita y tiempo estimado' },
  { key: 'confirmo_requerimiento', label: 'Confirmé que el problema reportado es el correcto' },
  { key: 'corroboro_datos',        label: 'Corroboré datos del propietario y vivienda' },
  { key: 'pregunto_mantenciones',  label: 'Pregunté por mantenciones e intervenciones previas' },
  { key: 'informo_fotografia',     label: 'Informé que realizaré registro fotográfico' },
  { key: 'informo_firma',          label: 'Informé que se requerirá firma al finalizar' },
];

const CAUSAS_RAIZ = [
  { key: 'Material defectuoso',      icon: '📦' },
  { key: 'Proceso constructivo',     icon: '🏗' },
  { key: 'Diseño/Proyecto',          icon: '📐' },
  { key: 'Especificación técnica',   icon: '📋' },
  { key: 'Mantención propietario',   icon: '🔧' },
  { key: 'Uso inadecuado',           icon: '⚠️' },
  { key: 'Fuerza mayor',             icon: '🌧' },
  { key: 'Subcontrato/Mano de obra', icon: '👷' },
  { key: 'Por determinar',           icon: '❓' },
];

const CAUSALES_NO_CORR = [
  'No existe falla', 'Fuera de plazo', 'Sin mantención',
  'Mantención incorrecta', 'Uso inadecuado', 'Desgaste natural',
  'Fuerza mayor', 'Correcta ejecución', 'Dentro tolerancias',
  'Ajustado proyecto', 'Ajustado EETT', 'Intervención terceros',
];

const TIPOS_DANO_PINTURA = ['Descascaramiento', 'Ampollamiento', 'Humedad', 'Decoloración', 'Otro'];

const ESTADO_INICIAL = {
  protocolo: {
    saludo_presentacion: false,
    informo_alcance: false,
    confirmo_requerimiento: false,
    corroboro_datos: false,
    pregunto_mantenciones: false,
    informo_fotografia: false,
    informo_firma: false,
  },
  verificacion: {
    problema_correcto: null,
    puede_diagnosticar: null,
    es_urgente: false,
    tipo_urgencia: null,
    resuelve_en_visita: null,
  },
  inspeccion: {
    tipo_dano_pintura: [],
    extension_m2: '',
    hay_humedad_detras: null,
    uso_productos_agresivos: null,
    preparacion_superficie_ok: null,
    ceramicas_sopladas: null,
    ceramicas_n: '',
    tipo_adhesivo_correcto: null,
    fragüe_estado: null,
    nivelacion_ok: null,
    nivelacion_desnivel: '',
    presion_bar: '',
    hay_fugas: null,
    sifones_ok: null,
    propietario_modifico: null,
    hay_fuga_gas: null,
    fecha_ultima_revision: '',
    tension_V: '',
    tablero_ok: null,
    instalaciones_adicionales: null,
    ancho_fisura_mm: '',
    tipo_fisura: null,
    orientacion_fisura: null,
    fisura_activa: null,
    afecta_estructura: null,
    humedad_porcentaje: '',
    tipo_humedad: null,
    desnivel_mm_ml: '',
  },
  causa_raiz: {
    origen: null,
    evidencia: '',
    subcontrato_responsable: '',
    proveedor_material: '',
    referencia_eett: '',
    reincidencia: false,
    n_unidades_afectadas: '',
  },
  diagnostico: {
    corresponde_reparacion: null,
    causal_no_correspondencia: null,
    diagnostico_tecnico: '',
    causa_especifica: '',
    extension_confirmada: '',
    recomendacion_reparacion: '',
    resuelto_en_visita: false,
    requiere_subcontrato: false,
    subcontrato_ejecutor: '',
  },
  cierre: {
    propietario_informado: false,
    firma_propietario: false,
    propietario_no_firma: false,
    motivo_no_firma: '',
    fotos_subidas: false,
    observaciones_propietario: '',
    csat: null,
  },
};

const SECCIONES = [
  { id: 0, label: 'Visita',       short: 'Inicio' },
  { id: 1, label: 'Protocolo',    short: 'A' },
  { id: 2, label: 'Verificación', short: 'B' },
  { id: 3, label: 'Inspección',   short: 'C' },
  { id: 4, label: 'Causa raíz',   short: 'D' },
  { id: 5, label: 'Diagnóstico',  short: 'E' },
  { id: 6, label: 'Cierre',       short: 'F' },
  { id: 7, label: 'Guardar',      short: '✓' },
];

// ── Componentes auxiliares ────────────────────────────────────────────────────

function Toggle({ value, onChange, label }) {
  return (
    <button
      className={`ci-toggle${value ? ' on' : ''}`}
      onClick={() => onChange(!value)}
      type="button"
      aria-pressed={value}
    >
      <span className="ci-toggle-knob" />
      {label && <span className="ci-toggle-label">{label}</span>}
    </button>
  );
}

function PillGroup({ options, value, onChange, multi = false }) {
  const isActive = (opt) => multi
    ? (Array.isArray(value) && value.includes(opt))
    : value === opt;
  return (
    <div className="ci-pill-group">
      {options.map((opt) => {
        const label = typeof opt === 'string' ? opt : opt.label;
        const val   = typeof opt === 'string' ? opt : opt.value;
        return (
          <button
            key={val}
            type="button"
            className={`ci-pill${isActive(val) ? ' active' : ''}`}
            onClick={() => {
              if (multi) {
                const arr = Array.isArray(value) ? [...value] : [];
                const idx = arr.indexOf(val);
                if (idx >= 0) arr.splice(idx, 1); else arr.push(val);
                onChange(arr);
              } else {
                onChange(val);
              }
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

function Card({ title, children, collapsible = false, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`ci-card${open ? '' : ' closed'}`}>
      <div
        className="ci-card-head"
        onClick={() => collapsible && setOpen((o) => !o)}
        style={{ cursor: collapsible ? 'pointer' : 'default' }}
      >
        <span>{title}</span>
        {collapsible && <span className="ci-card-chevron">{open ? '▾' : '▸'}</span>}
      </div>
      {open && <div className="ci-card-body">{children}</div>}
    </div>
  );
}

function Field({ label, children, hint }) {
  return (
    <div className="ci-field">
      <label className="ci-field-label">{label}</label>
      {children}
      {hint && <div className="ci-field-hint">{hint}</div>}
    </div>
  );
}

function StarRating({ value, onChange }) {
  return (
    <div className="ci-stars">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={`ci-star${(value ?? 0) >= n ? ' filled' : ''}`}
          onClick={() => onChange(n)}
        >
          ★
        </button>
      ))}
    </div>
  );
}

// Badge para ancho fisura
function badgeFisura(mmStr) {
  const mm = parseFloat(mmStr);
  if (!isFinite(mm)) return null;
  if (mm < 0.2)  return { label: 'Capilar',          cls: 'ok'    };
  if (mm <= 0.5) return { label: 'Fina',             cls: 'warn'  };
  if (mm <= 1)   return { label: 'Media',            cls: 'amber' };
  return             { label: 'Gruesa — escalar',    cls: 'danger' };
}

// ── Componente principal ──────────────────────────────────────────────────────

export default function ChecklistInspeccion({ casoId, onClose }) {
  const [caso, setCaso]               = useState(null);
  const [cargandoCaso, setCargandoCaso] = useState(true);
  const [errorCaso, setErrorCaso]     = useState(null);

  const [seccionActual, setSeccionActual] = useState(0);
  const [datos, setDatos]                 = useState(ESTADO_INICIAL);

  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado]   = useState(false);
  const [errorGuardar, setErrorGuardar] = useState(null);
  const [borradorBanner, setBorradorBanner] = useState(null);
  const [borradorFlash,  setBorradorFlash]  = useState(false);

  // Cierre directo "No aplica en terreno" (sin pasar por todo el checklist)
  const [showCierreNoAplica, setShowCierreNoAplica] = useState(false);
  const [causalCierre, setCausalCierre]   = useState(null);
  const [obsCierre, setObsCierre]         = useState('');
  const [cerrandoCaso, setCerrandoCaso]   = useState(false);
  const [errorCierre, setErrorCierre]     = useState(null);

  async function cerrarCasoNoAplica() {
    if (!causalCierre) {
      setErrorCierre('Selecciona la causal');
      return;
    }
    setCerrandoCaso(true);
    setErrorCierre(null);
    const { error } = await supabase
      .from('casos_postventa')
      .update({
        estado:                     'No aplica en terreno',
        corresponde_reparacion:     'No corresponde',
        causal_no_correspondencia:  causalCierre,
        diagnostico_tecnico:        obsCierre || null,
      })
      .eq('id', casoId);
    setCerrandoCaso(false);
    if (error) {
      setErrorCierre(error.message || 'No se pudo cerrar el caso');
      return;
    }
    try { localStorage.removeItem(`checklist_${casoId}`); } catch {}
    onClose?.();
  }

  // ── Cargar caso + borrador ──
  useEffect(() => {
    async function cargar() {
      setCargandoCaso(true);
      try {
        const { data, error } = await supabase
          .from('casos_postventa')
          .select('*, propietario:propietarios(*), vivienda:viviendas(*, proyecto:proyectos(fecha_recepcion_municipal, nombre, programa))')
          .eq('id', casoId)
          .single();
        if (error) throw error;
        setCaso(data);
      } catch (e) {
        setErrorCaso(e.message || 'No se pudo cargar el caso');
      } finally {
        setCargandoCaso(false);
      }
    }
    if (casoId) cargar();
  }, [casoId]);

  // Recuperar borrador
  useEffect(() => {
    if (!casoId) return;
    const raw = localStorage.getItem(`checklist_${casoId}`);
    if (raw) {
      try {
        const { datos: datosGuardados, ts } = JSON.parse(raw);
        if (datosGuardados) {
          setDatos({ ...ESTADO_INICIAL, ...datosGuardados });
          setBorradorBanner(
            `📋 Borrador recuperado — última edición: ${
              ts ? new Date(ts).toLocaleString('es-CL') : 's/fecha'
            }`
          );
        }
      } catch { /* ignore */ }
    }
  }, [casoId]);

  // Persistir borrador
  useEffect(() => {
    if (!casoId) return;
    localStorage.setItem(
      `checklist_${casoId}`,
      JSON.stringify({ datos, ts: Date.now() })
    );
  }, [datos, casoId]);

  // Helpers para actualizar
  const setSec = useCallback((seccion, campo, valor) => {
    setDatos((prev) => ({
      ...prev,
      [seccion]: { ...prev[seccion], [campo]: valor },
    }));
  }, []);

  const protocoloCompletos = useMemo(
    () => PROTOCOLO_ITEMS.filter((i) => datos.protocolo[i.key]).length,
    [datos.protocolo]
  );

  const especialidad = caso?.especialidad || null;
  const prescripcion = calcPrescripcion(
    caso?.vivienda?.proyecto?.fecha_recepcion_municipal ?? null,
    especialidad
  );

  // ── Guardar en Supabase ──
  async function guardarInspeccion() {
    setGuardando(true);
    setErrorGuardar(null);

    const nuevoEstado =
      datos.diagnostico.corresponde_reparacion === 'Sí corresponde'
        ? 'OT emitida'
        : datos.diagnostico.corresponde_reparacion === 'No corresponde'
        ? 'No aplica en terreno'
        : 'En diagnóstico';

    const payload = {
      estado:                    nuevoEstado,
      corresponde_reparacion:    datos.diagnostico.corresponde_reparacion,
      causal_no_correspondencia: datos.diagnostico.causal_no_correspondencia,
      diagnostico_tecnico:       datos.diagnostico.diagnostico_tecnico || null,
      causa_especifica:          datos.diagnostico.causa_especifica    || null,
      extension_afectada:        datos.diagnostico.extension_confirmada || null,
      recomendacion_reparacion:  datos.diagnostico.recomendacion_reparacion || null,
      origen_raiz:               datos.causa_raiz.origen || null,
      subcontrato_responsable:   datos.causa_raiz.subcontrato_responsable || null,
      proveedor_material:        datos.causa_raiz.proveedor_material || null,
      referencia_eett:           datos.causa_raiz.referencia_eett || null,
      reincidencia:              !!datos.causa_raiz.reincidencia,
      n_unidades_afectadas:      datos.causa_raiz.n_unidades_afectadas
        ? parseInt(datos.causa_raiz.n_unidades_afectadas, 10) : null,
      subcontrato_ejecutor:      datos.diagnostico.subcontrato_ejecutor || null,
      firma_propietario:         !!datos.cierre.firma_propietario,
      observaciones_propietario: datos.cierre.observaciones_propietario || null,
      csat:                      datos.cierre.csat || null,
      notas_internas: JSON.stringify({
        protocolo:    datos.protocolo,
        verificacion: datos.verificacion,
        inspeccion:   datos.inspeccion,
      }),
    };

    const { error } = await supabase
      .from('casos_postventa')
      .update(payload)
      .eq('id', casoId);

    if (error) {
      console.error('Error guardar inspección:', error);
      setErrorGuardar(error.message || 'Error al guardar. Los datos se mantienen como borrador.');
      setGuardando(false);
      return;
    }

    localStorage.removeItem(`checklist_${casoId}`);
    setGuardado(true);
    setGuardando(false);
  }

  // ── Navegación ──
  const siguiente = useCallback(
    () => setSeccionActual((s) => Math.min(s + 1, SECCIONES.length - 1)),
    []
  );
  const anterior = useCallback(
    () => setSeccionActual((s) => Math.max(s - 1, 0)),
    []
  );

  // Teclado ← / →
  useEffect(() => {
    function onKey(e) {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') siguiente();
      if (e.key === 'ArrowLeft')  anterior();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [siguiente, anterior]);

  // Guardar borrador manualmente (ya se guarda en cada cambio, pero da feedback)
  function guardarBorrador() {
    if (!casoId) return;
    localStorage.setItem(
      `checklist_${casoId}`,
      JSON.stringify({ datos, ts: Date.now() })
    );
    setBorradorFlash(true);
    setTimeout(() => setBorradorFlash(false), 1500);
  }

  const progreso = Math.round((seccionActual / (SECCIONES.length - 1)) * 100);

  // ── Render ──
  if (cargandoCaso) {
    return <div className="ci-root"><div className="ci-loading">Cargando visita…</div></div>;
  }
  if (errorCaso || !caso) {
    return (
      <div className="ci-root">
        <div className="ci-error">
          No se pudo cargar el caso.
          {errorCaso && <div className="ci-error-sub">{errorCaso}</div>}
          {onClose && <button type="button" className="ci-btn" onClick={onClose}>Volver</button>}
        </div>
      </div>
    );
  }

  if (guardado) {
    return (
      <div className="ci-root">
        <div className="ci-success">
          <div className="ci-success-icon">✓</div>
          <h2>Inspección guardada</h2>
          <p>El caso {caso.folio} quedó actualizado con el diagnóstico.</p>
          {onClose && <button type="button" className="ci-btn primary" onClick={onClose}>Finalizar</button>}
        </div>
      </div>
    );
  }

  return (
    <div className="ci-root">
      {/* ── Header fijo ── */}
      <header className="ci-header">
        <button type="button" className="ci-back" onClick={onClose} aria-label="Cerrar">←</button>
        <div className="ci-header-text">
          <div className="ci-header-title">Inspección {caso.folio}</div>
          <div className="ci-header-sub">
            {SECCIONES[seccionActual].label} · {seccionActual}/{SECCIONES.length - 1}
          </div>
        </div>
        <button
          onClick={() => setShowCierreNoAplica(true)}
          title="Cerrar caso sin reparación (no aplica garantía)"
          style={{
            padding: '6px 10px', border: '0.5px solid var(--sev-critico, #b94545)',
            borderRadius: 6, background: 'transparent', fontSize: 11,
            color: 'var(--sev-critico, #b94545)', cursor: 'pointer', fontFamily: 'inherit',
            marginRight: 6, whiteSpace: 'nowrap',
          }}
        >
          🚫 No aplica
        </button>
        <button
          className={`ci-header-save${borradorFlash ? ' flash' : ''}`}
          onClick={guardarBorrador}
          title="Guardar borrador"
        >
          {borradorFlash ? '✓ Guardado' : '💾 Borrador'}
        </button>
      </header>

      {/* ── Modal: Cerrar caso (No aplica en terreno) ── */}
      {showCierreNoAplica && (
        <div
          onClick={() => !cerrandoCaso && setShowCierreNoAplica(false)}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 9999, padding: 20,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: 'var(--bg-card)', borderRadius: 12, padding: 22,
              width: '100%', maxWidth: 460, border: '0.5px solid var(--border-200)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 style={{ margin: 0, fontSize: 17, color: 'var(--text-strong)' }}>
                🚫 Cerrar caso — No aplica
              </h2>
              <button type="button" onClick={() => setShowCierreNoAplica(false)} disabled={cerrandoCaso}
                style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--ink-400)' }}>✕</button>
            </div>
            <p style={{ fontSize: 12, color: 'var(--ink-500)', marginBottom: 14, lineHeight: 1.5 }}>
              Usa esta opción si en terreno descubres que la garantía <b>no aplica</b> (modificación del propietario, falta de mantención, fuera de plazo, etc.) y no necesitas ejecutar reparación. Esto cierra el caso sin generar OT.
            </p>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--ink-500)', marginBottom: 6 }}>
              Causal *
            </label>
            <select
              value={causalCierre || ''}
              onChange={e => setCausalCierre(e.target.value || null)}
              style={{
                width: '100%', padding: '9px 11px', marginBottom: 12,
                border: '0.5px solid var(--border-200)', borderRadius: 6,
                background: 'var(--bg-app)', color: 'var(--text-strong)', fontSize: 14,
                fontFamily: 'inherit', boxSizing: 'border-box',
              }}
            >
              <option value="">— Selecciona una causal —</option>
              {CAUSALES_NO_CORR.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--ink-500)', marginBottom: 6 }}>
              Observaciones (opcional)
            </label>
            <textarea
              rows={3}
              value={obsCierre}
              onChange={e => setObsCierre(e.target.value)}
              placeholder="Detalles del hallazgo en terreno…"
              style={{
                width: '100%', padding: '9px 11px', marginBottom: 12,
                border: '0.5px solid var(--border-200)', borderRadius: 6,
                background: 'var(--bg-app)', color: 'var(--text-strong)', fontSize: 13,
                fontFamily: 'inherit', boxSizing: 'border-box', resize: 'vertical',
              }}
            />
            {errorCierre && (
              <div style={{
                padding: '8px 12px', background: 'var(--sev-critico-bg)', color: 'var(--sev-critico)',
                borderRadius: 6, fontSize: 12, marginBottom: 10,
              }}>
                {errorCierre}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setShowCierreNoAplica(false)}
                disabled={cerrandoCaso}
                style={{
                  padding: '8px 14px', border: '0.5px solid var(--border-200)',
                  borderRadius: 6, background: 'transparent', color: 'var(--ink-400)',
                  fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
                }}
              >Cancelar</button>
              <button
                onClick={cerrarCasoNoAplica}
                disabled={cerrandoCaso || !causalCierre}
                style={{
                  padding: '8px 14px', border: 'none', borderRadius: 6,
                  background: 'var(--sev-critico, #b94545)', color: 'white', fontSize: 13,
                  cursor: cerrandoCaso ? 'wait' : 'pointer', fontFamily: 'inherit',
                  opacity: (cerrandoCaso || !causalCierre) ? 0.6 : 1,
                }}
              >
                {cerrandoCaso ? 'Cerrando…' : 'Cerrar caso'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="ci-progress-bar">
        <div className="ci-progress-fill" style={{ width: `${progreso}%` }} />
      </div>

      {borradorBanner && (
        <div className="ci-banner info">
          {borradorBanner}
          <button type="button" className="ci-banner-x" onClick={() => setBorradorBanner(null)}>×</button>
        </div>
      )}

      <main className="ci-main">

        {/* ── Sec 0: Header de visita ── */}
        {seccionActual === 0 && (
          <section className="ci-section">
            <h2 className="ci-h2">Datos de la visita</h2>
            <Card title="Resumen del caso">
              <div className="ci-kv"><span>Folio</span><b>{caso.folio}</b></div>
              <div className="ci-kv"><span>Propietario</span><b>{caso.propietario?.nombre_completo ?? '—'}</b></div>
              <div className="ci-kv"><span>Dirección</span><b>{caso.vivienda?.direccion ?? '—'}</b></div>
              <div className="ci-kv"><span>Recinto</span><b>{caso.recinto_afectado ?? '—'}</b></div>
              <div className="ci-kv"><span>Elemento</span><b>{caso.elemento_afectado ?? '—'}</b></div>
              <div className="ci-kv"><span>Especialidad</span><b>{caso.especialidad ?? '—'}</b></div>
              <div className="ci-kv"><span>Visita</span><b>{caso.fecha_visita_tecnica ?? '—'}</b></div>
              <div className="ci-kv ci-kv-block">
                <span>Descripción</span>
                <p>{caso.descripcion_problema ?? '—'}</p>
              </div>
            </Card>
            {prescripcion ? (
              <div className={`ci-banner ${prescripcion.vencido ? 'danger' : prescripcion.diasRestantes < 180 ? 'warn' : 'info'}`}>
                {prescripcion.vencido
                  ? `⚠️ Plazo legal VENCIDO — ${especialidad} (${prescripcion.anos} años desde recepción municipal)`
                  : `⏱ Plazo legal vigente — ${prescripcion.diasRestantes} días restantes (${especialidad} · ${prescripcion.anos} años)`}
              </div>
            ) : (
              <div className="ci-banner warn">
                ⚠️ Sin fecha de recepción municipal — no se puede calcular prescripción
              </div>
            )}
            <button type="button" className="ci-btn primary full" onClick={siguiente}>Iniciar inspección →</button>
          </section>
        )}

        {/* ── Sec 1: Protocolo ── */}
        {seccionActual === 1 && (
          <section className="ci-section">
            <h2 className="ci-h2">A. Llegada a la propiedad</h2>
            <p className="ci-sub">Confirma cada paso antes de iniciar la inspección</p>
            <div className="ci-progress-chip">
              {protocoloCompletos}/{PROTOCOLO_ITEMS.length} completados
            </div>
            <div className="ci-check-list">
              {PROTOCOLO_ITEMS.map((item) => (
                <div key={item.key} className="ci-check-row">
                  <span className="ci-check-label">{item.label}</span>
                  <Toggle
                    value={datos.protocolo[item.key]}
                    onChange={(v) => setSec('protocolo', item.key, v)}
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ── Sec 2: Verificación ── */}
        {seccionActual === 2 && (
          <section className="ci-section">
            <h2 className="ci-h2">B. Verificación del problema</h2>

            <Field label="¿El problema es el mismo que fue reportado?">
              <PillGroup
                options={[
                  { label: 'Sí',          value: 'si' },
                  { label: 'No',          value: 'no' },
                  { label: 'Parcialmente', value: 'parcial' },
                ]}
                value={datos.verificacion.problema_correcto}
                onChange={(v) => setSec('verificacion', 'problema_correcto', v)}
              />
            </Field>

            <Field label="¿Puedes dar diagnóstico hoy?">
              <PillGroup
                options={[
                  { label: 'Sí, puedo diagnosticar', value: 'si' },
                  { label: 'No, requiere tercero',    value: 'no_requiere_tercero' },
                ]}
                value={datos.verificacion.puede_diagnosticar}
                onChange={(v) => setSec('verificacion', 'puede_diagnosticar', v)}
              />
            </Field>

            <Field label="¿Es urgente?">
              <Toggle
                value={datos.verificacion.es_urgente}
                onChange={(v) => {
                  setSec('verificacion', 'es_urgente', v);
                  if (!v) setSec('verificacion', 'tipo_urgencia', null);
                }}
                label={datos.verificacion.es_urgente ? 'Sí, urgente' : 'No urgente'}
              />
              {datos.verificacion.es_urgente && (
                <>
                  <PillGroup
                    options={[
                      { label: 'Fuga agua',     value: 'agua' },
                      { label: 'Fuga gas',      value: 'gas' },
                      { label: 'Falla eléctrica', value: 'electrico' },
                    ]}
                    value={datos.verificacion.tipo_urgencia}
                    onChange={(v) => setSec('verificacion', 'tipo_urgencia', v)}
                  />
                  <div className="ci-banner danger">
                    ⚠️ Urgencia activa — coordinar resolución inmediata
                  </div>
                </>
              )}
            </Field>

            <Field label="¿Puede resolverse en esta visita?">
              <PillGroup
                options={[
                  { label: 'Sí, resolveré ahora',        value: 'si' },
                  { label: 'No, requiere trabajo posterior', value: 'no' },
                ]}
                value={datos.verificacion.resuelve_en_visita}
                onChange={(v) => setSec('verificacion', 'resuelve_en_visita', v)}
              />
            </Field>
          </section>
        )}

        {/* ── Sec 3: Inspección técnica ── */}
        {seccionActual === 3 && (
          <section className="ci-section">
            <h2 className="ci-h2">C. Inspección técnica</h2>
            <p className="ci-sub">
              Especialidad: <b>{especialidad ?? '—'}</b>
            </p>

            {/* Terminaciones */}
            {(especialidad === 'Terminaciones' || !especialidad) && (
              <>
                <Card title="Pinturas y revestimientos" collapsible>
                  <Field label="Tipo de daño (selecciona los que apliquen)">
                    <PillGroup
                      multi
                      options={TIPOS_DANO_PINTURA}
                      value={datos.inspeccion.tipo_dano_pintura}
                      onChange={(v) => setSec('inspeccion', 'tipo_dano_pintura', v)}
                    />
                  </Field>
                  <Field label="Extensión (m²)">
                    <input
                      type="number" step="0.1" inputMode="decimal"
                      className="ci-input"
                      value={datos.inspeccion.extension_m2}
                      onChange={(e) => setSec('inspeccion', 'extension_m2', e.target.value)}
                    />
                  </Field>
                  <Field label="¿Hay humedad detrás?">
                    <PillGroup
                      options={['Sí', 'No']}
                      value={datos.inspeccion.hay_humedad_detras}
                      onChange={(v) => setSec('inspeccion', 'hay_humedad_detras', v)}
                    />
                  </Field>
                  <Field label="¿Se usaron productos agresivos?">
                    <PillGroup
                      options={['Sí', 'No', 'No sabe']}
                      value={datos.inspeccion.uso_productos_agresivos}
                      onChange={(v) => setSec('inspeccion', 'uso_productos_agresivos', v)}
                    />
                  </Field>
                  <Field label="¿Preparación de superficie correcta?">
                    <PillGroup
                      options={['Sí', 'No', 'No visible']}
                      value={datos.inspeccion.preparacion_superficie_ok}
                      onChange={(v) => setSec('inspeccion', 'preparacion_superficie_ok', v)}
                    />
                  </Field>
                </Card>

                <Card title="Cerámicas" collapsible defaultOpen={false}>
                  <Field label="¿Hay cerámicas sopladas?">
                    <PillGroup
                      options={['Sí', 'No']}
                      value={datos.inspeccion.ceramicas_sopladas}
                      onChange={(v) => setSec('inspeccion', 'ceramicas_sopladas', v)}
                    />
                    {datos.inspeccion.ceramicas_sopladas === 'Sí' && (
                      <input
                        type="number" inputMode="numeric"
                        className="ci-input"
                        placeholder="N° aprox."
                        value={datos.inspeccion.ceramicas_n}
                        onChange={(e) => setSec('inspeccion', 'ceramicas_n', e.target.value)}
                      />
                    )}
                  </Field>
                  <Field label="Adhesivo correcto">
                    <PillGroup
                      options={['Sí', 'No — tipo incorrecto']}
                      value={datos.inspeccion.tipo_adhesivo_correcto}
                      onChange={(v) => setSec('inspeccion', 'tipo_adhesivo_correcto', v)}
                    />
                  </Field>
                  <Field label="Estado fragüe">
                    <PillGroup
                      options={['Bueno', 'Deteriorado', 'Faltante']}
                      value={datos.inspeccion.fragüe_estado}
                      onChange={(v) => setSec('inspeccion', 'fragüe_estado', v)}
                    />
                  </Field>
                  <Field label="Nivelación OK">
                    <PillGroup
                      options={['Sí', 'No']}
                      value={datos.inspeccion.nivelacion_ok}
                      onChange={(v) => setSec('inspeccion', 'nivelacion_ok', v)}
                    />
                    {datos.inspeccion.nivelacion_ok === 'No' && (
                      <input
                        type="number" step="0.1" inputMode="decimal"
                        className="ci-input"
                        placeholder="Desnivel (mm)"
                        value={datos.inspeccion.nivelacion_desnivel}
                        onChange={(e) => setSec('inspeccion', 'nivelacion_desnivel', e.target.value)}
                      />
                    )}
                  </Field>
                </Card>
              </>
            )}

            {/* Instalaciones */}
            {especialidad === 'Instalaciones' && (
              <>
                <Card title="Agua potable / Sanitario" collapsible>
                  <Field label="Presión medida (bar)" hint="Rango normal: 1.5–4 bar">
                    <input
                      type="number" step="0.1" inputMode="decimal"
                      className="ci-input"
                      value={datos.inspeccion.presion_bar}
                      onChange={(e) => setSec('inspeccion', 'presion_bar', e.target.value)}
                    />
                  </Field>
                  <Field label="¿Hay fugas visibles?">
                    <PillGroup
                      options={['Sí', 'No']}
                      value={datos.inspeccion.hay_fugas}
                      onChange={(v) => setSec('inspeccion', 'hay_fugas', v)}
                    />
                  </Field>
                  <Field label="Sifones OK">
                    <PillGroup
                      options={['Sí', 'No — con olor/fuga']}
                      value={datos.inspeccion.sifones_ok}
                      onChange={(v) => setSec('inspeccion', 'sifones_ok', v)}
                    />
                  </Field>
                  <Field label="¿Propietario modificó instalaciones?">
                    <PillGroup
                      options={['Sí', 'No']}
                      value={datos.inspeccion.propietario_modifico}
                      onChange={(v) => setSec('inspeccion', 'propietario_modifico', v)}
                    />
                  </Field>
                </Card>

                <Card title="Gas" collapsible defaultOpen={false}>
                  <Field label="¿Hay fuga de gas?">
                    <PillGroup
                      options={['No', 'Sí — URGENTE']}
                      value={datos.inspeccion.hay_fuga_gas}
                      onChange={(v) => setSec('inspeccion', 'hay_fuga_gas', v)}
                    />
                    {datos.inspeccion.hay_fuga_gas === 'Sí — URGENTE' && (
                      <div className="ci-banner danger">
                        ⚠️ FUGA DE GAS — Evacuar y contactar empresa distribuidora
                      </div>
                    )}
                  </Field>
                  <Field label="Fecha última revisión certificada">
                    <input
                      type="date"
                      className="ci-input"
                      value={datos.inspeccion.fecha_ultima_revision}
                      onChange={(e) => setSec('inspeccion', 'fecha_ultima_revision', e.target.value)}
                    />
                  </Field>
                </Card>

                <Card title="Eléctrico" collapsible defaultOpen={false}>
                  <Field label="Tensión medida (V)" hint="Rango normal: 198–242 V">
                    <input
                      type="number" inputMode="numeric"
                      className="ci-input"
                      value={datos.inspeccion.tension_V}
                      onChange={(e) => setSec('inspeccion', 'tension_V', e.target.value)}
                    />
                  </Field>
                  <Field label="Tablero OK">
                    <PillGroup
                      options={['Sí', 'No']}
                      value={datos.inspeccion.tablero_ok}
                      onChange={(v) => setSec('inspeccion', 'tablero_ok', v)}
                    />
                  </Field>
                  <Field label="¿Instalaciones adicionales?">
                    <PillGroup
                      options={['Sí', 'No']}
                      value={datos.inspeccion.instalaciones_adicionales}
                      onChange={(v) => setSec('inspeccion', 'instalaciones_adicionales', v)}
                    />
                  </Field>
                </Card>
              </>
            )}

            {/* Estructural */}
            {especialidad === 'Estructural' && (
              <>
                <Card title="Fisuras" collapsible>
                  <Field label="Ancho medido (mm)">
                    <input
                      type="number" step="0.1" inputMode="decimal"
                      className="ci-input"
                      value={datos.inspeccion.ancho_fisura_mm}
                      onChange={(e) => setSec('inspeccion', 'ancho_fisura_mm', e.target.value)}
                    />
                    {(() => {
                      const b = badgeFisura(datos.inspeccion.ancho_fisura_mm);
                      return b ? <span className={`ci-badge ${b.cls}`}>{b.label}</span> : null;
                    })()}
                  </Field>
                  <Field label="Orientación">
                    <PillGroup
                      options={['Horizontal', 'Vertical', 'Diagonal', 'Mapa']}
                      value={datos.inspeccion.orientacion_fisura}
                      onChange={(v) => setSec('inspeccion', 'orientacion_fisura', v)}
                    />
                  </Field>
                  <Field label="¿Fisura activa?">
                    <PillGroup
                      options={['Sí — colocar testigo', 'No']}
                      value={datos.inspeccion.fisura_activa}
                      onChange={(v) => setSec('inspeccion', 'fisura_activa', v)}
                    />
                  </Field>
                  <Field label="¿Afecta estructura?">
                    <PillGroup
                      options={['Sí', 'No', 'Por determinar']}
                      value={datos.inspeccion.afecta_estructura}
                      onChange={(v) => setSec('inspeccion', 'afecta_estructura', v)}
                    />
                  </Field>
                </Card>

                <Card title="Humedad" collapsible defaultOpen={false}>
                  <Field label="Humedad medida (%)" hint="Alerta si > 70%">
                    <input
                      type="number" step="0.1" inputMode="decimal"
                      className="ci-input"
                      value={datos.inspeccion.humedad_porcentaje}
                      onChange={(e) => setSec('inspeccion', 'humedad_porcentaje', e.target.value)}
                    />
                    {parseFloat(datos.inspeccion.humedad_porcentaje) > 70 && (
                      <span className="ci-badge danger">Humedad alta</span>
                    )}
                  </Field>
                  <Field label="Tipo de humedad">
                    <PillGroup
                      options={[
                        { label: 'Condensación', value: 'condensacion' },
                        { label: 'Filtración',   value: 'filtracion' },
                        { label: 'Ascendente',   value: 'ascendente' },
                        { label: 'Por lluvia',   value: 'lluvia' },
                      ]}
                      value={datos.inspeccion.tipo_humedad}
                      onChange={(v) => setSec('inspeccion', 'tipo_humedad', v)}
                    />
                  </Field>
                </Card>

                <Card title="Radier y estructura" collapsible defaultOpen={false}>
                  <Field label="Desnivel (mm/ml)" hint="Fuera de tolerancia si > 5 mm">
                    <input
                      type="number" step="0.1" inputMode="decimal"
                      className="ci-input"
                      value={datos.inspeccion.desnivel_mm_ml}
                      onChange={(e) => setSec('inspeccion', 'desnivel_mm_ml', e.target.value)}
                    />
                    {parseFloat(datos.inspeccion.desnivel_mm_ml) > 5 && (
                      <span className="ci-badge danger">Fuera de tolerancia</span>
                    )}
                  </Field>
                </Card>
              </>
            )}
          </section>
        )}

        {/* ── Sec 4: Causa raíz ── */}
        {seccionActual === 4 && (
          <section className="ci-section">
            <h2 className="ci-h2">D. Causa raíz del problema</h2>
            <div className="ci-causa-grid">
              {CAUSAS_RAIZ.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className={`ci-causa-btn${datos.causa_raiz.origen === c.key ? ' active' : ''}`}
                  onClick={() => setSec('causa_raiz', 'origen', c.key)}
                >
                  <span className="ci-causa-icon">{c.icon}</span>
                  <span className="ci-causa-label">{c.key}</span>
                </button>
              ))}
            </div>

            <Field label="Evidencia encontrada">
              <textarea
                className="ci-textarea"
                rows={3}
                value={datos.causa_raiz.evidencia}
                onChange={(e) => setSec('causa_raiz', 'evidencia', e.target.value)}
              />
            </Field>
            <Field label="Subcontrato involucrado">
              <input
                className="ci-input"
                value={datos.causa_raiz.subcontrato_responsable}
                onChange={(e) => setSec('causa_raiz', 'subcontrato_responsable', e.target.value)}
              />
            </Field>
            <Field label="Proveedor material">
              <input
                className="ci-input"
                value={datos.causa_raiz.proveedor_material}
                onChange={(e) => setSec('causa_raiz', 'proveedor_material', e.target.value)}
              />
            </Field>
            <Field label="Referencia EETT">
              <input
                className="ci-input"
                value={datos.causa_raiz.referencia_eett}
                onChange={(e) => setSec('causa_raiz', 'referencia_eett', e.target.value)}
              />
            </Field>
            <Field label="¿Es reincidencia?">
              <Toggle
                value={datos.causa_raiz.reincidencia}
                onChange={(v) => setSec('causa_raiz', 'reincidencia', v)}
                label={datos.causa_raiz.reincidencia ? 'Sí' : 'No'}
              />
              {datos.causa_raiz.reincidencia && (
                <input
                  type="number" inputMode="numeric"
                  className="ci-input"
                  placeholder="N° unidades afectadas en el proyecto"
                  value={datos.causa_raiz.n_unidades_afectadas}
                  onChange={(e) => setSec('causa_raiz', 'n_unidades_afectadas', e.target.value)}
                />
              )}
            </Field>
          </section>
        )}

        {/* ── Sec 5: Diagnóstico ── */}
        {seccionActual === 5 && (
          <section className="ci-section">
            <h2 className="ci-h2">E. Diagnóstico y resultado</h2>

            <Field label="¿Corresponde reparación?">
              <div className="ci-diag-opts">
                <button
                  type="button"
                  className={`ci-diag-btn ok${datos.diagnostico.corresponde_reparacion === 'Sí corresponde' ? ' active' : ''}`}
                  onClick={() => setSec('diagnostico', 'corresponde_reparacion', 'Sí corresponde')}
                >✅ Sí corresponde</button>
                <button
                  type="button"
                  className={`ci-diag-btn danger${datos.diagnostico.corresponde_reparacion === 'No corresponde' ? ' active' : ''}`}
                  onClick={() => setSec('diagnostico', 'corresponde_reparacion', 'No corresponde')}
                >❌ No corresponde</button>
                <button
                  type="button"
                  className={`ci-diag-btn amber${datos.diagnostico.corresponde_reparacion === 'Evaluación tercero' ? ' active' : ''}`}
                  onClick={() => setSec('diagnostico', 'corresponde_reparacion', 'Evaluación tercero')}
                >🔍 Requiere tercero</button>
              </div>
            </Field>

            {datos.diagnostico.corresponde_reparacion === 'No corresponde' && (
              <Field label="Causal de no correspondencia">
                <PillGroup
                  options={CAUSALES_NO_CORR}
                  value={datos.diagnostico.causal_no_correspondencia}
                  onChange={(v) => setSec('diagnostico', 'causal_no_correspondencia', v)}
                />
              </Field>
            )}

            <Field label="Diagnóstico técnico">
              <textarea
                className="ci-textarea" rows={3}
                value={datos.diagnostico.diagnostico_tecnico}
                onChange={(e) => setSec('diagnostico', 'diagnostico_tecnico', e.target.value)}
              />
            </Field>
            <Field label="Causa específica">
              <textarea
                className="ci-textarea" rows={3}
                value={datos.diagnostico.causa_especifica}
                onChange={(e) => setSec('diagnostico', 'causa_especifica', e.target.value)}
              />
            </Field>
            <Field label="Extensión confirmada">
              <input
                className="ci-input"
                placeholder="ej. 2.5 m² / 1.5 ml"
                value={datos.diagnostico.extension_confirmada}
                onChange={(e) => setSec('diagnostico', 'extension_confirmada', e.target.value)}
              />
            </Field>
            <Field label="Recomendación de reparación">
              <textarea
                className="ci-textarea" rows={3}
                value={datos.diagnostico.recomendacion_reparacion}
                onChange={(e) => setSec('diagnostico', 'recomendacion_reparacion', e.target.value)}
              />
            </Field>

            <Field label="¿Se resolvió en esta visita?">
              <Toggle
                value={datos.diagnostico.resuelto_en_visita}
                onChange={(v) => setSec('diagnostico', 'resuelto_en_visita', v)}
                label={datos.diagnostico.resuelto_en_visita ? 'Sí' : 'No'}
              />
            </Field>
            <Field label="¿Requiere subcontrato?">
              <Toggle
                value={datos.diagnostico.requiere_subcontrato}
                onChange={(v) => setSec('diagnostico', 'requiere_subcontrato', v)}
                label={datos.diagnostico.requiere_subcontrato ? 'Sí' : 'No'}
              />
              {datos.diagnostico.requiere_subcontrato && (
                <input
                  className="ci-input"
                  placeholder="Empresa subcontratista"
                  value={datos.diagnostico.subcontrato_ejecutor}
                  onChange={(e) => setSec('diagnostico', 'subcontrato_ejecutor', e.target.value)}
                />
              )}
            </Field>
          </section>
        )}

        {/* ── Sec 6: Cierre ── */}
        {seccionActual === 6 && (
          <section className="ci-section">
            <h2 className="ci-h2">F. Cierre de visita</h2>

            <div className="ci-check-list">
              {[
                ['propietario_informado', 'Informé resultado al propietario'],
                ['fotos_subidas',         'Sube fotos al sistema (mínimo 2)'],
              ].map(([key, label]) => (
                <div key={key} className="ci-check-row">
                  <span className="ci-check-label">{label}</span>
                  <Toggle
                    value={datos.cierre[key]}
                    onChange={(v) => setSec('cierre', key, v)}
                  />
                </div>
              ))}
            </div>

            <Field label="Firma del propietario">
              <Toggle
                value={datos.cierre.firma_propietario}
                onChange={(v) => {
                  setSec('cierre', 'firma_propietario', v);
                  if (v) setSec('cierre', 'propietario_no_firma', false);
                }}
                label={datos.cierre.firma_propietario ? '✍️ Firmada' : 'Pendiente de firma'}
              />
              <div style={{ height: 8 }} />
              <Toggle
                value={datos.cierre.propietario_no_firma}
                onChange={(v) => {
                  setSec('cierre', 'propietario_no_firma', v);
                  if (v) setSec('cierre', 'firma_propietario', false);
                }}
                label="Propietario se negó a firmar"
              />
              {datos.cierre.propietario_no_firma && (
                <textarea
                  className="ci-textarea" rows={2}
                  placeholder="Motivo / observaciones"
                  value={datos.cierre.motivo_no_firma}
                  onChange={(e) => setSec('cierre', 'motivo_no_firma', e.target.value)}
                />
              )}
            </Field>

            <Field label="¿Cómo evalúa el propietario la atención? (CSAT)">
              <StarRating
                value={datos.cierre.csat}
                onChange={(n) => setSec('cierre', 'csat', n)}
              />
            </Field>

            <Field label="Observaciones del propietario">
              <textarea
                className="ci-textarea" rows={3}
                value={datos.cierre.observaciones_propietario}
                onChange={(e) => setSec('cierre', 'observaciones_propietario', e.target.value)}
              />
            </Field>
          </section>
        )}

        {/* ── Sec 7: Resumen y guardar ── */}
        {seccionActual === 7 && (
          <section className="ci-section">
            <h2 className="ci-h2">Resumen y guardar</h2>

            <Card title={`Protocolo (${protocoloCompletos}/${PROTOCOLO_ITEMS.length})`} collapsible defaultOpen={false}>
              {PROTOCOLO_ITEMS.map((i) => (
                <div key={i.key} className="ci-kv">
                  <span>{i.label}</span>
                  <b>{datos.protocolo[i.key] ? '✓' : '—'}</b>
                </div>
              ))}
            </Card>

            <Card title="Verificación inicial" collapsible defaultOpen={false}>
              <div className="ci-kv"><span>Problema correcto</span><b>{datos.verificacion.problema_correcto ?? '—'}</b></div>
              <div className="ci-kv"><span>Puede diagnosticar</span><b>{datos.verificacion.puede_diagnosticar ?? '—'}</b></div>
              <div className="ci-kv"><span>Urgente</span><b>{datos.verificacion.es_urgente ? `Sí (${datos.verificacion.tipo_urgencia ?? '—'})` : 'No'}</b></div>
              <div className="ci-kv"><span>Resuelve en visita</span><b>{datos.verificacion.resuelve_en_visita ?? '—'}</b></div>
            </Card>

            <Card title="Causa raíz" collapsible defaultOpen={false}>
              <div className="ci-kv"><span>Origen</span><b>{datos.causa_raiz.origen ?? '—'}</b></div>
              <div className="ci-kv"><span>Reincidencia</span><b>{datos.causa_raiz.reincidencia ? 'Sí' : 'No'}</b></div>
            </Card>

            <Card title="Diagnóstico" collapsible defaultOpen>
              <div className="ci-kv"><span>Corresponde</span><b>{datos.diagnostico.corresponde_reparacion ?? '—'}</b></div>
              <div className="ci-kv"><span>Resuelto en visita</span><b>{datos.diagnostico.resuelto_en_visita ? 'Sí' : 'No'}</b></div>
              <div className="ci-kv"><span>Subcontrato</span><b>{datos.diagnostico.requiere_subcontrato ? (datos.diagnostico.subcontrato_ejecutor || 'Sí') : 'No'}</b></div>
            </Card>

            <Card title="Cierre" collapsible defaultOpen={false}>
              <div className="ci-kv"><span>Firma</span><b>{datos.cierre.firma_propietario ? 'Sí' : (datos.cierre.propietario_no_firma ? 'Se negó' : '—')}</b></div>
              <div className="ci-kv"><span>CSAT</span><b>{datos.cierre.csat ? `${datos.cierre.csat}/5` : '—'}</b></div>
            </Card>

            {errorGuardar && (
              <div className="ci-banner danger">{errorGuardar}</div>
            )}

            <button
              className="ci-btn primary full"
              onClick={guardarInspeccion}
              disabled={guardando}
            >
              {guardando ? 'Guardando…' : '💾 Guardar inspección'}
            </button>
          </section>
        )}
      </main>

      {/* ── Navegación inferior ── */}
      {seccionActual > 0 && seccionActual < SECCIONES.length - 1 && (
        <footer className="ci-footer">
          <button type="button" className="ci-btn" onClick={anterior}>← Anterior</button>
          <button type="button" className="ci-btn primary" onClick={siguiente}>Siguiente →</button>
        </footer>
      )}
      {seccionActual === SECCIONES.length - 1 && (
        <footer className="ci-footer">
          <button type="button" className="ci-btn" onClick={anterior}>← Anterior</button>
        </footer>
      )}
    </div>
  );
}
