// SuperadminSaludoModal — Sprint 15.4
//
// Modal simple para mandar el primer email de bienvenida a un cliente
// nuevo ANTES de enviarle los materiales. Texto plano, sin links, sin
// emojis — diseñado para que los filtros de spam de Gmail/iCloud lo
// reciban bien y construyan reputación del remitente.
//
// Después de que el cliente abra este email, los siguientes (materiales
// con link al portal) caen mejor en inbox.
//
// Persistimos el envío en materiales_envios con `materiales = ['saludo']`
// para tracking simple en el drawer del cliente (cuántas veces saludamos).

import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import './SuperadminMaterialesEnvio.css'; // reusamos los estilos del otro modal

export default function SuperadminSaludoModal({ inm, onClose, onEnviado }) {
  const [destinatarioEmail, setDestinatarioEmail] = useState(inm?.email_contacto || '');
  const [destinatarioNombre, setDestinatarioNombre] = useState(inm?.rep_legal_nombre || '');
  const [mensaje, setMensaje] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [exito, setExito] = useState(false);

  async function enviar() {
    if (!destinatarioEmail.includes('@')) {
      setError('Email del destinatario inválido');
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      // 1) Registrar el envío para tracking interno (no genera token de portal
      //    porque este email no lleva link). El material 'saludo' es un
      //    marcador para distinguirlo de los materiales reales.
      const { data: { user } } = await supabase.auth.getUser();
      await supabase
        .from('materiales_envios')
        .insert({
          inmobiliaria_id:    inm.id,
          destinatario_email: destinatarioEmail.trim().toLowerCase(),
          destinatario_nombre: destinatarioNombre.trim() || null,
          materiales:         ['saludo'],
          mensaje_personal:   mensaje.trim() || null,
          enviado_por:        user?.id || null,
        });

      // 2) Disparar email via cotizacion-notify modo dispatcher
      const { data: { session } } = await supabase.auth.getSession();
      const r = await fetch('/api/cotizacion-notify', {
        method:  'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
        },
        body: JSON.stringify({
          tipo_key:           'saludo_bienvenida',
          inmobiliaria_id:    inm.id,
          destinatario_email: destinatarioEmail.trim().toLowerCase(),
          vars: {
            destinatario_nombre: destinatarioNombre.trim() || 'equipo',
            nombre_inmobiliaria: inm.nombre_empresa,
            // Mensaje sin envoltorio para que se vea natural en el cuerpo
            mensaje_personal:    mensaje.trim() || '',
          },
        }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error(out?.error || `Email falló (HTTP ${r.status})`);
      }

      setExito(true);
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
            <h2>✅ Saludo enviado</h2>
            <button type="button" className="sme-close" onClick={onClose}>×</button>
          </header>
          <p className="sme-success-text">
            Se envió un saludo introductorio a <strong>{destinatarioEmail}</strong>.
          </p>
          <p style={{ fontSize: 12.5, color: 'var(--text-soft)', lineHeight: 1.55, marginBottom: 14 }}>
            <strong>Próximo paso recomendado:</strong> espera 1-2 días a que el destinatario
            abra este email, y recién entonces envía los materiales completos desde
            <em> "Enviar materiales por email"</em>. Así los filtros de spam (especialmente
            iCloud) aprenden que tu remitente es legítimo y los siguientes emails caen
            mejor en inbox.
          </p>
          <button type="button" className="sme-btn-primary" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    );
  }

  return (
    <div className="sme-overlay" onClick={onClose}>
      <div className="sme-card" onClick={e => e.stopPropagation()}>
        <header className="sme-header">
          <h2>👋 Saludo introductorio a {inm.nombre_empresa}</h2>
          <button type="button" className="sme-close" onClick={onClose}>×</button>
        </header>

        <p className="sme-intro">
          Email simple en texto plano, sin links ni emojis. Sirve como primer contacto
          con el cliente — construye reputación con los filtros de spam para que los
          próximos emails (materiales con link al portal) lleguen al inbox principal.
          <br /><br />
          <strong>Mejor práctica:</strong> mandar este saludo 1-2 días antes que los
          materiales completos.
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
            <span>Nombre del destinatario</span>
            <input
              type="text"
              value={destinatarioNombre}
              onChange={e => setDestinatarioNombre(e.target.value)}
              placeholder="Juan Pérez"
            />
          </label>
        </section>

        <section className="sme-section">
          <label className="sme-field">
            <span>Mensaje personal (opcional)</span>
            <textarea
              value={mensaje}
              onChange={e => setMensaje(e.target.value)}
              placeholder="Ej: te paso este saludo antes de la documentación del piloto. Mi número directo es +56 9 XXXX XXXX."
              rows={3}
              maxLength={400}
            />
            <small>{mensaje.length}/400 · Una o dos frases es suficiente. Evita listados o links acá.</small>
          </label>
        </section>

        {/* Preview de lo que se va a enviar */}
        <section className="sme-section">
          <div style={{
            fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)',
            textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6,
          }}>
            Preview del email
          </div>
          <div style={{
            background: 'var(--bg-muted)', borderRadius: 8,
            padding: '12px 14px', fontSize: 12.5, color: 'var(--text-soft)',
            whiteSpace: 'pre-wrap', lineHeight: 1.55,
            fontFamily: 'inherit',
          }}>
{`Asunto: Saludos desde Vera

Hola ${destinatarioNombre || '[nombre]'},

Te escribo porque vamos a estar trabajando juntos en el piloto de Vera para ${inm.nombre_empresa}.

${mensaje.trim() || '[tu mensaje personal aquí]'}

En los próximos días te voy a mandar los documentos del piloto (DPA, manuales y plantillas). Quería primero ponerme en contacto directo para que nos conozcamos.

Cualquier consulta, respondéme directo este correo.

Saludos,

Pablo Otero
Vera`}
          </div>
        </section>

        {error && <div className="sme-error">⚠ {error}</div>}

        <footer className="sme-footer">
          <button type="button" className="sme-btn-secondary" onClick={onClose} disabled={enviando}>
            Cancelar
          </button>
          <button type="button" className="sme-btn-primary" onClick={enviar} disabled={enviando}>
            {enviando ? 'Enviando…' : `📨 Enviar saludo a ${destinatarioEmail || 'destinatario'}`}
          </button>
        </footer>
      </div>
    </div>
  );
}
