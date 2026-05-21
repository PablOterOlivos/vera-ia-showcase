// ProveedorPanel — shell del portal del proveedor del marketplace
// (Sprint 14, Bloque C).
//
// Contiene 3 vistas internas (sin React Router porque el proyecto no lo
// usa — hace pattern matching de pathname como hace ClientePanel):
//
//   /proveedor                    → Inicio: solicitudes abiertas que matchean
//                                   ciudad + especialidades del proveedor
//   /proveedor/solicitud/:id      → Detalle de solicitud + form propuesta
//   /proveedor/mis-propuestas     → Historial de propuestas del proveedor
//
// El login y el callback del magic link viven afuera (ProveedorLogin.jsx)
// y se renderizan según isAuthenticated.

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useProveedorAuth } from '../../context/ProveedorAuthContext';
import { supabase } from '../../lib/supabase';
import './ProveedorPanel.css';

// ── Utilities ──────────────────────────────────────────────────────────
function fmtFecha(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-CL', {
    day: 'numeric', month: 'short', year: '2-digit',
  });
}
function fmtCLP(n) {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency', currency: 'CLP', maximumFractionDigits: 0,
  }).format(n || 0);
}
function relativoFecha(iso) {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  const horas = Math.floor(ms / 3600000);
  if (horas < 1) return 'hace un rato';
  if (horas < 24) return `hace ${horas}h`;
  const dias = Math.floor(horas / 24);
  if (dias < 30) return `hace ${dias}d`;
  return fmtFecha(iso);
}

