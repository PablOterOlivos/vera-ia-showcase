import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import './admin.css';

function fmtCLP(n) { return `$${Math.round(Number(n) || 0).toLocaleString('es-CL')}`; }
function fmtDateTime(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('es-CL', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

// Dispara una notificación del catálogo vía /api/cotizacion-notify (modo
// dispatcher, B3.3.b). Best-effort: cualquier fallo se loguea pero NO
// rompe la operación principal de aprobar/rechazar (la BD ya quedó
// actualizada al llegar aquí).
async function dispararNotif(tipo_key, caso, varsExtra = {}) {
  try {
    const supEmail = caso.supervisor?.email;
    const inmId    = caso.vivienda?.inmobiliaria_id;
    if (!supEmail || !inmId) {
      console.warn('[notif] Sin supervisor.email o inmobiliaria_id, no se envía', { tipo_key, caso_id: caso.id });
      return;
    }
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) return;

    const body = {
      tipo_key,
      inmobiliaria_id:    inmId,
      destinatario_email: supEmail,
      destinatario_id:    caso.supervisor?.id,
      caso_id:            caso.id,
      vars: {
        nombre_supervisor: caso.supervisor?.nombre || 'supervisor',
        folio:             caso.folio,
        partida:           caso.partida || caso.especialidad || '—',
        monto:             fmtCLP(caso.cotizacion_costo_clp),
        observaciones:     '',
        ...varsExtra,
      },
    };

    const r = await fetch('/api/cotizacion-notify', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok || out.estado === 'fallo') {
      console.warn('[notif] dispatcher error', out);
    }
  } catch (e) {
    console.warn('[notif] excepción', e?.message);
  }
}

export default function AdminCotizaciones() {
  const [casos, setCasos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Modal de rechazo
  const [rechazando, setRechazando] = useState(null); // caso o null
  const [motivo, setMotivo] = useState('');
  const [procesando, setProcesando] = useState(false);

  const cargar = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data, error } = await supabase
        .from('casos_postventa')
        .select(`
          id, folio, estado, descripcion_problema, partida, especialidad,
          cotizacion_costo_clp, cotizacion_detalle, cotizacion_fecha,
          cotizacion_aprobada, cotizacion_obs_admin,
          propietario:propietarios(nombre_completo, email),
          vivienda:viviendas(direccion, codigo_vivienda, inmobiliaria_id),
          supervisor:ejecutivos!casos_postventa_supervisor_id_fkey(id, nombre, email)
        `)
        .in('estado', ['Cotización pendiente', 'Cotización rechazada'])
        .order('cotizacion_fecha', { ascending: false });
      if (error) throw error;
      setCasos(data || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  async function aprobar(caso) {
    if (procesando) return;
    setProcesando(true);
    const { error: err } = await supabase
      .from('casos_postventa')
      .update({
        estado: 'En diagnóstico',  // libera el flujo para generar OT
        cotizacion_aprobada: true,
        cotizacion_revisada_fecha: new Date().toISOString(),
        cotizacion_obs_admin: null,
      })
      .eq('id', caso.id);
    setProcesando(false);
    if (err) { alert('Error: ' + err.message); return; }
    // Notificar al supervisor (best-effort, no bloquea el flujo).
    dispararNotif('cotizacion_aprobada', caso, {
      observaciones: 'Aprobada sin observaciones.',
    });
    cargar();
  }

  async function confirmarRechazo() {
    if (!motivo.trim()) { alert('Agrega un motivo'); return; }
    const motivoStr = motivo.trim();
    setProcesando(true);
    const { error: err } = await supabase
      .from('casos_postventa')
      .update({
        estado: 'Cotización rechazada',
        cotizacion_aprobada: false,
        cotizacion_revisada_fecha: new Date().toISOString(),
        cotizacion_obs_admin: motivoStr,
      })
      .eq('id', rechazando.id);
    setProcesando(false);
    if (err) { alert('Error: ' + err.message); return; }
    // Notificar al supervisor con el motivo del rechazo.
    dispararNotif('cotizacion_rechazada', rechazando, {
      observaciones: motivoStr,
    });
    setRechazando(null);
    setMotivo('');
    cargar();
  }

  if (loading) return <div className="adm-loading">Cargando cotizaciones…</div>;
  if (error)   return <div className="adm-error">⚠ {error}</div>;

  const pendientes = casos.filter(c => c.estado === 'Cotización pendiente');
  const rechazadas = casos.filter(c => c.estado === 'Cotización rechazada');

  return (
    <div className="adm-root">
      <div className="adm-header" style={{ marginBottom: 18 }}>
        <div>
          <h1 className="adm-title">💰 Cotizaciones</h1>
          <p className="adm-sub">
            Revisar y aprobar cotizaciones generadas por supervisores antes de emitir OT
          </p>
        </div>
        <button type="button" className="btn-secondary" onClick={cargar}>↺ Actualizar</button>
      </div>

      {/* Pendientes */}
      <section style={{ marginBottom: 28 }}>
        <h2 style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-strong)', margin: '0 0 12px' }}>
          ⏳ Pendientes de revisión ({pendientes.length})
        </h2>
        {pendientes.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--ink-400)', fontSize: 13, background: 'var(--bg-card)', border: '0.5px solid var(--border-200)', borderRadius: 8 }}>
            Sin cotizaciones pendientes
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {pendientes.map(c => (
              <CardCotizacion
                key={c.id} caso={c}
                onAprobar={() => aprobar(c)}
                onRechazar={() => setRechazando(c)}
                procesando={procesando}
              />
            ))}
          </div>
        )}
      </section>

      {/* Rechazadas (referencia) */}
      {rechazadas.length > 0 && (
        <section>
          <h2 style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-strong)', margin: '0 0 12px' }}>
            ❌ Rechazadas — esperando que el supervisor modifique ({rechazadas.length})
          </h2>
          <div style={{ display: 'grid', gap: 12 }}>
            {rechazadas.map(c => (
              <CardCotizacion key={c.id} caso={c} readOnly />
            ))}
          </div>
        </section>
      )}

      {/* Modal rechazo */}
      {rechazando && (
        <div
          onClick={() => !procesando && setRechazando(null)}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 9999, padding: 20,
          }}
        >
          <div onClick={e => e.stopPropagation()} style={{
            background: 'var(--bg-card)', borderRadius: 12, padding: 22,
            width: '100%', maxWidth: 460, border: '0.5px solid var(--border-200)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 style={{ margin: 0, fontSize: 17, color: 'var(--text-strong)' }}>
                Rechazar cotización
              </h2>
              <button type="button" onClick={() => setRechazando(null)} disabled={procesando}
                style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--ink-400)' }}>✕</button>
            </div>
            <p style={{ fontSize: 12, color: 'var(--ink-500)', marginBottom: 12, lineHeight: 1.5 }}>
              Caso <b>{rechazando.folio}</b> · monto {fmtCLP(rechazando.cotizacion_costo_clp)}.
              El supervisor verá el motivo para ajustar y reenviar.
            </p>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--ink-500)', marginBottom: 6 }}>
              Motivo del rechazo *
            </label>
            <textarea
              rows={3}
              value={motivo}
              onChange={e => setMotivo(e.target.value)}
              placeholder="ej. Monto excede tope, falta detalle de materiales, requiere visto bueno técnico…"
              style={{
                width: '100%', padding: '9px 11px', marginBottom: 12,
                border: '0.5px solid var(--border-200)', borderRadius: 6,
                background: 'var(--bg-app)', color: 'var(--text-strong)', fontSize: 13,
                fontFamily: 'inherit', boxSizing: 'border-box', resize: 'vertical',
              }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setRechazando(null)} disabled={procesando}
                style={{ padding: '8px 14px', border: '0.5px solid var(--border-200)', borderRadius: 6, background: 'transparent', color: 'var(--ink-400)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>Cancelar</button>
              <button type="button" onClick={confirmarRechazo} disabled={procesando || !motivo.trim()}
                style={{ padding: '8px 14px', border: 'none', borderRadius: 6, background: 'var(--sev-critico, #b94545)', color: 'white', fontSize: 13, cursor: procesando ? 'wait' : 'pointer', fontFamily: 'inherit', opacity: (procesando || !motivo.trim()) ? 0.6 : 1 }}>
                {procesando ? 'Enviando…' : 'Rechazar cotización'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CardCotizacion({ caso, onAprobar, onRechazar, procesando, readOnly }) {
  return (
    <div style={{
      background: 'var(--bg-card)', border: '0.5px solid var(--border-200)',
      borderRadius: 12, padding: 18,
    }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12, gap: 12 }}>
        <div>
          <div style={{ fontSize: 12, color: 'var(--ink-400)', marginBottom: 2 }}>
            {caso.folio} · {caso.partida} · {caso.especialidad}
          </div>
          <div style={{ fontSize: 14, color: 'var(--text-strong)', fontWeight: 600, marginBottom: 4 }}>
            {caso.propietario?.nombre_completo || '—'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-500)' }}>
            📍 {caso.vivienda?.direccion || '—'} · 👤 {caso.supervisor?.nombre || '—'}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 11, color: 'var(--ink-400)' }}>Monto cotizado</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-strong)' }}>{fmtCLP(caso.cotizacion_costo_clp)}</div>
          <div style={{ fontSize: 11, color: 'var(--ink-400)', marginTop: 2 }}>{fmtDateTime(caso.cotizacion_fecha)}</div>
        </div>
      </div>

      {/* Detalle reparación */}
      <div style={{
        background: 'var(--bg-muted)', borderRadius: 6, padding: 12, marginBottom: 12,
        borderLeft: '3px solid var(--vera-orange)',
      }}>
        <div style={{ fontSize: 11, color: 'var(--ink-400)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>
          Detalle de la reparación
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-strong)', whiteSpace: 'pre-wrap' }}>
          {caso.cotizacion_detalle || '—'}
        </div>
      </div>

      {/* Problema original (contexto) */}
      <details style={{ marginBottom: 12 }}>
        <summary style={{ fontSize: 12, color: 'var(--ink-500)', cursor: 'pointer' }}>
          Ver problema original reportado
        </summary>
        <div style={{ fontSize: 12, color: 'var(--ink-500)', marginTop: 6, padding: 8, background: 'var(--bg-app)', borderRadius: 4 }}>
          {caso.descripcion_problema || '—'}
        </div>
      </details>

      {/* Acciones (solo si pendiente) */}
      {!readOnly && (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" onClick={onRechazar} disabled={procesando}
            style={{
              padding: '8px 14px', border: '0.5px solid var(--sev-critico, #b94545)',
              borderRadius: 6, background: 'transparent', color: 'var(--sev-critico, #b94545)',
              fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
            }}>
            ❌ Rechazar
          </button>
          <button type="button" onClick={onAprobar} disabled={procesando}
            style={{
              padding: '8px 14px', border: 'none', borderRadius: 6,
              background: 'var(--sev-ok, #15803d)', color: 'white', fontSize: 13,
              cursor: procesando ? 'wait' : 'pointer', fontFamily: 'inherit', opacity: procesando ? 0.6 : 1,
            }}>
            ✅ Aprobar
          </button>
        </div>
      )}

      {/* Si rechazada: motivo */}
      {readOnly && caso.cotizacion_obs_admin && (
        <div style={{
          padding: 10, background: 'var(--sev-critico-bg, #fee2e2)', color: 'var(--sev-critico, #b94545)',
          borderRadius: 6, fontSize: 12, marginTop: 8,
        }}>
          <b>Motivo:</b> {caso.cotizacion_obs_admin}
        </div>
      )}
    </div>
  );
}
