// SuperadminMaterialesEnvioModal — Sprint 15.1
//
// Modal que abre el superadmin desde el detalle de un cliente para enviar
// materiales de onboarding por email. El destinatario recibe un link al
// portal /cliente-onboarding?t=<uuid> donde puede descargar/abrir cada
// material. El portal lee siempre la última versión: si actualizamos el
// DPA o un manual, el cliente ve la nueva sin necesidad de re-enviar.
//
// Tracking: cada vez que se envía queda fila en `materiales_envios`. La
// página del portal marca abierto_at en la primera visita y registra
// cada descarga en el campo `descargas` (JSONB).

import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import './SuperadminMaterialesEnvio.css';

// Catálogo de materiales que se pueden enviar. Mantener en sync con el
// objeto MATERIALES de public/cliente-onboarding.html.
const MATERIALES_DISPONIBLES = [
  { id: 'dpa',                    icono: '📜', titulo: 'DPA · Acuerdo de Tratamiento de Datos',
    descripcion: 'Documento legal Art. 28 GDPR + Ley 19.628. Se rellena automáticamente con datos del cliente.' },
  { id: 'manuales',               icono: '📚', titulo: 'Manuales de uso por rol',
    descripcion: '5 fichas de una página: admin, supervisor, maestro, gerencia, propietario.' },
  { id: 'plantilla_viviendas',    icono: '📊', titulo: 'Plantilla CSV: viviendas + propietarios',
    descripcion: 'CSV con ejemplos para llenar.' },
  { id: 'plantilla_trabajadores', icono: '👥', titulo: 'Plantilla CSV: equipo postventa',
    descripcion: 'CSV con admin, supervisores, maestros, gerencia.' },
  { id: 'instrucciones_csv',      icono: '📋', titulo: 'Instrucciones de carga inicial',
    descripcion: 'Cómo llenar las plantillas: validaciones, formato, checklist.' },
  { id: 'politica_brechas',       icono: '🛡️', titulo: 'Política de notificación de brechas (72h)',
    descripcion: 'Documento interno Art. 33 GDPR + NIS2 para que su equipo legal lo revise.' },
  { id: 'privacidad',             icono: '🔐', titulo: 'Política de privacidad pública',
    descripcion: 'La que aparece en ia-vera.com/privacidad. Útil para revisión legal.' },
];

const APP_URL = (typeof window !== 'undefined' && window.location.origin) || 'https://ia-vera.com';