// ── Solicitudes (Inicio) ───────────────────────────────────────────────
function VistaInicio({ proveedor, onAbrirSolicitud }) {
  const [solicitudes, setSolicitudes] = useState([]);
  const [propuestasMias, setPropuestasMias] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Las solicitudes vienen filtradas por RLS automáticamente
      // (categoría matchea + ciudad matchea + estado abierta/con_propuestas).
      const [{ data: sols, error: errS }, { data: props, error: errP }] = await Promise.all([
        supabase.from('solicitudes_cotizacion')
          .select('*, mantencion_tipo:mantencion_tipos(nombre, categoria)')
          .order('created_at', { ascending: false })
          .limit(50),
        supabase.from('propuestas_cotizacion')
          .select('id, solicitud_id, estado')
          .eq('proveedor_id', proveedor.id),
      ]);
      if (errS) throw errS;
      if (errP) throw errP;
      setSolicitudes(sols || []);
      setPropuestasMias(props || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [proveedor.id]);

  useEffect(() => { cargar(); }, [cargar]);

  // Mapeo solicitud_id → estado de mi propuesta (si la mandé)
  const miPropuestaPorSol = useMemo(() => {
    const map = {};
    propuestasMias.forEach(p => { map[p.solicitud_id] = p; });
    return map;
  }, [propuestasMias]);

  const abiertas = solicitudes.filter(s => s.estado === 'abierta' || s.estado === 'con_propuestas');
  const adjudicadas = solicitudes.filter(s => s.estado === 'adjudicada');

  return (
    <div className="pp-section">
      <header className="pp-section-header">
        <h2>Solicitudes para ti</h2>
        <button type="button" className="pp-btn-link" onClick={cargar} disabled={loading}>
          {loading ? '⟳' : '🔄'} Refrescar
        </button>
      </header>
      <p className="pp-section-sub">
        Solicitudes abiertas en <strong>{proveedor.ciudad}</strong> que matchean
        alguna de tus especialidades. Cuando mandas una propuesta queda visible al
        cliente para que la compare con las demás.
      </p>

      {error && <div className="pp-error">⚠ {error}</div>}

      {loading && solicitudes.length === 0 ? (
        <div className="pp-empty">Cargando solicitudes…</div>
      ) : abiertas.length === 0 ? (
        <div className="pp-empty">
          📭 Sin solicitudes abiertas para ti ahora. Cuando aparezca una de tu
          ciudad y categoría, te avisamos por email.
        </div>
      ) : (
        <div className="pp-grid">
          {abiertas.map(s => {
            const miProp = miPropuestaPorSol[s.id];
            return (
              <article key={s.id} className="pp-card">
                <div className="pp-card-header">
                  <span className="pp-card-cat">{s.mantencion_tipo?.categoria || '—'}</span>
                  <span className="pp-card-fecha">{relativoFecha(s.created_at)}</span>
                </div>
                <h3 className="pp-card-titulo">{s.mantencion_tipo?.nombre || 'Mantención'}</h3>
                <p className="pp-card-desc">{s.descripcion}</p>
                <div className="pp-card-meta">
                  <span>📍 {s.ciudad || 'Sin ciudad'}</span>
                </div>
                <div className="pp-card-cta">
                  {miProp ? (
                    <span className={`pp-badge pp-badge--${miProp.estado}`}>
                      {miProp.estado === 'enviada' && '✓ Propuesta enviada'}
                      {miProp.estado === 'adjudicada' && '🏆 Adjudicada'}
                      {miProp.estado === 'rechazada' && 'Rechazada'}
                      {miProp.estado === 'expirada' && 'Expirada'}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="pp-btn-primary"
                      onClick={() => onAbrirSolicitud(s.id)}
                    >
                      Ver y cotizar →
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {adjudicadas.length > 0 && (
        <>
          <h3 className="pp-section-sub-titulo">🏆 Adjudicadas a otros</h3>
          <div className="pp-grid">
            {adjudicadas.slice(0, 5).map(s => (
              <article key={s.id} className="pp-card pp-card--mut">
                <div className="pp-card-header">
                  <span className="pp-card-cat">{s.mantencion_tipo?.categoria || '—'}</span>
                  <span className="pp-card-fecha">Cerrada {relativoFecha(s.adjudicada_at)}</span>
                </div>
                <h3 className="pp-card-titulo">{s.mantencion_tipo?.nombre}</h3>
                <p className="pp-card-desc">{s.descripcion}</p>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ── Detalle de solicitud + form de propuesta ───────────────────────────
function VistaDetalle({ solicitudId, proveedor, onVolver }) {
  const [solicitud, setSolicitud] = useState(null);
  const [propuesta, setPropuesta] = useState(null);   // mi propuesta si ya existe
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState(null);

  const [form, setForm] = useState({ monto_clp: '', plazo_dias: '', detalle: '', garantia_meses: '6' });
  const [enviando, setEnviando] = useState(false);
  const [okMsg, setOkMsg]       = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [{ data: sol, error: errS }, { data: prop, error: errP }] = await Promise.all([
        supabase.from('solicitudes_cotizacion')
          .select('*, mantencion_tipo:mantencion_tipos(nombre, categoria, descripcion)')
          .eq('id', solicitudId)
          .maybeSingle(),
        supabase.from('propuestas_cotizacion')
          .select('*')
          .eq('solicitud_id', solicitudId)
          .eq('proveedor_id', proveedor.id)
          .maybeSingle(),
      ]);
      if (errS) throw errS;
      if (errP) throw errP;
      if (!sol) { setError('Solicitud no encontrada o no es para ti.'); return; }
      setSolicitud(sol);
      setPropuesta(prop);
      if (prop) {
        setForm({
          monto_clp:      String(prop.monto_clp),
          plazo_dias:     String(prop.plazo_dias),
          detalle:        prop.detalle || '',
          garantia_meses: String(prop.garantia_meses || 6),
        });
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [solicitudId, proveedor.id]);

  useEffect(() => { cargar(); }, [cargar]);

  async function enviar(e) {
    e.preventDefault();
    setEnviando(true);
    setError(null);
    try {
      const monto  = Number(form.monto_clp);
      const plazo  = Number(form.plazo_dias);
      const garant = Number(form.garantia_meses);
      if (!monto || monto < 1000)             { throw new Error('El monto debe ser al menos $1.000'); }
      if (!plazo || plazo < 1 || plazo > 90)  { throw new Error('El plazo debe estar entre 1 y 90 días'); }
      if (!form.detalle.trim() || form.detalle.trim().length < 20) {
        throw new Error('El detalle de la propuesta debe tener al menos 20 caracteres');
      }
      if (![3, 6, 12, 24].includes(garant))   { throw new Error('Garantía: elige 3, 6, 12 o 24 meses'); }

      const payload = {
        monto_clp:      monto,
        plazo_dias:     plazo,
        detalle:        form.detalle.trim(),
        garantia_meses: garant,
      };

      let propuestaId = propuesta?.id;
      if (propuesta) {
        const { error: err } = await supabase
          .from('propuestas_cotizacion').update(payload).eq('id', propuesta.id);
        if (err) throw err;
      } else {
        const { data: ins, error: err } = await supabase
          .from('propuestas_cotizacion').insert({
            ...payload,
            solicitud_id: solicitudId,
            proveedor_id: proveedor.id,
            estado:       'enviada',
          })
          .select('id')
          .single();
        if (err) throw err;
        propuestaId = ins?.id;
      }

      // Sprint 14.6: notificar al cliente que llegó una nueva propuesta.
      // Best-effort — si falla, igual la propuesta queda guardada y el cliente
      // la verá al refrescar el portal.
      if (!propuesta && propuestaId) {
        try {
          const { data: { session } } = await supabase.auth.getSession();
          if (session?.access_token) {
            await fetch('/api/cotizacion-notify', {
              method:  'POST',
              headers: {
                'Content-Type':  'application/json',
                'Authorization': `Bearer ${session.access_token}`,
              },
              body: JSON.stringify({
                tipo_key:     'propuesta_nueva_cliente',
                solicitud_id: solicitudId,
                propuesta_id: propuestaId,
              }),
            });
          }
        } catch (e) {
          console.warn('[propuesta_nueva_cliente] notify error (non-fatal):', e?.message);
        }
      }

      setOkMsg(propuesta ? '✓ Propuesta actualizada' : '✓ Propuesta enviada al cliente');
      setTimeout(() => { onVolver(); }, 1400);
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  }

  if (loading) return <div className="pp-empty">Cargando solicitud…</div>;
  if (error && !solicitud) return <div className="pp-error">⚠ {error}</div>;
  if (!solicitud) return null;

  const t = solicitud.mantencion_tipo;
  const adjudicadaAOtro = solicitud.estado === 'adjudicada' && solicitud.proveedor_adjudicado !== proveedor.id;
  const yaSeAdjudicoAMi = solicitud.estado === 'adjudicada' && solicitud.proveedor_adjudicado === proveedor.id;

  return (
    <div className="pp-section">
      <button type="button" className="pp-btn-back" onClick={onVolver}>← Volver</button>

      <article className="pp-detalle">
        <header className="pp-detalle-header">
          <span className="pp-card-cat">{t?.categoria || '—'}</span>
          <h2>{t?.nombre || 'Mantención'}</h2>
          <div className="pp-detalle-meta">
            <span>📍 {solicitud.ciudad || 'Sin ciudad'}</span>
            <span>📅 Solicitada {relativoFecha(solicitud.created_at)}</span>
          </div>
        </header>

        {t?.descripcion && (
          <section className="pp-detalle-block">
            <h3>Sobre la mantención</h3>
            <p>{t.descripcion}</p>
          </section>
        )}

        <section className="pp-detalle-block">
          <h3>Descripción del cliente</h3>
          <p style={{ whiteSpace: 'pre-line' }}>{solicitud.descripcion}</p>
        </section>

        {yaSeAdjudicoAMi && (
          <div className="pp-banner pp-banner--ok">
            🏆 ¡Ganaste esta solicitud! Próximamente verás aquí cómo confirmar
            la realización del trabajo.
          </div>
        )}

        {adjudicadaAOtro && (
          <div className="pp-banner pp-banner--mut">
            Esta solicitud se adjudicó a otro proveedor.
          </div>
        )}

        {!adjudicadaAOtro && !yaSeAdjudicoAMi && (
          <section className="pp-detalle-block">
            <h3>{propuesta ? 'Editar tu propuesta' : 'Tu propuesta'}</h3>
            {propuesta?.estado && propuesta.estado !== 'enviada' && (
              <p className="pp-nota-mut">Estado: <strong>{propuesta.estado}</strong></p>
            )}
            <form onSubmit={enviar} className="pp-form">
              <div className="pp-form-row">
                <label>
                  <span>Monto total (CLP) *</span>
                  <input
                    type="number"
                    min="1000"
                    step="1000"
                    value={form.monto_clp}
                    onChange={e => setForm(f => ({ ...f, monto_clp: e.target.value }))}
                    placeholder="50000"
                    disabled={enviando}
                    required
                  />
                  {form.monto_clp && <span className="pp-hint">{fmtCLP(Number(form.monto_clp))}</span>}
                </label>
                <label>
                  <span>Plazo de ejecución (días) *</span>
                  <input
                    type="number"
                    min="1"
                    max="90"
                    value={form.plazo_dias}
                    onChange={e => setForm(f => ({ ...f, plazo_dias: e.target.value }))}
                    placeholder="3"
                    disabled={enviando}
                    required
                  />
                </label>
              </div>
              <div className="pp-form-row">
                <label>
                  <span>Garantía (meses) *</span>
                  <select
                    value={form.garantia_meses}
                    onChange={e => setForm(f => ({ ...f, garantia_meses: e.target.value }))}
                    disabled={enviando}
                  >
                    <option value="3">3 meses</option>
                    <option value="6">6 meses</option>
                    <option value="12">12 meses (1 año)</option>
                    <option value="24">24 meses (2 años)</option>
                  </select>
                </label>
              </div>
              <label className="pp-form-textarea">
                <span>Detalle de la propuesta * (qué incluye, materiales, alcance)</span>
                <textarea
                  rows={5}
                  value={form.detalle}
                  onChange={e => setForm(f => ({ ...f, detalle: e.target.value }))}
                  placeholder="Cambio de termo de gas a uno nuevo de la misma marca, incluye instalación, conexión, prueba de estanqueidad. Mano de obra y materiales incluidos. No incluye reubicación."
                  disabled={enviando}
                  required
                />
              </label>

              {error && <div className="pp-error">⚠ {error}</div>}
              {okMsg && <div className="pp-flash pp-flash--ok">{okMsg}</div>}

              <div className="pp-form-actions">
                <button type="submit" className="pp-btn-primary" disabled={enviando}>
                  {enviando ? 'Enviando…' : propuesta ? 'Actualizar propuesta' : 'Enviar propuesta'}
                </button>
              </div>
            </form>
          </section>
        )}
      </article>
    </div>
  );
}

// ── Mis propuestas (historial) ─────────────────────────────────────────
function VistaMisPropuestas({ proveedor, onAbrirSolicitud }) {
  const [filas, setFilas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const { data, error: err } = await supabase
          .from('propuestas_cotizacion')
          .select(`
            *,
            solicitud:solicitudes_cotizacion(
              id, descripcion, estado, ciudad, created_at,
              mantencion_tipo:mantencion_tipos(nombre, categoria)
            )
          `)
          .eq('proveedor_id', proveedor.id)
          .order('created_at', { ascending: false });
        if (err) throw err;
        setFilas(data || []);
      } catch (e) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [proveedor.id]);

  if (loading) return <div className="pp-empty">Cargando tus propuestas…</div>;
  if (error)   return <div className="pp-error">⚠ {error}</div>;

  return (
    <div className="pp-section">
      <header className="pp-section-header">
        <h2>Mis propuestas</h2>
      </header>

      {filas.length === 0 ? (
        <div className="pp-empty">Aún no has enviado propuestas. Cuando lo hagas, las verás aquí con su estado.</div>
      ) : (
        <table className="pp-table">
          <thead>
            <tr>
              <th>Solicitud</th>
              <th style={{ textAlign: 'right' }}>Monto</th>
              <th>Plazo</th>
              <th>Estado</th>
              <th>Enviada</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filas.map(p => (
              <tr key={p.id}>
                <td>
                  <strong>{p.solicitud?.mantencion_tipo?.nombre || '—'}</strong>
                  <div className="pp-td-sub">{p.solicitud?.ciudad || ''}</div>
                </td>
                <td style={{ textAlign: 'right' }}>{fmtCLP(p.monto_clp)}</td>
                <td>{p.plazo_dias} días</td>
                <td>
                  <span className={`pp-badge pp-badge--${p.estado}`}>
                    {p.estado === 'enviada'    && '⏳ Enviada'}
                    {p.estado === 'adjudicada' && '🏆 Adjudicada'}
                    {p.estado === 'rechazada'  && '❌ Rechazada'}
                    {p.estado === 'expirada'   && '⏱ Expirada'}
                  </span>
                </td>
                <td className="pp-td-fecha">{fmtFecha(p.created_at)}</td>
                <td>
                  <button type="button" className="pp-btn-link"
                    onClick={() => onAbrirSolicitud(p.solicitud_id)}
                  >Ver</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ── Shell del panel ────────────────────────────────────────────────────
export default function ProveedorPanel({ logout }) {
  const { proveedor, esCertificado } = useProveedorAuth();
  const [vista, setVista] = useState('inicio');  // 'inicio' | 'detalle' | 'mis'
  const [solicitudId, setSolicitudId] = useState(null);

  // Pattern matching de pathname al iniciar (deep link a una solicitud)
  useEffect(() => {
    const path = window.location.pathname;
    const matchSol = path.match(/^\/proveedor\/solicitud\/([0-9a-f-]{36})$/i);
    if (matchSol) {
      setSolicitudId(matchSol[1]);
      setVista('detalle');
    } else if (path === '/proveedor/mis-propuestas') {
      setVista('mis');
    }
    // Canonicalizar a /proveedor si la ruta no es alguna conocida
    if (!path.startsWith('/proveedor')) {
      window.history.replaceState({}, '', '/proveedor');
    }
  }, []);

  function abrirSolicitud(id) {
    setSolicitudId(id);
    setVista('detalle');
    window.history.pushState({}, '', `/proveedor/solicitud/${id}`);
  }
  function volverAInicio() {
    setVista('inicio');
    setSolicitudId(null);
    window.history.pushState({}, '', '/proveedor');
  }
  function abrirMis() {
    setVista('mis');
    window.history.pushState({}, '', '/proveedor/mis-propuestas');
  }

  if (!esCertificado) {
    return (
      <div className="pp-shell">
        <div className="pp-pendiente">
          <h2>⏳ Tu cuenta está pendiente de certificación</h2>
          <p>
            Tu email está registrado como proveedor (<strong>{proveedor?.nombre}</strong>),
            pero todavía no estás certificado por Vera. La certificación
            implica que validamos tus credenciales y referencias antes de
            que puedas recibir solicitudes de cotización.
          </p>
          <p>
            Si tienes dudas, escribinos a <a href="mailto:contacto@ia-vera.com">contacto@ia-vera.com</a>.
          </p>
          <button type="button" className="pp-btn-secondary" onClick={logout}>Cerrar sesión</button>
        </div>
      </div>
    );
  }

  return (
    <div className="pp-shell">
      <header className="pp-header">
        <div className="pp-header-left">
          <strong>🔧 Vera · Proveedor</strong>
          <span className="pp-header-nombre">{proveedor.nombre}</span>
          {proveedor.trabajos_count > 0 && (
            <span className="pp-header-rating">★ {Number(proveedor.rating || 0).toFixed(1)} · {proveedor.trabajos_count} trabajos</span>
          )}
        </div>
        <button type="button" className="pp-btn-link" onClick={logout}>Salir</button>
      </header>

      <nav className="pp-nav">
        <button type="button" className={`pp-tab${vista === 'inicio' ? ' active' : ''}`} onClick={volverAInicio}>
          📋 Solicitudes
        </button>
        <button type="button" className={`pp-tab${vista === 'mis' ? ' active' : ''}`} onClick={abrirMis}>
          📨 Mis propuestas
        </button>
      </nav>

      <main className="pp-main">
        {vista === 'inicio' && <VistaInicio proveedor={proveedor} onAbrirSolicitud={abrirSolicitud} />}
        {vista === 'detalle' && solicitudId && (
          <VistaDetalle solicitudId={solicitudId} proveedor={proveedor} onVolver={volverAInicio} />
        )}
        {vista === 'mis' && <VistaMisPropuestas proveedor={proveedor} onAbrirSolicitud={abrirSolicitud} />}
      </main>
    </div>
  );
}
