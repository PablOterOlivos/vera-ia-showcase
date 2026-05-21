import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { NOTIF_TIPOS, tipoConConfig, AUDIENCIAS } from '../../lib/notifTipos';
import './admin.css';

const RX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Valores demo para previsualizar la plantilla con datos realistas. Si la
// variable no aparece aquí, en el preview se muestra como [nombre_var].
const DEMO_VARS = {
  nombre_cliente:    'Pablo Otero',
  nombre_propietario:'Pablo Otero',
  nombre_supervisor: 'Carlos Méndez',
  nombre_maestro:    'Juan Pérez',
  codigo_vivienda:   'LA-001',
  mantencion:        'Limpieza de canaletas',
  fecha_proxima:     '15 de mayo de 2026',
  fecha_visita:      'martes 20 de mayo, 10:30 hs',
  manual_url:        'https://ia-vera.com/manual/LA-001',
  folio:             'PV-0042',
  partida:           'Plomería',
  monto:             '$ 245.000 CLP',
  observaciones:     'Aprobado sin ajustes.',
  descripcion:       'Filtración bajo el lavaplatos de la cocina.',
};

function aplicarVars(texto, vars = DEMO_VARS) {
  if (!texto) return '';
  return texto.replace(/\{(\w+)\}/g, (_, k) =>
    vars[k] !== undefined ? vars[k] : `[${k}]`
  );
}

