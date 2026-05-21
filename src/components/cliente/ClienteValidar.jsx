// ClienteValidar — pantalla /cliente/validar/:token
//
// Sprint 12. El cliente escanea con la cámara nativa de iPhone el QR que el
// maestro le mostró en su portal. Esa lectura abre Safari en esta ruta. Si
// el cliente tiene sesión activa, llamamos al backend para resolver el token,
// verificar que el caso le pertenece y mostrar quién es el maestro asignado.
// Si no hay sesión, lo mandamos al login conservando el destino para volver.

import React, { useEffect, useState } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import VeraLogo from '../VeraLogo';
import './ClienteLogin.css';

const NEXT_KEY = 'vera_cliente_next';

function inicialDe(nombre) {
  const limpio = String(nombre || '').trim();
  if (!limpio) return '?';
  return limpio[0].toUpperCase();
}

export default function ClienteValidar({ token }) {
  const { isAuthenticated, fetchAuth } = useClienteAuth();
  const [estado, setEstado] = useState('verificando'); // 'verificando' | 'ok' | 'error'
  const [data, setData]   = useState(null);
  const [error, setError] = useState({ motivo: null, mensaje: '' });

  useEffect(() => {
    // Sin sesión → guardamos destino y mandamos a login
    if (!isAuthenticated) {
      const next = `/cliente/validar/${token}`;
      try { localStorage.setItem(NEXT_KEY, next); } catch {}
      window.history.replaceState({}, '', `/cliente/login?next=${encodeURIComponent(next)}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
      return;
    }

    let cancelado = false;
    (async () => {
      try {
        const res = await fetchAuth(
          `/api/cliente/casos?validar_qr=${encodeURIComponent(token)}`,
        );
        const json = await res.json().catch(() => ({}));
        if (cancelado) return;
        if (!res.ok || !json.ok) {
          setError({
            motivo: json.motivo || 'desconocido',
            mensaje: json.mensaje || json.error || 'No pudimos validar este código.',
          });
          setEstado('error');
          return;
        }
        setData(json);
        setEstado('ok');
      } catch (err) {
        if (cancelado) return;
        setError({ motivo: 'red', mensaje: 'Error de conexión. Intenta de nuevo.' });
        setEstado('error');
      }
    })();
    return () => { cancelado = true; };
  }, [isAuthenticated, token, fetchAuth]);

  return (
    <div className="cl-bg">
      <div className="cl-card" style={{ textAlign: 'center', maxWidth: 460 }}>
        <div className="cl-logo">
          <VeraLogo size={28} />
        </div>
        <p className="cl-sub">Validación de visita</p>

        {estado === 'verificando' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'center', margin: '32px 0' }}>
              <div
                className="cl-spinner"
                style={{
                  borderColor: 'var(--border-200)',
                  borderTopColor: 'var(--vera-orange)',
                  width: 40, height: 40,
                }}
              />
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-soft)' }}>
              Verificando código…
            </p>
          </>
        )}

        {estado === 'ok' && data && (
          <>
            <div
              style={{
                fontSize: 36, marginTop: 16,
                color: '#2d8f5f',
              }}
            >
              ✅
            </div>
            <h2
              style={{
                fontSize: 17, fontWeight: 700, margin: '8px 0 22px',
                color: 'var(--text-strong)',
              }}
            >
              Identidad validada
            </h2>

            <div
              style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center',
                gap: 12, marginBottom: 24,
              }}
            >
              {data.maestro?.foto_url ? (
                <img
                  src={data.maestro.foto_url}
                  alt={data.maestro?.nombre || 'Maestro'}
                  style={{
                    width: 96, height: 96, borderRadius: '50%',
                    objectFit: 'cover',
                    border: '3px solid var(--vera-orange)',
                    boxShadow: '0 4px 16px rgba(255,100,40,0.30)',
                  }}
                />
              ) : (
                <div
                  aria-hidden="true"
                  style={{
                    width: 80, height: 80, borderRadius: '50%',
                    background: 'var(--vera-orange)',
                    color: '#fff', fontSize: 32, fontWeight: 700,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    boxShadow: '0 4px 12px rgba(255,100,40,0.25)',
                  }}
                >
                  {inicialDe(data.maestro?.nombre)}
                </div>
              )}
              <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--text-strong)' }}>
                {data.maestro?.nombre || 'Maestro'}
              </div>
              {data.maestro?.especialidad && (
                <span
                  style={{
                    fontSize: 12, fontWeight: 600,
                    padding: '4px 10px', borderRadius: 999,
                    background: 'var(--bg-200)', color: 'var(--text-soft)',
                    textTransform: 'uppercase', letterSpacing: '.4px',
                  }}
                >
                  {data.maestro.especialidad}
                </span>
              )}
              {data.maestro?.empresa && (
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {data.maestro.empresa}
                </span>
              )}
            </div>

            <div
              style={{
                background: 'var(--bg-100)',
                border: '1px solid var(--border-100)',
                borderRadius: 12,
                padding: '14px 16px',
                textAlign: 'left',
                marginBottom: 20,
                fontSize: 13, lineHeight: 1.7,
                color: 'var(--text-soft)',
              }}
            >
              <Row label="OT" value={data.caso?.ot_numero || `Folio ${data.caso?.folio}`} />
              {data.caso?.recinto_afectado && (
                <Row label="Recinto" value={data.caso.recinto_afectado} />
              )}
              {data.caso?.descripcion_problema && (
                <Row label="Trabajo" value={data.caso.descripcion_problema} />
              )}
              {data.vivienda?.direccion && (
                <Row label="Vivienda" value={data.vivienda.direccion} />
              )}
              {data.supervisor?.nombre && (
                <Row label="Supervisor" value={data.supervisor.nombre} />
              )}
            </div>

            <a
              href={`/cliente/caso/${data.caso.id}`}
              className="cl-btn"
              style={{ textDecoration: 'none', display: 'inline-flex' }}
            >
              Ver mi caso
            </a>
            <p
              style={{
                marginTop: 16, fontSize: 11,
                color: 'var(--text-soft)', lineHeight: 1.5,
              }}
            >
              Si la información que ves arriba no coincide con la persona en tu
              puerta, no le abras y contacta a tu inmobiliaria.
            </p>
          </>
        )}

        {estado === 'error' && (
          <>
            <div style={{ fontSize: 40, marginTop: 16 }}>
              {error.motivo === 'no_coincide' ? '⚠️' : '🚫'}
            </div>
            <h2
              style={{
                fontSize: 16, fontWeight: 700, margin: '12px 0 6px',
                color: 'var(--text-strong)',
              }}
            >
              {error.motivo === 'no_coincide'
                ? 'Este código no es para tu vivienda'
                : 'No pudimos validar este código'}
            </h2>
            <p
              style={{
                fontSize: 13, color: 'var(--text-soft)',
                lineHeight: 1.6, marginBottom: 20, padding: '0 8px',
              }}
            >
              {error.mensaje}
            </p>
            <a
              href="/cliente"
              className="cl-btn"
              style={{ textDecoration: 'none', display: 'inline-flex' }}
            >
              Volver al inicio
            </a>
          </>
        )}
      </div>
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div
      style={{
        display: 'flex', justifyContent: 'space-between', gap: 12,
        padding: '4px 0',
      }}
    >
      <span style={{ fontWeight: 600, color: 'var(--text-strong)', flex: '0 0 auto' }}>
        {label}
      </span>
      <span style={{ textAlign: 'right', wordBreak: 'break-word' }}>{value}</span>
    </div>
  );
}
