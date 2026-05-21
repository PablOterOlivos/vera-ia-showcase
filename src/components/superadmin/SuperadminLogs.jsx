// src/components/superadmin/SuperadminLogs.jsx
//
// Logs cross-inmobiliaria para soporte (Sprint C4).
// 3 tabs:
//  - Notificaciones: notif_log de TODAS las inmobiliarias.
//  - Consumo IA: consumo_tokens cross-tenant ordenable por costo.
//  - Eventos del sistema: placeholder con plan (necesita tabla
//    app_errors instrumentada).
//
// El RLS de notif_log y consumo_tokens ya autoriza a superadmin via
// current_user_is_admin() (que cubre rol='admin' y rol='superadmin').

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import InfoTip from '../shared/InfoTip';
import './SuperadminLogs.css';

const TIPO_NOTIF_LABELS = {
  recordatorio_mantencion: '🔔 Recordatorio mantención',
  cotizacion_aprobada:     '✅ Cotización aprobada',
  cotizacion_rechazada:    '❌ Cotización rechazada',
  qc_rechazado:            '🔧 QC rechazado',
  caso_critico_nuevo:      '🚨 Caso crítico',
  visita_programada:       '📅 Visita programada',
};

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('es-CL', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}
function fmtUSD(n) {
  return '$' + Number(n || 0).toFixed(4);
}

export default function SuperadminLogs() {
  const [tab, setTab] = useState('notif');
  return (
    <div>
      <div className="sl-tabs">
        <button type="button" className={`sl-tab${tab === 'notif' ? ' active' : ''}`} onClick={() => setTab('notif')}>
          📜 Notificaciones
        </button>
        <button type="button" className={`sl-tab${tab === 'tokens' ? ' active' : ''}`} onClick={() => setTab('tokens')}>
          🤖 Consumo IA
        </button>
        <button type="button" className={`sl-tab${tab === 'sistema' ? ' active' : ''}`} onClick={() => setTab('sistema')}>
          ⚙ Eventos del sistema
        </button>
      </div>

      {tab === 'notif'   && <TabNotificaciones />}
      {tab === 'tokens'  && <TabConsumoIA />}
      {tab === 'sistema' && <TabSistemaPlaceholder />}
    </div>
  );
}