export default function SuperadminMaterialesEnvioModal({ inm, onClose, onEnviado }) {
  const [destinatarioEmail, setDestinatarioEmail] = useState(inm?.email_contacto || '');
  const [destinatarioNombre, setDestinatarioNombre] = useState(inm?.rep_legal_nombre || '');
  const [seleccionados, setSeleccionados] = useState(
    new Set(['dpa', 'manuales', 'plantilla_viviendas', 'plantilla_trabajadores', 'instrucciones_csv'])
  );
  const [mensaje, setMensaje] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [exito, setExito] = useState(null);

  function toggle(id) {
    setSeleccionados(prev => {
      const nuevo = new Set(prev);
      if (nuevo.has(id)) nuevo.delete(id); else nuevo.add(id);
      return nuevo;
    });
  }

  async function enviar() {
    if (!destinatarioEmail.includes('@')) {
      setError('Email del destinatario inválido');
      return;
    }
    if (seleccionados.size === 0) {
      setError('Selecciona al menos un material para enviar');
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      // 1) Insertar fila en materiales_envios (RLS permite a superadmin)
      const { data: { user } } = await supabase.auth.getUser();
      const { data: envio, error: insErr } = await supabase
        .from('materiales_envios')
        .insert({
          inmobiliaria_id:    inm.id,
          destinatario_email: destinatarioEmail.trim().toLowerCase(),
          destinatario_nombre: destinatarioNombre.trim() || null,
          materiales:         Array.from(seleccionados),
          mensaje_personal:   mensaje.trim() || null,
          enviado_por:        user?.id || null,
        })
        .select('id')
        .single();
      if (insErr) throw insErr;

      // 2) Disparar email vía /api/cotizacion-notify (modo dispatcher)
      const portalUrl = `${APP_URL}/cliente-onboarding?t=${envio.id}`;
      const { data: { session } } = await supabase.auth.getSession();
      const r = await fetch('/api/cotizacion-notify', {
        method:  'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
        },
        body: JSON.stringify({
          tipo_key:           'materiales_onboarding',
          inmobiliaria_id:    inm.id,
          destinatario_email: destinatarioEmail.trim().toLowerCase(),
          vars: {
            destinatario_nombre: destinatarioNombre.trim() || 'equipo',
            nombre_inmobiliaria: inm.nombre_empresa,
            mensaje_personal:    mensaje.trim() ? `📝 ${mensaje.trim()}\n` : '',
            portal_url:          portalUrl,
          },
        }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) {
        // Mantener el envío en BD aunque el email falle, para que el
        // superadmin pueda copiar el link manualmente.
        throw new Error(out?.error || `Email falló (HTTP ${r.status})`);
      }

      setExito({
        envio_id:   envio.id,
        portal_url: portalUrl,
        email_estado: out.estado,
      });
      onEnviado?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  }

  if (exito) {
    return (
      <div className="sme-overlay" onClick={onClose}>
        <div className="sme-card" onClick={e => e.stopPropagation()}>
          <header className="sme-header">
            <h2>✅ Materiales enviados</h2>
            <button type="button" className="sme-close" onClick={onClose}>×</button>
          </header>
          <p className="sme-success-text">
            Se envió un email a <strong>{destinatarioEmail}</strong> con el link al portal de materiales.
          </p>
          <div className="sme-link-box">
            <div className="sme-link-label">Link del portal del cliente:</div>
            <div className="sme-link">
              <input type="text" value={exito.portal_url} readOnly onClick={e => e.target.select()} />
              <button type="button" onClick={() => navigator.clipboard?.writeText(exito.portal_url)}>📋 Copiar</button>
            </div>
            <p className="sme-link-hint">
              Estado del email: <code>{exito.email_estado}</code>. Si el cliente no lo recibe, puedes pasarle este link directamente. Validez: 60 días.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a
              href={exito.portal_url}
              target="_blank"
              rel="noopener noreferrer"
              className="sme-btn-primary"
              style={{ textDecoration: 'none', textAlign: 'center', display: 'inline-block' }}
            >
              🔗 Abrir portal del cliente
            </a>
            <a
              href={exito.portal_url.replace('/cliente-onboarding', '/dpa-personalizado.html')}
              target="_blank"
              rel="noopener noreferrer"
              className="sme-btn-secondary"
              style={{ textDecoration: 'none', textAlign: 'center', display: 'inline-block' }}
            >
              📜 Ver DPA personalizado
            </a>
            <button type="button" className="sme-btn-secondary" onClick={onClose}>Cerrar</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="sme-overlay" onClick={onClose}>
      <div className="sme-card" onClick={e => e.stopPropagation()}>
        <header className="sme-header">
          <h2>📦 Enviar materiales a {inm.nombre_empresa}</h2>
          <button type="button" className="sme-close" onClick={onClose}>×</button>
        </header>

        <p className="sme-intro">
          El destinatario recibe un email con link al portal donde puede descargar/abrir cada material.
          El link sirve siempre la última versión — si actualizas un documento, lo ve sin re-envío.
        </p>

        <section className="sme-form">
          <label className="sme-field">
            <span>Email destinatario *</span>
            <input
              type="email"
              value={destinatarioEmail}
              onChange={e => setDestinatarioEmail(e.target.value)}
              placeholder="admin@constructora.cl"
            />
          </label>
          <label className="sme-field">
            <span>Nombre del destinatario (opcional)</span>
            <input
              type="text"
              value={destinatarioNombre}
              onChange={e => setDestinatarioNombre(e.target.value)}
              placeholder="Juan Pérez"
            />
          </label>
        </section>

        <section className="sme-section">
          <h3>Selecciona los materiales</h3>
          <div className="sme-materiales">
            {MATERIALES_DISPONIBLES.map(m => (
              <label key={m.id} className={`sme-mat${seleccionados.has(m.id) ? ' sme-mat--on' : ''}`}>
                <input
                  type="checkbox"
                  checked={seleccionados.has(m.id)}
                  onChange={() => toggle(m.id)}
                />
                <div className="sme-mat-icon">{m.icono}</div>
                <div className="sme-mat-text">
                  <strong>{m.titulo}</strong>
                  <span>{m.descripcion}</span>
                </div>
              </label>
            ))}
          </div>
        </section>

        <section className="sme-section">
          <label className="sme-field">
            <span>Mensaje personal (opcional)</span>
            <textarea
              value={mensaje}
              onChange={e => setMensaje(e.target.value)}
              placeholder="Hola, te paso los materiales para arrancar el piloto. Cualquier duda me avisas…"
              rows={3}
              maxLength={500}
            />
            <small>{mensaje.length}/500</small>
          </label>
        </section>

        {error && <div className="sme-error">⚠ {error}</div>}

        <footer className="sme-footer">
          <button type="button" className="sme-btn-secondary" onClick={onClose} disabled={enviando}>
            Cancelar
          </button>
          <button type="button" className="sme-btn-primary" onClick={enviar} disabled={enviando}>
            {enviando ? 'Enviando…' : `📨 Enviar a ${destinatarioEmail || 'destinatario'}`}
          </button>
        </footer>
      </div>
    </div>
  );
}
