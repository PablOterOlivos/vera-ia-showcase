import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import './OTGenerator.css';

/** Genera número de OT: OT-YYYYMM-XXXXX */
function generarNumeroOT(casoId) {
  const ahora = new Date();
  const yyyymm = `${ahora.getFullYear()}${String(ahora.getMonth() + 1).padStart(2, '0')}`;
  const sufijo = (casoId ?? '').replace(/-/g, '').slice(0, 5).toUpperCase() || Math.random().toString(36).slice(2, 7).toUpperCase();
  return `OT-${yyyymm}-${sufijo}`;
}

function formatFecha(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' });
}

function CheckItem({ ok, label }) {
  return (
    <div className={`ot-check-item${ok ? ' ok' : ' pending'}`}>
      <span className="ot-check-icon">{ok ? '✓' : '○'}</span>
      <span className="ot-check-label">{label}</span>
    </div>
  );
}

export default function OTGenerator({ caso, supervisorId, supervisorNombre, onOTGenerada }) {
  const [generando, setGenerando] = useState(false);
  const [error,     setError]     = useState(null);

  const tieneProcedimiento = !!caso.procedimiento_nombre;
  const tieneTrabajador    = !!caso.trabajador_id;
  const listaParaOT        = tieneProcedimiento && tieneTrabajador;
  const otYaGenerada       = caso.estado === 'OT emitida' && caso.ot_numero;

  /* ── OT ya generada ── */
  if (otYaGenerada) {
    return (
      <div className="ot-wrap ot-wrap--generada">
        <div className="ot-label">📋 Orden de trabajo</div>
        <div className="ot-generada-card">
          <div className="ot-generada-header">
            <span className="ot-generada-num">{caso.ot_numero}</span>
            <span className="ot-generada-badge">Emitida</span>
          </div>
          <div className="ot-generada-meta">
            {caso.ot_fecha && <span>📅 {formatFecha(caso.ot_fecha)}</span>}
            {caso.procedimiento_nombre && <span>🔧 {caso.procedimiento_nombre}</span>}
            {caso.trabajador?.nombre && <span>👷 {caso.trabajador.nombre}</span>}
          </div>
        </div>
      </div>
    );
  }

  /* ── Checklist de prerequisitos ── */
  if (!listaParaOT) {
    return (
      <div className="ot-wrap">
        <div className="ot-label">📋 Orden de trabajo</div>
        <div className="ot-prereqs">
          <div className="ot-prereqs-title">Para generar la OT se requiere:</div>
          <CheckItem ok={tieneTrabajador}    label="Trabajador asignado" />
          <CheckItem ok={tieneProcedimiento} label="Procedimiento de reparación seleccionado" />
        </div>
      </div>
    );
  }

  /* ── Preview + botón generar ── */
  const otNumeroPreview = generarNumeroOT(caso.id);
  const materiales = caso.procedimiento_materiales?.split(' · ') ?? [];

  async function generarOT() {
    setGenerando(true);
    setError(null);
    const otNumero = generarNumeroOT(caso.id);
    const otFecha  = new Date().toISOString();

    try {
      const { error: err } = await supabase
        .from('casos_postventa')
        .update({
          estado:       'OT emitida',
          ot_numero:    otNumero,
          ot_fecha:     otFecha,
          ...(supervisorId ? { supervisor_id: supervisorId } : {}),
        })
        .eq('id', caso.id);
      if (err) throw err;
      onOTGenerada?.({ ot_numero: otNumero, ot_fecha: otFecha, estado: 'OT emitida' });

      // Notificar al maestro por email + in-app + push (best-effort).
      // Antes solo enviaba email vía send-reminder legacy. Ahora pasa por el
      // dispatcher central (api/cotizacion-notify modo dispatcher) que
      // respeta notif_config + prefs cliente, mete en notif_log y dispara
      // push en paralelo. Tipo `ot_emitida` agregado al catálogo en B3.4.
      if (caso.trabajador_id) {
        supabase
          .from('ejecutivos')
          .select('id, nombre, email, inmobiliaria_id')
          .eq('trabajador_id', caso.trabajador_id)
          .maybeSingle()
          .then(({ data: maestro }) => {
            if (!maestro?.email) return;
            const session = supabase.auth.getSession();
            session.then(({ data: { session: s } }) => {
              fetch('/api/cotizacion-notify', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...(s?.access_token ? { Authorization: `Bearer ${s.access_token}` } : {}),
                },
                body: JSON.stringify({
                  tipo_key:           'ot_emitida',
                  inmobiliaria_id:    maestro.inmobiliaria_id,
                  destinatario_email: maestro.email,
                  destinatario_id:    maestro.id,
                  caso_id:            caso.id,
                  vars: {
                    nombre_maestro:     maestro.nombre,
                    ot_numero:          otNumero,
                    codigo_vivienda:    caso.vivienda?.codigo_vivienda || '',
                    proyecto_edificio:  caso.vivienda?.proyecto_edificio || '',
                    procedimiento:      caso.procedimiento_nombre || '—',
                    materiales:         caso.procedimiento_materiales || '—',
                    plazo_dias:         caso.procedimiento_plazo_dias || '—',
                    nombre_supervisor:  supervisorNombre || '—',
                  },
                }),
              }).catch(() => { /* best-effort */ });
            });
          });
      }
    } catch (e) {
      setError(e.message ?? 'Error al generar OT');
    } finally {
      setGenerando(false);
    }
  }

  return (
    <div className="ot-wrap">
      <div className="ot-label">📋 Orden de trabajo</div>

      {/* Preview de la OT */}
      <div className="ot-preview">
        <div className="ot-preview-header">
          <div className="ot-preview-num">{otNumeroPreview}</div>
          <div className="ot-preview-fecha">{formatFecha(new Date().toISOString())}</div>
        </div>

        <div className="ot-preview-grid">
          {caso.vivienda?.codigo_vivienda && (
            <div className="ot-preview-field">
              <span className="ot-pf-key">Vivienda</span>
              <span className="ot-pf-val">
                {caso.vivienda.codigo_vivienda}
                {caso.vivienda.proyecto_edificio ? ` · ${caso.vivienda.proyecto_edificio}` : ''}
              </span>
            </div>
          )}
          {caso.propietario?.nombre_completo && (
            <div className="ot-preview-field">
              <span className="ot-pf-key">Propietario</span>
              <span className="ot-pf-val">{caso.propietario.nombre_completo}</span>
            </div>
          )}
          {caso.partida && (
            <div className="ot-preview-field">
              <span className="ot-pf-key">Partida</span>
              <span className="ot-pf-val">{caso.partida}</span>
            </div>
          )}
          {supervisorNombre && (
            <div className="ot-preview-field">
              <span className="ot-pf-key">Supervisor</span>
              <span className="ot-pf-val">{supervisorNombre}</span>
            </div>
          )}
          <div className="ot-preview-field ot-preview-field--wide">
            <span className="ot-pf-key">Procedimiento</span>
            <span className="ot-pf-val ot-pf-val--strong">{caso.procedimiento_nombre}</span>
          </div>
          {materiales.length > 0 && (
            <div className="ot-preview-field ot-preview-field--wide">
              <span className="ot-pf-key">Materiales</span>
              <span className="ot-pf-val">
                <ul className="ot-materiales-list">
                  {materiales.map((m, i) => <li key={i}>{m}</li>)}
                </ul>
              </span>
            </div>
          )}
          {caso.procedimiento_plazo_dias && (
            <div className="ot-preview-field">
              <span className="ot-pf-key">Plazo estimado</span>
              <span className="ot-pf-val">{caso.procedimiento_plazo_dias} días</span>
            </div>
          )}
          {caso.trabajador?.nombre && (
            <div className="ot-preview-field">
              <span className="ot-pf-key">Trabajador</span>
              <span className="ot-pf-val">
                {caso.trabajador.nombre}
                {caso.trabajador.especialidad ? ` · ${caso.trabajador.especialidad}` : ''}
              </span>
            </div>
          )}
        </div>

        <button
          className="ot-btn-generar"
          onClick={generarOT}
          disabled={generando}
          type="button"
        >
          {generando ? 'Generando OT…' : '📋 Generar OT y avanzar estado'}
        </button>

        {error && <p className="ot-error">⚠ {error}</p>}
      </div>
    </div>
  );
}
