// ClienteAuthCallback — pantalla /cliente/auth?t=<token>
//
// El cliente llega aquí al hacer click en el botón del email. Extraemos
// el token de la query string, lo verificamos contra el backend y, si
// todo OK, guardamos la sesión en el ClienteAuthContext y redirigimos
// a /cliente (panel principal).

import React, { useEffect, useState } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import VeraLogo from '../VeraLogo';
import './ClienteLogin.css';

const NEXT_KEY = 'vera_cliente_next';

export default function ClienteAuthCallback() {
  const { setSesion } = useClienteAuth();
  const [estado, setEstado] = useState('verificando'); // 'verificando' | 'error' | 'ok'
  const [mensaje, setMensaje] = useState('Verificando tu enlace…');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('t');

    if (!token) {
      setEstado('error');
      setMensaje('Enlace incompleto. Vuelve a solicitar uno nuevo desde el login.');
      return;
    }

    let cancelado = false;

    (async () => {
      try {
        const res = await fetch('/api/cliente/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'verificar', token }),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelado) return;

        if (!res.ok) {
          setEstado('error');
          setMensaje(data.error || 'No se pudo verificar el enlace.');
          return;
        }

        // Guardamos sesión y redirigimos al panel
        setSesion(data.sessionToken, data.cliente, data.expiresInSeconds);
        setEstado('ok');
        // Si el cliente vino aquí desde un QR (ClienteValidar guardó NEXT_KEY
        // antes de redirigir al login), volvemos a la ruta de validación.
        let destino = '/cliente';
        try {
          const next = localStorage.getItem(NEXT_KEY);
          if (next && /^\/cliente\/[a-z0-9/_-]+$/i.test(next)) {
            destino = next;
          }
          localStorage.removeItem(NEXT_KEY);
        } catch {}
        // Pequeña pausa para que el usuario vea el "ok" un instante
        setTimeout(() => {
          window.history.replaceState({}, '', destino);
          // Forzamos rerender de la app cambiando location
          window.dispatchEvent(new PopStateEvent('popstate'));
        }, 400);
      } catch (err) {
        if (cancelado) return;
        setEstado('error');
        setMensaje('Error de conexión. Intentá de nuevo.');
      }
    })();

    return () => { cancelado = true; };
  }, [setSesion]);

  return (
    <div className="cl-bg">
      <div className="cl-card" style={{ textAlign: 'center' }}>
        <div className="cl-logo">
          <VeraLogo size={28} />
        </div>
        <p className="cl-sub">Portal del propietario</p>

        {estado === 'verificando' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'center', margin: '24px 0' }}>
              <div className="cl-spinner" style={{
                borderColor: 'var(--border-200)',
                borderTopColor: 'var(--vera-orange)',
                width: 32, height: 32,
              }} />
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-soft)' }}>{mensaje}</p>
          </>
        )}

        {estado === 'ok' && (
          <>
            <div style={{ fontSize: 48, marginTop: 20 }}>✅</div>
            <p style={{ fontSize: 14, color: 'var(--text-strong)', marginTop: 12 }}>
              Listo, te llevamos a tu portal…
            </p>
          </>
        )}

        {estado === 'error' && (
          <>
            <div style={{ fontSize: 48, marginTop: 20 }}>⚠️</div>
            <p style={{
              fontSize: 14, color: 'var(--text-strong)',
              marginTop: 16, marginBottom: 6, fontWeight: 600,
            }}>
              No pudimos abrir tu sesión
            </p>
            <p style={{
              fontSize: 13, color: 'var(--text-soft)',
              lineHeight: 1.6, marginBottom: 20,
            }}>
              {mensaje}
            </p>
            <a
              href="/cliente/login"
              className="cl-btn"
              style={{ textDecoration: 'none', display: 'inline-flex' }}
            >
              Volver a solicitar enlace
            </a>
          </>
        )}
      </div>
    </div>
  );
}
