// ClienteLogin — pantalla /cliente/login
//
// Cliente ingresa su RUT, recibe un magic link al email registrado.
// Si el RUT no existe en DB, igual mostramos el mismo "te enviamos email"
// (anti-enumeración: el endpoint también responde 200 silencioso).

import React, { useEffect, useState } from 'react';
import VeraLogo from '../VeraLogo';
import './ClienteLogin.css';

const NEXT_KEY = 'vera_cliente_next';

// ── RUT helpers (replica de AdminClientes.jsx) ─────────────────────────────
function limpiarRut(rut) {
  return String(rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
}
function formatRut(rut) {
  const clean = limpiarRut(rut);
  if (clean.length < 2) return clean;
  const cuerpo = clean.slice(0, -1);
  const dv = clean.slice(-1);
  return cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + dv;
}
function validarRut(rut) {
  const clean = limpiarRut(rut);
  if (clean.length < 2) return false;
  const cuerpo = clean.slice(0, -1);
  const dvIngresado = clean.slice(-1).toUpperCase();
  if (!/^\d+$/.test(cuerpo)) return false;
  let suma = 0;
  let multiplo = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += parseInt(cuerpo[i], 10) * multiplo;
    multiplo = multiplo === 7 ? 2 : multiplo + 1;
  }
  const dvEsperado = 11 - (suma % 11);
  const dvCalc = dvEsperado === 11 ? '0' : dvEsperado === 10 ? 'K' : String(dvEsperado);
  return dvCalc === dvIngresado;
}

export default function ClienteLogin() {
  const [rut, setRut] = useState('');
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);

  // Si llegamos con ?next=/cliente/validar/<token> (porque el cliente escaneó
  // un QR sin sesión), persistimos el destino. ClienteAuthCallback lo lee
  // tras consumir el magic link para devolver al cliente al QR.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const next = params.get('next');
    if (next && /^\/cliente\/[a-z0-9/_-]+$/i.test(next)) {
      try { localStorage.setItem(NEXT_KEY, next); } catch {}
    }
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validarRut(rut)) {
      setError('RUT inválido. Revisá los dígitos.');
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      const res = await fetch('/api/cliente/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'solicitar', rut: limpiarRut(rut) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'No se pudo enviar el link. Intenta de nuevo.');
        return;
      }
      setEnviado(true);
    } catch (err) {
      setError('Error de conexión. Verificá tu internet.');
    } finally {
      setEnviando(false);
    }
  };

  // Auto-formato on-the-fly: a medida que el cliente tipea, agregamos los
  // puntos y el guión. Antes solo formateábamos en blur, lo que daba un
  // "salto visual" al salir del input. Ahora los separadores aparecen en
  // tiempo real.
  const handleRutChange = (e) => {
    const formatted = formatRut(e.target.value);
    setRut(formatted);
    if (error && formatted.length > 0) setError(null);
  };

  // No-op: el formato ya se aplica en cada keystroke.
  const handleRutBlur = () => {};

  return (
    <div className="cl-bg">
      <div className="cl-card">
        <div className="cl-logo">
          <VeraLogo size={28} />
        </div>
        <div className="cl-eyebrow">Vera Intelligence</div>
        <p className="cl-sub">Portal del propietario</p>
        <p className="cl-tagline">Vera acompaña tu postventa, paso a paso.</p>

        {!enviado ? (
          <>
            <p className="cl-intro">
              Ingresa tu RUT y te enviaremos un enlace al correo registrado
              en tu inmobiliaria.
            </p>

            <form onSubmit={handleSubmit} className="cl-form">
              <div className="cl-field">
                <label className="cl-label">RUT</label>
                <input
                  type="text"
                  className="cl-input"
                  placeholder="12.345.678-9"
                  value={rut}
                  onChange={handleRutChange}
                  onBlur={handleRutBlur}
                  inputMode="text"
                  autoComplete="off"
                  autoCapitalize="characters"
                  required
                  autoFocus
                  disabled={enviando}
                />
              </div>

              {error && <p className="cl-error">{error}</p>}

              <button
                type="submit"
                className="cl-btn"
                disabled={enviando || !rut.trim()}
              >
                {enviando ? (
                  <span className="cl-spinner" />
                ) : (
                  'Enviarme el enlace'
                )}
              </button>
            </form>

            <p className="cl-help">
              ¿No te llega el correo? Tu inmobiliaria puede no tener tu email
              registrado. Pídele que lo agregue.
            </p>
          </>
        ) : (
          <div className="cl-enviado">
            <div className="cl-enviado-icon">📬</div>
            <h2 className="cl-enviado-titulo">Revisá tu correo</h2>
            <p className="cl-enviado-texto">
              Si tu RUT está registrado, te enviamos un enlace al correo
              asociado a tu vivienda. Es válido por <strong>15 minutos</strong>.
            </p>
            <p className="cl-enviado-tip">
              Mirá también en spam o promociones.
            </p>
            <button
              type="button"
              className="cl-btn-secondary"
              onClick={() => { setEnviado(false); setRut(''); }}
            >
              Probar con otro RUT
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