// ── Tab 1: Notificaciones cross-inmobiliaria ────────────────────────────
function TabNotificaciones() {
  const [logs, setLogs]     = useState([]);
  const [inms, setInms]     = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);
  const [fInm,    setFInm]    = useState('');
  const [fEstado, setFEstado] = useState('');
  const [busqueda,setBusqueda]= useState('');
  const [verLog,  setVerLog]  = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [lgs, imm] = await Promise.all([
        supabase.from('notif_log')
          .select('id, inmobiliaria_id, tipo_key, destinatario_email, canal, asunto, cuerpo, estado, error, enviado_at')
          .order('enviado_at', { ascending: false })
          .limit(500),
        supabase.from('inmobiliarias').select('id, nombre_empresa'),
      ]);
      if (lgs.error) throw lgs.error;
      if (imm.error) throw imm.error;
      setLogs(lgs.data || []);
      setInms(imm.data || []);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const inmById = useMemo(() => new Map(inms.map(i => [i.id, i.nombre_empresa])), [inms]);

  const filtrados = logs.filter(l => {
    if (fInm    && l.inmobiliaria_id !== fInm)  return false;
    if (fEstado && l.estado !== fEstado)         return false;
    if (busqueda) {
      const t = busqueda.toLowerCase();
      const hay = (l.destinatario_email || '').toLowerCase().includes(t)
               || (l.asunto || '').toLowerCase().includes(t);
      if (!hay) return false;
    }
    return true;
  });

  function limpiarFiltros() {
    setFInm(''); setFEstado(''); setBusqueda('');
  }
  const tieneFiltros = !!(fInm || fEstado || busqueda);

  // Conteos para los KPI mini — DEBE estar antes de los early returns
  // (regla de hooks: el orden de hooks no puede cambiar entre renders).
  const stats = useMemo(() => {
    const enviados  = logs.filter(l => l.estado === 'enviado').length;
    const fallos    = logs.filter(l => l.estado === 'fallo').length;
    const pendientes= logs.filter(l => l.estado === 'pendiente').length;
    return { total: logs.length, enviados, fallos, pendientes };
  }, [logs]);

  if (loading) return <div className="sl-loading">Cargando logs…</div>;
  if (error)   return <div className="sl-error">⚠ {error} <button type="button" onClick={cargar}>Reintentar</button></div>;

  return (
    <div>
      <div className="sl-stats">
        <span><strong>{stats.total}</strong> total</span>
        <span style={{color:'#059669'}}>✓ {stats.enviados} enviados</span>
        <span style={{color:'#dc2626'}}>✗ {stats.fallos} fallos</span>
        <span style={{color:'#b45309'}}>⏳ {stats.pendientes} pendientes</span>
      </div>

      <div className="sl-toolbar">
        <input
          type="text"
          placeholder="Buscar destinatario o asunto…"
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
          style={{flex:'1 1 220px', minWidth:180}}
        />
        <select value={fInm} onChange={e => setFInm(e.target.value)}>
          <option value="">Todas las inmobiliarias</option>
          {inms.map(i => <option key={i.id} value={i.id}>{i.nombre_empresa}</option>)}
        </select>
        <select value={fEstado} onChange={e => setFEstado(e.target.value)}>
          <option value="">Todos los estados</option>
          <option value="enviado">Enviado</option>
          <option value="pendiente">Pendiente</option>
          <option value="fallo">Fallo</option>
        </select>
        {tieneFiltros && <button type="button" className="sl-btn-secondary" onClick={limpiarFiltros}>Limpiar</button>}
        <button type="button" className="sl-btn-secondary" onClick={cargar}>↻ Refrescar</button>
      </div>

      {filtrados.length === 0 ? (
        <div className="sl-empty">
          {logs.length === 0
            ? 'Sin envíos registrados todavía. Se llena cuando algún admin/cron dispare notificaciones.'
            : 'Ningún envío coincide con los filtros aplicados.'}
        </div>
      ) : (
        <>
          <div className="sl-result-count">{filtrados.length} de {logs.length} envíos</div>
          <div className="sl-table-wrap">
            <table className="sl-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Inmobiliaria</th>
                  <th>Tipo</th>
                  <th>Destinatario</th>
                  <th>Estado</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map(l => (
                  <tr key={l.id} onClick={() => setVerLog(l)} style={{cursor:'pointer'}}>
                    <td style={{whiteSpace:'nowrap', fontSize:11.5}}>{fmtDate(l.enviado_at)}</td>
                    <td style={{fontSize:12}}>{inmById.get(l.inmobiliaria_id) || '—'}</td>
                    <td>{TIPO_NOTIF_LABELS[l.tipo_key] || l.tipo_key}</td>
                    <td style={{fontSize:12}}>{l.destinatario_email || '—'}</td>
                    <td><BadgeEstado estado={l.estado} /></td>
                    <td><button type="button" className="sl-btn-secondary sl-btn-sm" onClick={e => { e.stopPropagation(); setVerLog(l); }}>Ver</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {verLog && <ModalVerLog log={verLog} inmName={inmById.get(verLog.inmobiliaria_id)} onClose={() => setVerLog(null)} />}
    </div>
  );
}

// ── Tab 2: Consumo IA cross-inmobiliaria ────────────────────────────────
function TabConsumoIA() {
  const [tokens, setTokens] = useState([]);
  const [inms,   setInms]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);
  const [fInm,    setFInm]    = useState('');
  const [fEndpoint, setFEndpoint] = useState('');

  const cargar = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      // Últimos 30 días para no traer todo
      const treintaDias = new Date();
      treintaDias.setDate(treintaDias.getDate() - 30);

      const [tks, imm] = await Promise.all([
        supabase.from('consumo_tokens')
          .select('id, inmobiliaria_id, endpoint, modelo, input_tokens, output_tokens, costo_usd, caso_id, created_at')
          .gte('created_at', treintaDias.toISOString())
          .order('created_at', { ascending: false })
          .limit(500),
        supabase.from('inmobiliarias').select('id, nombre_empresa'),
      ]);
      if (tks.error) throw tks.error;
      if (imm.error) throw imm.error;
      setTokens(tks.data || []);
      setInms(imm.data || []);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const inmById   = useMemo(() => new Map(inms.map(i => [i.id, i.nombre_empresa])), [inms]);
  const endpoints = useMemo(() => [...new Set(tokens.map(t => t.endpoint).filter(Boolean))].sort(), [tokens]);

  const filtrados = tokens.filter(t => {
    if (fInm      && t.inmobiliaria_id !== fInm) return false;
    if (fEndpoint && t.endpoint !== fEndpoint)    return false;
    return true;
  });

  const totalCosto = filtrados.reduce((acc, t) => acc + Number(t.costo_usd || 0), 0);
  const totalIn    = filtrados.reduce((acc, t) => acc + (t.input_tokens || 0), 0);
  const totalOut   = filtrados.reduce((acc, t) => acc + (t.output_tokens || 0), 0);

  if (loading) return <div className="sl-loading">Cargando consumo…</div>;
  if (error)   return <div className="sl-error">⚠ {error}</div>;

  return (
    <div>
      <div className="sl-stats">
        <span><strong>{filtrados.length}</strong> llamadas (30 días)</span>
        <span><strong>${totalCosto.toFixed(4)}</strong> USD</span>
        <span>{totalIn.toLocaleString('es-CL')} input · {totalOut.toLocaleString('es-CL')} output tokens</span>
      </div>

      <div className="sl-toolbar">
        <select value={fInm} onChange={e => setFInm(e.target.value)}>
          <option value="">Todas las inmobiliarias</option>
          {inms.map(i => <option key={i.id} value={i.id}>{i.nombre_empresa}</option>)}
        </select>
        <select value={fEndpoint} onChange={e => setFEndpoint(e.target.value)}>
          <option value="">Todos los endpoints</option>
          {endpoints.map(e => <option key={e} value={e}>{e}</option>)}
        </select>
        <button type="button" className="sl-btn-secondary" onClick={cargar}>↻ Refrescar</button>
      </div>

      {filtrados.length === 0 ? (
        <div className="sl-empty">Sin llamadas en los últimos 30 días con esos filtros.</div>
      ) : (
        <div className="sl-table-wrap">
          <table className="sl-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Inmobiliaria</th>
                <th>Endpoint <InfoTip term="endpoint" /></th>
                <th>Modelo</th>
                <th style={{textAlign:'right'}} title="Tokens de entrada — texto que enviamos a la IA">Input <InfoTip term="tokens" /></th>
                <th style={{textAlign:'right'}} title="Tokens de salida — respuesta que devuelve la IA">Output</th>
                <th style={{textAlign:'right'}}>Costo USD</th>
                <th>Caso</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map(t => (
                <tr key={t.id}>
                  <td style={{whiteSpace:'nowrap', fontSize:11.5}}>{fmtDate(t.created_at)}</td>
                  <td style={{fontSize:12}}>{inmById.get(t.inmobiliaria_id) || '—'}</td>
                  <td><code style={{fontSize:11}}>{t.endpoint}</code></td>
                  <td style={{fontSize:11.5, color:'var(--text-muted)'}}>{t.modelo || '—'}</td>
                  <td style={{textAlign:'right', fontFamily:'ui-monospace, Menlo, monospace', fontSize:11.5}}>{(t.input_tokens || 0).toLocaleString('es-CL')}</td>
                  <td style={{textAlign:'right', fontFamily:'ui-monospace, Menlo, monospace', fontSize:11.5}}>{(t.output_tokens || 0).toLocaleString('es-CL')}</td>
                  <td style={{textAlign:'right', fontWeight:600, color:'var(--vera-orange)'}}>{fmtUSD(t.costo_usd)}</td>
                  <td style={{fontSize:11}}>{t.caso_id ? <code>{t.caso_id.slice(0,8)}…</code> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── Tab 3: Eventos del sistema (app_errors) ─────────────────────────────
// Lectura de la tabla app_errors. Frontend reporta automáticamente via
// window.onerror + unhandledrejection (src/lib/errorReporter.js).
function TabSistemaPlaceholder() {
  const [errores, setErrores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);
  const [fSev,    setFSev]    = useState('');
  const [fFuente, setFFuente] = useState('');
  const [fSinResolver, setFSinResolver] = useState(true);
  const [verErr, setVerErr]   = useState(null);
  const [health, setHealth]   = useState(null);
  const [healthLoading, setHealthLoading] = useState(false);

  const checkHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const r = await fetch('/api/cotizacion-notify?health=1');
      const data = await r.json();
      setHealth(data);
    } catch (e) {
      setHealth({ error: e.message });
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => { checkHealth(); }, [checkHealth]);

  const cargar = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      let q = supabase.from('app_errors')
        .select('id, ocurrido_at, fuente, severidad, mensaje, stack, url, user_id, inmobiliaria_id, contexto, resuelto')
        .order('ocurrido_at', { ascending: false })
        .limit(500);
      if (fSinResolver) q = q.eq('resuelto', false);
      const { data, error: err } = await q;
      if (err) throw err;
      setErrores(data || []);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [fSinResolver]);

  useEffect(() => { cargar(); }, [cargar]);

  const filtrados = errores.filter(e => {
    if (fSev    && e.severidad !== fSev)    return false;
    if (fFuente && e.fuente    !== fFuente) return false;
    return true;
  });

  async function marcarResuelto(id) {
    if (!window.confirm('¿Marcar este error como resuelto?')) return;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error: err } = await supabase.from('app_errors')
        .update({ resuelto: true, resuelto_at: new Date().toISOString(), resuelto_por: user?.id })
        .eq('id', id);
      if (err) throw err;
      cargar();
    } catch (e) { alert('Error: ' + e.message); }
  }

  if (loading) return <div className="sl-loading">Cargando errores…</div>;
  if (error)   return <div className="sl-error">⚠ {error}</div>;

  return (
    <div>
      {/* Health check de servicios externos */}
      <HealthCard health={health} loading={healthLoading} onRefresh={checkHealth} />

      <div className="sl-stats">
        <span><strong>{errores.length}</strong> total{fSinResolver ? ' (sin resolver)' : ''}</span>
        <span style={{color:'#dc2626'}}>✗ {errores.filter(e => e.severidad === 'error').length} errores</span>
        <span style={{color:'#b45309'}}>⚠ {errores.filter(e => e.severidad === 'warning').length} warnings</span>
      </div>

      <div className="sl-toolbar">
        <select value={fFuente} onChange={e => setFFuente(e.target.value)}>
          <option value="">Todas las fuentes</option>
          <option value="frontend">Frontend</option>
          <option value="backend">Backend</option>
          <option value="edge">Edge function</option>
          <option value="cron">Cron</option>
        </select>
        <select value={fSev} onChange={e => setFSev(e.target.value)}>
          <option value="">Todas las severidades</option>
          <option value="error">Error</option>
          <option value="warning">Warning</option>
          <option value="info">Info</option>
        </select>
        <label style={{display:'flex', alignItems:'center', gap:6, fontSize:12, color:'var(--text-soft)'}}>
          <input type="checkbox" checked={fSinResolver} onChange={e => setFSinResolver(e.target.checked)} />
          Solo sin resolver
        </label>
        <button type="button" className="sl-btn-secondary" onClick={cargar}>↻ Refrescar</button>
      </div>

      {filtrados.length === 0 ? (
        <div className="sl-empty">
          {errores.length === 0
            ? 'Sin errores registrados todavía. Se llenará automáticamente cuando algún componente lance una excepción no capturada.'
            : 'Ningún error coincide con los filtros aplicados.'}
        </div>
      ) : (
        <div className="sl-table-wrap">
          <table className="sl-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Fuente</th>
                <th>Sev</th>
                <th>Mensaje</th>
                <th>URL</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map(e => (
                <tr key={e.id} onClick={() => setVerErr(e)} style={{cursor:'pointer'}}>
                  <td style={{whiteSpace:'nowrap', fontSize:11.5}}>{fmtDate(e.ocurrido_at)}</td>
                  <td><code style={{fontSize:11}}>{e.fuente}</code></td>
                  <td><BadgeSeveridad severidad={e.severidad} /></td>
                  <td style={{maxWidth:340, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap'}}>{e.mensaje}</td>
                  <td style={{fontSize:11, color:'var(--text-muted)', maxWidth:200, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap'}}>
                    {e.url ? (e.url.replace(/^https?:\/\/[^/]+/, '') || '/') : '—'}
                  </td>
                  <td>
                    <button type="button" className="sl-btn-secondary sl-btn-sm" onClick={ev => { ev.stopPropagation(); marcarResuelto(e.id); }}>
                      Resuelto
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {verErr && <ModalVerError err={verErr} onClose={() => setVerErr(null)} />}
    </div>
  );
}

function BadgeSeveridad({ severidad }) {
  const map = {
    error:   { color:'#dc2626', bg:'rgba(220,38,38,0.10)', label:'Error' },
    warning: { color:'#b45309', bg:'rgba(245,158,11,0.10)', label:'Warning' },
    info:    { color:'#0284c7', bg:'rgba(2,132,199,0.10)', label:'Info' },
  };
  const s = map[severidad] || { color:'var(--text-muted)', bg:'var(--bg-muted)', label:severidad };
  return (
    <span style={{
      fontSize:10.5, padding:'2px 8px', borderRadius:10,
      color:s.color, background:s.bg, fontWeight:700, whiteSpace:'nowrap',
    }}>{s.label}</span>
  );
}

function ModalVerError({ err, onClose }) {
  return (
    <div className="sl-overlay" onClick={onClose}>
      <div className="sl-modal" onClick={e => e.stopPropagation()}>
        <div className="sl-modal-header">
          <h2><BadgeSeveridad severidad={err.severidad} /> {err.fuente}</h2>
          <button type="button" className="sl-btn-cerrar" onClick={onClose}>✕</button>
        </div>
        <div className="sl-modal-body">
          <div className="sl-meta-grid">
            <strong>Fecha</strong><span>{fmtDate(err.ocurrido_at)}</span>
            {err.url && (<><strong>URL</strong><span style={{fontSize:11.5, wordBreak:'break-all'}}>{err.url}</span></>)}
            {err.user_id && (<><strong>User ID</strong><span style={{fontSize:11.5, fontFamily:'ui-monospace, Menlo, monospace'}}>{err.user_id}</span></>)}
          </div>

          <div style={{marginTop:14}}>
            <label className="sl-label">Mensaje</label>
            <div className="sl-error-block">{err.mensaje}</div>
          </div>

          {err.stack && (
            <div style={{marginTop:8}}>
              <label className="sl-label">Stack</label>
              <pre className="sl-cuerpo" style={{fontFamily:'ui-monospace, Menlo, monospace', fontSize:11}}>{err.stack}</pre>
            </div>
          )}

          {err.contexto && Object.keys(err.contexto).length > 0 && (
            <div style={{marginTop:8}}>
              <label className="sl-label">Contexto</label>
              <pre className="sl-cuerpo" style={{fontSize:11}}>{JSON.stringify(err.contexto, null, 2)}</pre>
            </div>
          )}

          <div className="sl-modal-actions">
            <button type="button" className="sl-btn-secondary" onClick={onClose}>Cerrar</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Helpers compartidos ─────────────────────────────────────────────────
function BadgeEstado({ estado }) {
  const map = {
    enviado:   { color:'#059669', bg:'rgba(16,185,129,0.10)',  label:'Enviado' },
    pendiente: { color:'#b45309', bg:'rgba(245,158,11,0.10)', label:'Pendiente' },
    fallo:     { color:'#dc2626', bg:'rgba(220,38,38,0.10)',  label:'Fallo' },
  };
  const s = map[estado] || { color:'var(--text-muted)', bg:'var(--bg-muted)', label:estado };
  return (
    <span style={{
      fontSize:11, padding:'2px 8px', borderRadius:10,
      color: s.color, background: s.bg, fontWeight:600, whiteSpace:'nowrap',
    }}>{s.label}</span>
  );
}

function ModalVerLog({ log, inmName, onClose }) {
  return (
    <div className="sl-overlay" onClick={onClose}>
      <div className="sl-modal" onClick={e => e.stopPropagation()}>
        <div className="sl-modal-header">
          <h2>{TIPO_NOTIF_LABELS[log.tipo_key] || log.tipo_key}</h2>
          <button type="button" className="sl-btn-cerrar" onClick={onClose}>✕</button>
        </div>
        <div className="sl-modal-body">
          <div className="sl-meta-grid">
            <strong>Fecha</strong><span>{fmtDate(log.enviado_at)}</span>
            <strong>Inmobiliaria</strong><span>{inmName || log.inmobiliaria_id}</span>
            <strong>Para</strong><span>{log.destinatario_email || '—'}</span>
            <strong>Canal</strong><span>{log.canal}</span>
            <strong>Estado</strong><span><BadgeEstado estado={log.estado} /></span>
          </div>

          {log.error && (
            <div className="sl-error-block">
              <strong>Error:</strong> {log.error}
            </div>
          )}

          {log.asunto && (
            <div style={{marginTop:14}}>
              <label className="sl-label">Asunto</label>
              <div style={{fontSize:13, fontWeight:600, color:'var(--text-strong)', padding:'4px 0'}}>{log.asunto}</div>
            </div>
          )}

          {log.cuerpo && (
            <div style={{marginTop:8}}>
              <label className="sl-label">Cuerpo</label>
              <pre className="sl-cuerpo">{log.cuerpo}</pre>
            </div>
          )}

          <div className="sl-modal-actions">
            <button type="button" className="sl-btn-secondary" onClick={onClose}>Cerrar</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Health card: estado en vivo de servicios externos ─────────────────
function HealthCard({ health, loading, onRefresh }) {
  if (!health) {
    return (
      <div style={{
        padding: '12px 16px', marginBottom: 12,
        background: 'var(--bg-card)', border: '0.5px solid var(--border-200)',
        borderRadius: 10, fontSize: 12, color: 'var(--text-muted)',
      }}>
        {loading ? '🔄 Verificando servicios externos…' : 'Sin datos de health.'}
      </div>
    );
  }

  const servicios = [
    { key: 'supabase',  label: 'Supabase',  desc: 'Base de datos' },
    { key: 'resend',    label: 'Resend',    desc: 'Envío de emails' },
    { key: 'anthropic', label: 'Anthropic', desc: 'Claude AI' },
  ];
  const allOk = servicios.every(s => health[s.key]?.status === 'ok');

  return (
    <div style={{
      padding: '14px 16px', marginBottom: 14,
      background: allOk ? 'rgba(16,185,129,0.06)' : 'rgba(220,38,38,0.06)',
      border: `0.5px solid ${allOk ? 'rgba(16,185,129,0.30)' : 'rgba(220,38,38,0.30)'}`,
      borderRadius: 10,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <strong style={{ fontSize: 13, color: 'var(--text-strong)' }}>
          {allOk ? '✅ Todos los servicios externos OK' : '⚠ Hay servicios degradados'}
        </strong>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          style={{
            background: 'transparent', border: '0.5px solid var(--border-200)',
            borderRadius: 6, padding: '4px 10px', fontSize: 11,
            color: 'var(--text-soft)', cursor: 'pointer', fontFamily: 'inherit',
          }}
        >
          {loading ? '…' : '↻ Refrescar'}
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        {servicios.map(s => {
          const r = health[s.key] || {};
          const ok = r.status === 'ok';
          return (
            <div key={s.key} style={{
              padding: '8px 10px',
              background: 'var(--bg-card)',
              border: '0.5px solid var(--border-200)',
              borderRadius: 6,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: 'var(--text-strong)' }}>
                <span style={{ color: ok ? '#059669' : '#dc2626', fontSize: 14 }}>
                  {ok ? '✓' : '✗'}
                </span>
                {s.label}
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                {ok && r.latency_ms != null
                  ? `${r.latency_ms} ms · ${s.desc}`
                  : (r.error || `HTTP ${r.http || '—'}`).slice(0, 80)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