export default function AdminNotificaciones() {
  const { ejecutivo } = useAuth();
  const [configs,  setConfigs]  = useState({});  // {tipo_key: row}
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState(null);
  const [tab,      setTab]      = useState('config');
  const [editando, setEditando] = useState(null);  // tipo_key

  const inmId = ejecutivo?.inmobiliaria_id;

  const cargar = useCallback(async () => {
    if (!inmId) return;
    setLoading(true); setError(null);
    try {
      const { data, error: err } = await supabase
        .from('notif_config')
        .select('*')
        .eq('inmobiliaria_id', inmId);
      if (err) throw err;
      const map = {};
      (data ?? []).forEach(c => { map[c.tipo_key] = c; });
      setConfigs(map);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [inmId]);

  useEffect(() => { cargar(); }, [cargar]);

  // Upsert cambio puntual a la fila del tipo. Si no existe, la crea.
  async function upsertCfg(tipoKey, patch) {
    const cur = configs[tipoKey];
    const next = {
      inmobiliaria_id: inmId,
      tipo_key:        tipoKey,
      activo:          cur?.activo ?? true,
      canales:         cur?.canales ?? NOTIF_TIPOS.find(t => t.key === tipoKey)?.canales_default ?? { email: true, inapp: true },
      destinatarios_extra: cur?.destinatarios_extra ?? [],
      frecuencia:      cur?.frecuencia ?? 'instantaneo',
      plantilla_asunto: cur?.plantilla_asunto ?? null,
      plantilla_cuerpo: cur?.plantilla_cuerpo ?? null,
      regla_condicion: cur?.regla_condicion ?? null,
      horario_envio:   cur?.horario_envio ?? null,
      dia_envio:       cur?.dia_envio ?? null,
      ...patch,
    };
    const { data, error: err } = await supabase
      .from('notif_config')
      .upsert(next, { onConflict: 'inmobiliaria_id,tipo_key' })
      .select()
      .single();
    if (err) { alert('No se pudo guardar: ' + err.message); return; }
    setConfigs(p => ({ ...p, [tipoKey]: data }));
  }

  if (!inmId) return <div className="adm-empty"><p>Tu cuenta no tiene una inmobiliaria asignada.</p></div>;
  if (loading) return <div className="adm-loading">Cargando configuración…</div>;
  if (error)   return <div className="adm-error">⚠ {error} <button type="button" onClick={cargar} style={{marginLeft:8}}>Reintentar</button></div>;

  const tipoEditando = editando ? NOTIF_TIPOS.find(t => t.key === editando) : null;
  const cfgEditando  = editando ? configs[editando] : null;
  const efectivo     = tipoEditando ? tipoConConfig(tipoEditando, cfgEditando) : null;

  return (
    <div>
      {/* ── Tabs ── */}
      <div className="adm-toolbar">
        <div className="adm-toolbar-left">
          <div className="adm-tabs">
            <button
              type="button"
              className={`adm-tab${tab === 'config' ? ' active' : ''}`}
              onClick={() => setTab('config')}
            >
              Configuración
            </button>
            <button
              type="button"
              className={`adm-tab${tab === 'logs' ? ' active' : ''}`}
              onClick={() => setTab('logs')}
            >
              Logs de envíos
            </button>
          </div>
        </div>
      </div>

      {tab === 'config' && (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Tipo</th>
                <th>Audiencia</th>
                <th>Canales</th>
                <th>Frecuencia</th>
                <th>CC extras</th>
                <th>Estado</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {NOTIF_TIPOS.map(tipo => {
                const cfg = configs[tipo.key];
                const ef  = tipoConConfig(tipo, cfg);
                const canalesActivos = Object.entries(ef.canales || {})
                  .filter(([, on]) => on)
                  .map(([k]) => k);
                return (
                  <tr key={tipo.key}>
                    <td>
                      <strong>{tipo.icono} {tipo.nombre}</strong>
                      <div className="adm-meta">{tipo.descripcion}</div>
                    </td>
                    <td>
                      {tipo.audiencia_default.map(a => AUDIENCIAS[a] || a).join(' · ')}
                    </td>
                    <td>
                      {canalesActivos.length === 0
                        ? <span style={{color:'var(--ink-400)'}}>—</span>
                        : canalesActivos.map(c => (
                            <span key={c} className="adm-badge tipo" style={{marginRight:4}}>{c}</span>
                          ))
                      }
                    </td>
                    <td>{ef.frecuencia}</td>
                    <td>
                      {ef.destinatarios_extra.length === 0
                        ? <span style={{color:'var(--ink-400)'}}>—</span>
                        : <span>{ef.destinatarios_extra.length} email{ef.destinatarios_extra.length === 1 ? '' : 's'}</span>
                      }
                    </td>
                    <td>
                      <label className="adm-switch">
                        <input
                          type="checkbox"
                          checked={ef.activo}
                          onChange={e => upsertCfg(tipo.key, { activo: e.target.checked })}
                        />
                        <span>{ef.activo ? 'Activo' : 'Pausado'}</span>
                      </label>
                    </td>
                    <td className="adm-acciones">
                      <button type="button" className="btn-secondary btn-sm" onClick={() => setEditando(tipo.key)}>
                        Editar
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'logs' && <LogsTab inmId={inmId} />}

      {/* ── Modal Editar ── */}
      {editando && tipoEditando && (
        <ModalEditar
          tipo={tipoEditando}
          efectivo={efectivo}
          onClose={() => setEditando(null)}
          onSave={async (patch) => {
            await upsertCfg(editando, patch);
            setEditando(null);
          }}
        />
      )}
    </div>
  );
}

// ── Modal de edición de un tipo ────────────────────────────────────────
function ModalEditar({ tipo, efectivo, onClose, onSave }) {
  const [activo, setActivo] = useState(efectivo.activo);
  const [canales, setCanales] = useState(efectivo.canales);
  const [emails, setEmails] = useState(efectivo.destinatarios_extra);
  const [emailInput, setEmailInput] = useState('');
  const [frecuencia, setFrecuencia] = useState(efectivo.frecuencia);
  const [horario, setHorario] = useState(efectivo.horario_envio || '09:00');
  const [diaEnvio, setDiaEnvio] = useState(efectivo.dia_envio ?? 0);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState(null);

  // Plantilla editable (B3.2). El estado guarda EL TEXTO MOSTRADO; al
  // guardar comparamos con el default y persistimos null si coincide
  // (así seguimos heredando el default si lo cambiamos en el catálogo).
  const [asunto, setAsunto] = useState(efectivo.plantilla_asunto);
  const [cuerpo, setCuerpo] = useState(efectivo.plantilla_cuerpo);
  const [verPreview, setVerPreview] = useState(false);
  const refAsunto = useRef(null);
  const refCuerpo = useRef(null);
  const ultimoFocus = useRef('cuerpo'); // 'asunto' | 'cuerpo'

  const esPersonalizada =
    asunto !== tipo.plantilla_asunto_default ||
    cuerpo !== tipo.plantilla_cuerpo_default;

  // G12 — detectar variables {nombre_var} usadas en la plantilla que NO
  // existen en el catálogo del tipo. Estas se mostrarían como string vacío
  // en el email real (data perdida) o como [nombre_var] en el preview.
  // Mostramos un warning para que el admin las corrija o las quite.
  const variablesValidas = (tipo.variables || []).map(v => v.key);
  const usadas = useMemo(() => {
    const re = /\{([a-z_][a-z0-9_]*)\}/gi;
    const set = new Set();
    const texto = (asunto || '') + '\n' + (cuerpo || '');
    let m;
    while ((m = re.exec(texto)) !== null) set.add(m[1]);
    return [...set];
  }, [asunto, cuerpo]);
  const invalidas = usadas.filter(k => !variablesValidas.includes(k));

  // Inserta {variable} en el último input enfocado, en la posición del cursor.
  function insertarVariable(varKey) {
    const token = `{${varKey}}`;
    const ref = ultimoFocus.current === 'asunto' ? refAsunto : refCuerpo;
    const setter = ultimoFocus.current === 'asunto' ? setAsunto : setCuerpo;
    const valActual = ultimoFocus.current === 'asunto' ? asunto : cuerpo;
    const el = ref.current;
    if (!el) {
      setter((valActual || '') + token);
      return;
    }
    const ini = el.selectionStart ?? valActual.length;
    const fin = el.selectionEnd ?? valActual.length;
    const next = (valActual || '').slice(0, ini) + token + (valActual || '').slice(fin);
    setter(next);
    // Devolver el foco y posicionar cursor justo después del token.
    requestAnimationFrame(() => {
      el.focus();
      const pos = ini + token.length;
      try { el.setSelectionRange(pos, pos); } catch (_) {}
    });
  }

  function restaurarDefault() {
    setAsunto(tipo.plantilla_asunto_default);
    setCuerpo(tipo.plantilla_cuerpo_default);
  }

  function agregarEmail() {
    const e = emailInput.trim().toLowerCase();
    if (!RX_EMAIL.test(e)) { setErr('Email inválido'); return; }
    if (emails.includes(e)) { setErr('Ya está en la lista'); return; }
    setEmails([...emails, e]);
    setEmailInput('');
    setErr(null);
  }

  function quitarEmail(e) {
    setEmails(emails.filter(x => x !== e));
  }

  async function guardar() {
    setSaving(true); setErr(null);
    try {
      // Si el texto coincide con el default del catálogo, persistimos null
      // para seguir heredando el default si más adelante lo cambiamos.
      const asuntoSave =
        asunto && asunto.trim() && asunto !== tipo.plantilla_asunto_default
          ? asunto
          : null;
      const cuerpoSave =
        cuerpo && cuerpo.trim() && cuerpo !== tipo.plantilla_cuerpo_default
          ? cuerpo
          : null;
      await onSave({
        activo,
        canales,
        destinatarios_extra: emails,
        frecuencia,
        horario_envio: frecuencia === 'instantaneo' ? null : horario,
        dia_envio:     frecuencia === 'semanal'     ? diaEnvio : null,
        plantilla_asunto: asuntoSave,
        plantilla_cuerpo: cuerpoSave,
      });
    } catch (e) {
      setErr(e.message);
      setSaving(false);
    }
  }

  return (
    <div className="adm-overlay" onClick={onClose}>
      <div className="adm-modal" onClick={e => e.stopPropagation()}>
        <div className="adm-modal-header">
          <h2>{tipo.icono} {tipo.nombre}</h2>
          <button type="button" className="btn-cerrar" onClick={onClose}>✕</button>
        </div>
        <div className="adm-form">
          <p style={{fontSize:13, color:'var(--text-muted)', marginBottom:16}}>{tipo.descripcion}</p>

          {/* Audiencia (solo lectura) */}
          <div className="form-group">
            <label>Audiencia</label>
            <div style={{fontSize:13, color:'var(--text-soft)', padding:'6px 0'}}>
              {tipo.audiencia_default.map(a => AUDIENCIAS[a] || a).join(' · ')}
              <span style={{color:'var(--ink-400)', marginLeft:8, fontSize:11}}>
                (definida por tipo · no editable)
              </span>
            </div>
          </div>

          {/* Activo */}
          <div className="form-group">
            <label className="adm-switch">
              <input type="checkbox" checked={activo} onChange={e => setActivo(e.target.checked)} />
              <span>Activo · {activo ? 'envía notificaciones' : 'pausado'}</span>
            </label>
          </div>

          {/* Canales */}
          <div className="form-group">
            <label>Canales</label>
            <div style={{display:'flex', gap:14, flexWrap:'wrap'}}>
              {[
                { key: 'email', label: 'Email' },
                { key: 'inapp', label: 'Notificación in-app' },
              ].map(c => (
                <label key={c.key} className="adm-switch">
                  <input
                    type="checkbox"
                    checked={!!canales[c.key]}
                    onChange={e => setCanales({ ...canales, [c.key]: e.target.checked })}
                  />
                  <span>{c.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Frecuencia */}
          <div className="form-group">
            <label>Frecuencia</label>
            <select value={frecuencia} onChange={e => setFrecuencia(e.target.value)}>
              <option value="instantaneo">Instantáneo · al ocurrir el evento</option>
              <option value="diario">Diario · agrupado a una hora fija</option>
              <option value="semanal">Semanal · un día y hora fija</option>
            </select>
            {frecuencia !== 'instantaneo' && (
              <div className="form-grid" style={{marginTop:8}}>
                <div className="form-group">
                  <label>Hora de envío</label>
                  <input type="time" value={horario} onChange={e => setHorario(e.target.value)} />
                </div>
                {frecuencia === 'semanal' && (
                  <div className="form-group">
                    <label>Día</label>
                    <select value={diaEnvio} onChange={e => setDiaEnvio(Number(e.target.value))}>
                      <option value={0}>Lunes</option>
                      <option value={1}>Martes</option>
                      <option value={2}>Miércoles</option>
                      <option value={3}>Jueves</option>
                      <option value={4}>Viernes</option>
                      <option value={5}>Sábado</option>
                      <option value={6}>Domingo</option>
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* CC extras */}
          <div className="form-group">
            <label>Destinatarios extras (CC)</label>
            <p style={{fontSize:11.5, color:'var(--text-muted)', margin:'0 0 8px'}}>
              Estos emails reciben copia de cada notificación de este tipo. Útil para que un superior se entere de eventos críticos.
            </p>
            <div style={{display:'flex', gap:6, marginBottom:8}}>
              <input
                type="email"
                value={emailInput}
                onChange={e => setEmailInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); agregarEmail(); } }}
                placeholder="email@inmobiliaria.cl"
                style={{flex:1}}
              />
              <button type="button" className="btn-secondary" onClick={agregarEmail}>+ Agregar</button>
            </div>
            {emails.length > 0 && (
              <div style={{display:'flex', flexWrap:'wrap', gap:6}}>
                {emails.map(e => (
                  <span key={e} className="adm-badge tipo" style={{display:'inline-flex', alignItems:'center', gap:6}}>
                    {e}
                    <button type="button" onClick={() => quitarEmail(e)}
                      style={{background:'none', border:0, cursor:'pointer', color:'inherit', padding:0}}>
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* ── Plantilla del email (B3.2 — editor) ── */}
          <div className="form-group">
            <div style={{display:'flex', alignItems:'center', justifyContent:'space-between', gap:8, marginBottom:6}}>
              <label style={{margin:0}}>Plantilla del email</label>
              <div style={{display:'flex', alignItems:'center', gap:8}}>
                <span
                  style={{
                    fontSize:11,
                    padding:'2px 8px',
                    borderRadius:10,
                    background: esPersonalizada ? 'rgba(255,100,40,0.10)' : 'var(--bg-muted)',
                    color: esPersonalizada ? 'var(--vera-orange)' : 'var(--text-muted)',
                    border: '0.5px solid var(--border-200)',
                    fontWeight: 600,
                  }}
                  title={esPersonalizada
                    ? 'Esta inmobiliaria tiene una versión propia de la plantilla.'
                    : 'Está usando la plantilla por defecto del sistema.'}
                >
                  {esPersonalizada ? '✏ Personalizada' : '✓ Default'}
                </span>
                {esPersonalizada && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={restaurarDefault}
                    title="Volver a la plantilla por defecto del sistema"
                  >
                    Restaurar default
                  </button>
                )}
              </div>
            </div>
            <p style={{fontSize:11.5, color:'var(--text-muted)', margin:'0 0 10px'}}>
              Haz clic en una variable para insertarla donde tengas el cursor.
              Soporta <strong>**negrita**</strong> con asteriscos y saltos de línea.
            </p>

            {/* Variables clickeables */}
            <div style={{display:'flex', flexWrap:'wrap', gap:6, marginBottom:10}}>
              {tipo.variables.map(v => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => insertarVariable(v.key)}
                  title={v.desc}
                  style={{
                    background:'var(--bg-card)',
                    border:'0.5px solid var(--border-200)',
                    borderRadius:4,
                    padding:'3px 8px',
                    fontSize:11.5,
                    fontFamily:'ui-monospace, Menlo, monospace',
                    cursor:'pointer',
                    color:'var(--vera-orange)',
                  }}
                >
                  + {`{${v.key}}`}
                </button>
              ))}
            </div>

            {/* Asunto */}
            <div style={{marginBottom:10}}>
              <label style={{fontSize:11, fontWeight:700, textTransform:'uppercase', letterSpacing:'0.05em', color:'var(--text-muted)'}}>
                Asunto
              </label>
              <input
                ref={refAsunto}
                type="text"
                value={asunto || ''}
                onChange={e => setAsunto(e.target.value)}
                onFocus={() => { ultimoFocus.current = 'asunto'; }}
                placeholder={tipo.plantilla_asunto_default}
                style={{width:'100%', fontFamily:'ui-monospace, Menlo, monospace', fontSize:12.5}}
              />
            </div>

            {/* Cuerpo */}
            <div>
              <label style={{fontSize:11, fontWeight:700, textTransform:'uppercase', letterSpacing:'0.05em', color:'var(--text-muted)'}}>
                Cuerpo
              </label>
              <textarea
                ref={refCuerpo}
                value={cuerpo || ''}
                onChange={e => setCuerpo(e.target.value)}
                onFocus={() => { ultimoFocus.current = 'cuerpo'; }}
                placeholder={tipo.plantilla_cuerpo_default}
                rows={10}
                style={{
                  width:'100%',
                  fontFamily:'ui-monospace, Menlo, monospace',
                  fontSize:12.5,
                  lineHeight:1.5,
                  resize:'vertical',
                }}
              />
            </div>

            {/* G12 — Warning si hay variables {var} que no existen en el catálogo */}
            {invalidas.length > 0 && (
              <div style={{
                marginTop: 10,
                padding: '10px 12px',
                background: '#fef3c7',
                border: '0.5px solid #fbbf24',
                borderRadius: 8,
                fontSize: 12,
                color: '#78350f',
                lineHeight: 1.5,
              }}>
                ⚠ <strong>Variables que no existen:</strong> {invalidas.map(k => `{${k}}`).join(', ')}.
                {' '}Estas variables aparecerán vacías en el email real. Quitalas o usa una de las variables disponibles del listado de arriba.
              </div>
            )}

            {/* Vista previa con datos de ejemplo */}
            <div style={{marginTop:10}}>
              <button
                type="button"
                onClick={() => setVerPreview(p => !p)}
                style={{
                  background:'none',
                  border:0,
                  padding:0,
                  cursor:'pointer',
                  fontSize:12,
                  color:'var(--vera-orange)',
                  fontWeight:600,
                }}
              >
                {verPreview ? '▾ Ocultar vista previa' : '▸ Ver vista previa con datos de ejemplo'}
              </button>
              {verPreview && (
                <div style={{
                  marginTop:8,
                  padding:'12px 14px',
                  background:'var(--bg-muted)',
                  borderRadius:6,
                  border:'0.5px solid var(--border-200)',
                }}>
                  <div style={{fontSize:11, color:'var(--text-muted)', marginBottom:4}}>De: Vera.ia &lt;notificaciones@ia-vera.com&gt;</div>
                  <div style={{fontSize:13, fontWeight:700, color:'var(--text-strong)', marginBottom:10, paddingBottom:8, borderBottom:'0.5px solid var(--border-hairline)'}}>
                    {aplicarVars(asunto)}
                  </div>
                  <div style={{fontSize:13, color:'var(--text-soft)', whiteSpace:'pre-wrap', lineHeight:1.55}}>
                    {aplicarVars(cuerpo)
                      .split(/(\*\*[^*]+\*\*)/g)
                      .map((seg, i) =>
                        /^\*\*[^*]+\*\*$/.test(seg)
                          ? <strong key={i} style={{color:'var(--text-strong)'}}>{seg.slice(2, -2)}</strong>
                          : <React.Fragment key={i}>{seg}</React.Fragment>
                      )}
                  </div>
                  <div style={{marginTop:10, fontSize:10.5, color:'var(--text-muted)', fontStyle:'italic'}}>
                    Datos de ejemplo. Las variables se reemplazan con datos reales al enviar.
                  </div>
                </div>
              )}
            </div>
          </div>

          {err && <div className="form-error">{err}</div>}

          <div className="form-actions">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancelar</button>
            <button
              type="button"
              className="btn-primary"
              onClick={guardar}
              disabled={saving || invalidas.length > 0}
              title={invalidas.length > 0 ? 'Hay variables inválidas en la plantilla' : ''}
            >
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Tab "Logs de envíos" (B3.3.a) ──────────────────────────────────────
// Lectura de notif_log con filtros (tipo, canal, estado, búsqueda).
// RLS ya restringe por inmobiliaria; igual filtramos por inmId por
// claridad. Click en fila → modal con asunto/cuerpo/error completos.
function LogsTab({ inmId }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [fTipo, setFTipo] = useState('');
  const [fEstado, setFEstado] = useState('');
  const [fCanal, setFCanal] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [verLog, setVerLog] = useState(null); // log completo abierto en modal

  const cargar = useCallback(async () => {
    if (!inmId) return;
    setLoading(true); setError(null);
    try {
      let q = supabase
        .from('notif_log')
        .select('id, tipo_key, destinatario_email, canal, asunto, cuerpo, estado, error, caso_id, enviado_at')
        .eq('inmobiliaria_id', inmId)
        .order('enviado_at', { ascending: false })
        .limit(500);
      const { data, error: err } = await q;
      if (err) throw err;
      setLogs(data || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [inmId]);

  useEffect(() => { cargar(); }, [cargar]);

  // Filtrado client-side: el dataset es chico (≤500) y no justifica
  // round-trips en cada tecleo del input de búsqueda.
  const filtrados = logs.filter(l => {
    if (fTipo   && l.tipo_key !== fTipo)   return false;
    if (fEstado && l.estado   !== fEstado) return false;
    if (fCanal  && l.canal    !== fCanal)  return false;
    if (busqueda) {
      const t = busqueda.toLowerCase();
      const hay =
        (l.destinatario_email || '').toLowerCase().includes(t) ||
        (l.asunto || '').toLowerCase().includes(t);
      if (!hay) return false;
    }
    return true;
  });

  const tieneFiltros = !!(fTipo || fEstado || fCanal || busqueda);

  function limpiarFiltros() {
    setFTipo(''); setFEstado(''); setFCanal(''); setBusqueda('');
  }

  if (!inmId) return <div className="adm-empty"><p>Sin inmobiliaria.</p></div>;
  if (loading) return <div className="adm-loading">Cargando logs…</div>;
  if (error)   return <div className="adm-error">⚠ {error} <button type="button" onClick={cargar} style={{marginLeft:8}}>Reintentar</button></div>;

  return (
    <div>
      {/* Filtros */}
      <div className="adm-toolbar" style={{flexWrap:'wrap', gap:8}}>
        <input
          type="text"
          placeholder="Buscar por destinatario o asunto…"
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
          style={{flex:'1 1 240px', minWidth:220}}
        />
        <select value={fTipo} onChange={e => setFTipo(e.target.value)} style={{flex:'0 0 auto'}}>
          <option value="">Todos los tipos</option>
          {NOTIF_TIPOS.map(t => (
            <option key={t.key} value={t.key}>{t.icono} {t.nombre}</option>
          ))}
        </select>
        <select value={fEstado} onChange={e => setFEstado(e.target.value)} style={{flex:'0 0 auto'}}>
          <option value="">Todos los estados</option>
          <option value="enviado">Enviado</option>
          <option value="pendiente">Pendiente</option>
          <option value="fallo">Fallo</option>
        </select>
        <select value={fCanal} onChange={e => setFCanal(e.target.value)} style={{flex:'0 0 auto'}}>
          <option value="">Todos los canales</option>
          <option value="email">Email</option>
          <option value="inapp">In-app</option>
          <option value="sms">SMS</option>
          <option value="whatsapp">WhatsApp</option>
        </select>
        {tieneFiltros && (
          <button type="button" className="btn-secondary btn-sm" onClick={limpiarFiltros}>
            Limpiar
          </button>
        )}
        <button type="button" className="btn-secondary btn-sm" onClick={cargar} title="Refrescar">
          ↻ Refrescar
        </button>
      </div>

      {/* Tabla / vacío */}
      {filtrados.length === 0 && logs.length === 0 ? (
        <div className="adm-empty" style={{ padding: '60px 24px' }}>
          <div style={{fontSize:40, marginBottom:8}}>📜</div>
          <p style={{fontSize:15, fontWeight:600, color:'var(--text-strong)'}}>Sin envíos registrados todavía</p>
          <p style={{fontSize:13, color:'var(--text-muted)', maxWidth:480, margin:'4px auto'}}>
            Aquí vas a ver el registro de cada notificación enviada (a quién, cuándo, si llegó, si rebotó).
            Se llena automáticamente cuando ocurra el primer evento configurado en la pestaña anterior.
          </p>
        </div>
      ) : filtrados.length === 0 ? (
        <div className="adm-empty" style={{ padding: '40px 24px' }}>
          <p style={{fontSize:13, color:'var(--text-muted)'}}>
            Ningún envío coincide con los filtros aplicados.
          </p>
          <button type="button" className="btn-secondary btn-sm" onClick={limpiarFiltros} style={{marginTop:8}}>
            Limpiar filtros
          </button>
        </div>
      ) : (
        <>
          <div style={{fontSize:12, color:'var(--text-muted)', padding:'6px 4px'}}>
            {filtrados.length} de {logs.length} envío{logs.length === 1 ? '' : 's'}
            {logs.length === 500 && ' (mostrando los más recientes)'}
          </div>
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Tipo</th>
                  <th>Destinatario</th>
                  <th>Canal</th>
                  <th>Asunto</th>
                  <th>Estado</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map(l => {
                  const tipo = NOTIF_TIPOS.find(t => t.key === l.tipo_key);
                  return (
                    <tr key={l.id} style={{cursor:'pointer'}} onClick={() => setVerLog(l)}>
                      <td style={{whiteSpace:'nowrap', fontSize:12}}>
                        {new Date(l.enviado_at).toLocaleString('es-CL', {
                          day:'2-digit', month:'2-digit', year:'numeric',
                          hour:'2-digit', minute:'2-digit',
                        })}
                      </td>
                      <td>
                        {tipo ? `${tipo.icono} ${tipo.nombre}` : <code>{l.tipo_key}</code>}
                      </td>
                      <td style={{fontSize:12}}>
                        {l.destinatario_email || <span style={{color:'var(--ink-400)'}}>—</span>}
                      </td>
                      <td>
                        <span className="adm-badge tipo">{l.canal}</span>
                      </td>
                      <td style={{maxWidth:280, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap'}}>
                        {l.asunto || <span style={{color:'var(--ink-400)'}}>—</span>}
                      </td>
                      <td>
                        <BadgeEstado estado={l.estado} />
                      </td>
                      <td className="adm-acciones">
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={(e) => { e.stopPropagation(); setVerLog(l); }}
                        >
                          Ver
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {verLog && <ModalVerLog log={verLog} onClose={() => setVerLog(null)} />}
    </div>
  );
}

function BadgeEstado({ estado }) {
  const map = {
    enviado:   { color:'var(--sev-ok, #059669)',     bg:'rgba(16,185,129,0.10)', label:'Enviado'   },
    pendiente: { color:'#b45309',                    bg:'rgba(245,158,11,0.10)', label:'Pendiente' },
    fallo:     { color:'var(--sev-critico,#dc2626)', bg:'rgba(220,38,38,0.10)',  label:'Fallo'     },
  };
  const s = map[estado] || { color:'var(--text-muted)', bg:'var(--bg-muted)', label:estado };
  return (
    <span style={{
      fontSize:11,
      padding:'2px 8px',
      borderRadius:10,
      color: s.color,
      background: s.bg,
      fontWeight:600,
      whiteSpace:'nowrap',
    }}>
      {s.label}
    </span>
  );
}

function ModalVerLog({ log, onClose }) {
  const tipo = NOTIF_TIPOS.find(t => t.key === log.tipo_key);
  return (
    <div className="adm-overlay" onClick={onClose}>
      <div className="adm-modal" onClick={e => e.stopPropagation()}>
        <div className="adm-modal-header">
          <h2>{tipo?.icono} {tipo?.nombre || log.tipo_key}</h2>
          <button type="button" className="btn-cerrar" onClick={onClose}>✕</button>
        </div>
        <div className="adm-form">
          <div style={{display:'grid', gridTemplateColumns:'120px 1fr', gap:'8px 14px', fontSize:13, marginBottom:14}}>
            <strong style={{color:'var(--text-muted)'}}>Fecha</strong>
            <span>{new Date(log.enviado_at).toLocaleString('es-CL')}</span>
            <strong style={{color:'var(--text-muted)'}}>Para</strong>
            <span>{log.destinatario_email || '—'}</span>
            <strong style={{color:'var(--text-muted)'}}>Canal</strong>
            <span>{log.canal}</span>
            <strong style={{color:'var(--text-muted)'}}>Estado</strong>
            <span><BadgeEstado estado={log.estado} /></span>
            {log.caso_id && (<>
              <strong style={{color:'var(--text-muted)'}}>Caso</strong>
              <span><code>{log.caso_id}</code></span>
            </>)}
          </div>

          {log.error && (
            <div className="form-error" style={{marginBottom:14}}>
              <strong>Error:</strong> {log.error}
            </div>
          )}

          {log.asunto && (
            <div style={{marginBottom:10}}>
              <label style={{fontSize:11, fontWeight:700, textTransform:'uppercase', letterSpacing:'0.05em', color:'var(--text-muted)'}}>
                Asunto
              </label>
              <div style={{fontSize:13, fontWeight:600, color:'var(--text-strong)', padding:'4px 0'}}>
                {log.asunto}
              </div>
            </div>
          )}

          {log.cuerpo && (
            <div>
              <label style={{fontSize:11, fontWeight:700, textTransform:'uppercase', letterSpacing:'0.05em', color:'var(--text-muted)'}}>
                Cuerpo
              </label>
              <pre style={{
                whiteSpace:'pre-wrap',
                fontSize:12.5,
                fontFamily:'inherit',
                background:'var(--bg-muted)',
                padding:'12px 14px',
                borderRadius:6,
                margin:'4px 0 0',
                color:'var(--text-soft)',
                lineHeight:1.5,
                maxHeight:400,
                overflowY:'auto',
              }}>{log.cuerpo}</pre>
            </div>
          )}

          <div className="form-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
          </div>
        </div>
      </div>
    </div>
  );
}
