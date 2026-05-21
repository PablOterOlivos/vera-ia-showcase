// ProveedorLogin — pantalla de login del portal del proveedor (Sprint 14
// Bloque C). Solo email + magic link de Supabase Auth nativo. El proveedor
// debe tener su email registrado en `proveedores.email` y haber sido
// linkeado por el superadmin (proveedores.user_id = auth.users.id) o
// auto-link al primer login con el mismo email.

import React, { useState } from 'react';
import { useProveedorAuth } from '../../context/ProveedorAuthContext';
import './ProveedorPanel.css';

export default function ProveedorLogin() {
  const { enviarMagicLink, error: ctxError } = useProveedorAuth();
  const [email, setEmail]   = useState('');
  const [enviado, setEnviado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError]   = useState(null);

  async function submit(e) {
    e.preventDefault();
    if (!email.includes('@')) {
      setError('Ingresa un email válido');
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      await enviarMagicLink(email);
      setEnviado(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="pp-shell">
      <div style={{
        maxWidth: 440, margin: '80px auto', padding: '32px 28px',
        background: 'var(--bg-card)', border: '0.5px solid var(--border-soft)',
        borderRadius: 12, textAlign: 'center',
      }}>
        <div style={{ fontSize: 28, marginBottom: 8 }}>🔧</div>
        <h1 style={{ margin: '0 0 6px 0', fontSize: 22, color: 'var(--text-strong)' }}>
          Portal del proveedor
        </h1>
        <p style={{ margin: '0 0 20px 0', fontSize: 13, color: 'var(--text-soft)', lineHeight: 1.5 }}>
          Marketplace de Vera para mantenciones residenciales.
          Ingresa con el email registrado en tu perfil de proveedor.
        </p>

        {enviado ? (
          <div className="pp-flash pp-flash--ok" style={{ textAlign: 'left' }}>
            ✓ <strong>Te enviamos un enlace mágico a {email}.</strong>
            <p style={{ margin: '8px 0 0 0', fontSize: 12 }}>
              Abre tu correo y haz clic en el enlace. Si no llega en 1-2 minutos,
              revisa spam.
            </p>
          </div>
        ) : (
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="tu@empresa.cl"
              autoComplete="email"
              autoFocus
              required
              disabled={enviando}
              style={{
                padding: '10px 12px',
                border: '0.5px solid var(--border-soft)',
                borderRadius: 8,
                fontSize: 14,
                fontFamily: 'inherit',
                background: 'var(--bg-card)',
                color: 'var(--text-strong)',
              }}
            />
            {(error || ctxError) && (
              <div className="pp-error">⚠ {error || ctxError}</div>
            )}
            <button type="submit" className="pp-btn-primary" disabled={enviando} style={{ padding: '11px 18px' }}>
              {enviando ? 'Enviando…' : '✉ Enviar enlace mágico'}
            </button>
          </form>
        )}

        <p style={{ marginTop: 20, fontSize: 11.5, color: 'var(--text-muted)' }}>
          ¿No tienes cuenta todavía?{' '}
          <a href="/proveedor/postular" style={{ color: 'var(--vera-orange)', fontWeight: 600 }}>
            Postúlate al marketplace
          </a>
        </p>
      </div>
    </div>
  );
}
