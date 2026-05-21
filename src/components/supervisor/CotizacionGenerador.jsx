import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';

function fmtCLP(n) {
  return `$${Math.round(Number(n) || 0).toLocaleString('es-CL')}`;
}

export default function CotizacionGenerador({ caso, onActualizado }) {
  const estadoActual = caso.estado;
  const enRango = ['En diagnóstico', 'Cotización pendiente', 'Cotización rechazada'].includes(estadoActual);
  const aprobada = caso.cotizacion_aprobada === true;

  const [showForm, setShowForm]     = useState(false);
  const [monto, setMonto]           = useState(caso.cotizacion_costo_clp || '');
  const [detalle, setDetalle]       = useState(caso.cotizacion_detalle || '');
  const [enviando, setEnviando]     = useState(false);
  const [error, setError]           = useState(null);

  // No mostrar nada si la cotización está aprobada (deja el flujo de OT continuar)
  // o si está fuera del rango de estados aplicables
  if (aprobada) {
    return (
      <div style={{
        padding: '14px 16px', border: '0.5px solid var(--sev-ok, #15803d)',
        borderRadius: 8, background: 'var(--bg-card)', marginTop: 12,
      }}>
        <div style={{ fontSize: 13, color: 'var(--sev-ok, #15803d)', fontWeight: 600, marginBottom: 4 }}>
          ✅ Cotización aprobada
        </div>
        <div style={{ fontSize: 12, color: 'var(--ink-500)' }}>
          Monto: <b style={{ color: 'var(--text-strong)' }}>{fmtCLP(caso.cotizacion_costo_clp)}</b> ·
          revisada el {new Date(caso.cotizacion_revisada_fecha).toLocaleDateString('es-CL')}
        </div>
      </div>
    );
  }

  if (!enRango) return null;

  async function guardar(e) {
    e?.preventDefault?.();
    if (!monto || Number(monto) <= 0) { setError('Monto debe ser mayor a 0'); return; }
    if (!detalle.trim()) { setError('Agrega el detalle de la reparación'); return; }
    setEnviando(true);
    setError(null);

    const ahora = new Date().toISOString();
    const update = {
      estado:                     'Cotización pendiente',
      cotizacion_costo_clp:       Number(monto),
      cotizacion_detalle:         detalle.trim(),
      cotizacion_fecha:           ahora,
      cotizacion_aprobada:        null,
      cotizacion_revisada_fecha:  null,
      cotizacion_obs_admin:       null,
    };

    const { error: errUpdate } = await supabase
      .from('casos_postventa')
      .update(update)
      .eq('id', caso.id);

    if (errUpdate) {
      setError(errUpdate.message);
      setEnviando(false);
      return;
    }

    // Email al propietario (no bloqueante)
    try {
      const { data: { session } } = await supabase.auth.getSession();
      await fetch('/api/cotizacion-notify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({ caso_id: caso.id }),
      });
    } catch { /* email opcional */ }

    setEnviando(false);
    setShowForm(false);
    onActualizado?.(update);
  }

  // Estado: Cotización rechazada → mostrar motivo + permitir editar y reenviar
  if (estadoActual === 'Cotización rechazada') {
    return (
      <div style={{
        padding: '14px 16px', border: '0.5px solid var(--sev-critico, #b94545)',
        borderRadius: 8, background: 'var(--bg-card)', marginTop: 12,
      }}>
        <div style={{ fontSize: 13, color: 'var(--sev-critico, #b94545)', fontWeight: 600, marginBottom: 4 }}>
          ❌ Cotización rechazada por admin
        </div>
        {caso.cotizacion_obs_admin && (
          <div style={{ fontSize: 12, color: 'var(--ink-500)', marginBottom: 10, fontStyle: 'italic' }}>
            "{caso.cotizacion_obs_admin}"
          </div>
        )}
        <button
          type="button"
          onClick={() => setShowForm(true)}
          style={{
            padding: '6px 12px', border: '0.5px solid var(--border-200)',
            borderRadius: 6, background: 'var(--bg-card)', fontSize: 12,
            color: 'var(--ink-500)', cursor: 'pointer', fontFamily: 'inherit',
          }}
        >
          Modificar y reenviar
        </button>
        {showForm && renderForm()}
      </div>
    );
  }

  // Estado: Cotización pendiente → muestra el resumen + estado
  if (estadoActual === 'Cotización pendiente') {
    return (
      <div style={{
        padding: '14px 16px', border: '0.5px solid var(--border-200)',
        borderRadius: 8, background: 'var(--bg-card)', marginTop: 12,
      }}>
        <div style={{ fontSize: 13, color: 'var(--ink-500)', fontWeight: 600, marginBottom: 4 }}>
          ⏳ Cotización en revisión
        </div>
        <div style={{ fontSize: 12, color: 'var(--ink-500)' }}>
          Monto: <b style={{ color: 'var(--text-strong)' }}>{fmtCLP(caso.cotizacion_costo_clp)}</b> · esperando aprobación admin
        </div>
      </div>
    );
  }

  // Estado: En diagnóstico → botón para abrir form
  return (
    <>
      {!showForm && (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          style={{
            width: '100%', padding: '10px 14px', marginTop: 12,
            border: '0.5px solid var(--border-200)', borderRadius: 6,
            background: 'var(--bg-card)', color: 'var(--ink-500)',
            fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          }}
        >
          💰 Generar cotización (opcional, antes de OT)
        </button>
      )}
      {showForm && renderForm()}
    </>
  );

  function renderForm() {
    return (
      <div style={{
        padding: '16px', border: '0.5px solid var(--border-200)',
        borderRadius: 8, background: 'var(--bg-card)', marginTop: 12,
      }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-strong)', marginBottom: 14 }}>
          💰 Generar cotización
        </div>
        <label style={{ display: 'block', fontSize: 12, color: 'var(--ink-500)', marginBottom: 6 }}>
          Monto estimado (CLP) *
        </label>
        <input
          type="number"
          value={monto}
          onChange={e => setMonto(e.target.value)}
          placeholder="ej. 250000"
          style={{
            width: '100%', padding: '9px 11px', marginBottom: 12,
            border: '0.5px solid var(--border-200)', borderRadius: 6,
            background: 'var(--bg-app)', color: 'var(--text-strong)', fontSize: 14,
            fontFamily: 'inherit', boxSizing: 'border-box',
          }}
        />
        <label style={{ display: 'block', fontSize: 12, color: 'var(--ink-500)', marginBottom: 6 }}>
          Detalle de la reparación *
        </label>
        <textarea
          rows={4}
          value={detalle}
          onChange={e => setDetalle(e.target.value)}
          placeholder="Describe los trabajos a realizar, materiales principales, plazo estimado…"
          style={{
            width: '100%', padding: '9px 11px', marginBottom: 12,
            border: '0.5px solid var(--border-200)', borderRadius: 6,
            background: 'var(--bg-app)', color: 'var(--text-strong)', fontSize: 13,
            fontFamily: 'inherit', boxSizing: 'border-box', resize: 'vertical',
          }}
        />
        {error && (
          <div style={{
            padding: '8px 12px', background: 'var(--sev-critico-bg)', color: 'var(--sev-critico)',
            borderRadius: 6, fontSize: 12, marginBottom: 10,
          }}>
            {error}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={() => setShowForm(false)}
            disabled={enviando}
            style={{
              padding: '8px 14px', border: '0.5px solid var(--border-200)',
              borderRadius: 6, background: 'transparent', color: 'var(--ink-400)',
              fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={guardar}
            disabled={enviando}
            style={{
              padding: '8px 14px', border: 'none', borderRadius: 6,
              background: 'var(--accent, #FF6428)', color: 'white', fontSize: 13,
              cursor: enviando ? 'wait' : 'pointer', fontFamily: 'inherit',
              opacity: enviando ? 0.6 : 1,
            }}
          >
            {enviando ? 'Enviando…' : 'Enviar a admin'}
          </button>
        </div>
      </div>
    );
  }
}
