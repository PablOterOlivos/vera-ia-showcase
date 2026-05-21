// ClienteBienvenidaModal — modal de bienvenida que aparece la primera vez
// que el propietario entra al panel.
//
// Trigger: cliente.onboarded_at IS NULL.
// Cierre: POST /api/cliente/accion {tipo:'completar_onboarding'} → set
//   onboarded_at = now() en DB y en sesión local. Una sola vez, definitivo.

import React, { useState } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import './ClienteBienvenidaModal.css';

const BULLETS = [
  {
    icon: '🏠',
    titulo: 'Aquí ves tus casos',
    texto: 'Todo lo que reportes a tu inmobiliaria aparece con su estado, en tiempo real.',
  },
  {
    icon: '🔔',
    titulo: 'Te avisamos cuando te toca',
    texto: 'Te llega un email y el caso queda destacado cuando necesitemos tu confirmación (revisar, firmar o evaluar).',
  },
  {
    icon: '🧰',
    titulo: 'Tus mantenciones',
    texto: 'Con el manual del propietario sabes qué revisar y cuándo. Aquí ves lo que está pendiente y lo que viene.',
  },
  {
    icon: '📱',
    titulo: 'Instalá Vera en tu celular',
    texto: 'Al rato te aparece un botón para guardar Vera como app — sin pasar por la tienda.',
  },
];

export default function ClienteBienvenidaModal({ onClose }) {
  const { fetchAuth, updateCliente, cliente } = useClienteAuth();
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);

  const handleEntendido = async () => {
    setError(null);
    setEnviando(true);
    try {
      const res = await fetchAuth('/api/cliente/accion', {
        method: 'POST',
        body: JSON.stringify({ tipo: 'completar_onboarding' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'No se pudo guardar. Prueba de nuevo.');
        return;
      }
      updateCliente({ onboarded_at: data.payload?.onboarded_at || new Date().toISOString() });
      onClose?.();
    } catch (err) {
      // fetchAuth ya maneja sesión expirada (logout). Otros errores → red.
      if (err.message !== 'Sesión expirada') {
        setError('Error de conexión. Prueba de nuevo.');
      }
    } finally {
      setEnviando(false);
    }
  };

  const nombre = cliente?.nombre_completo?.split(' ')[0] || null;

  return (
    <div className="cb-overlay" role="dialog" aria-modal="true" aria-labelledby="cb-titulo">
      <div className="cb-card">
        <div className="cb-brand-hero">
          <img src="/vera.png" alt="Vera" width={60} height={60} className="cb-brand-logo" />
          <div className="cb-brand-eyebrow">Vera Intelligence</div>
        </div>
        <h2 id="cb-titulo" className="cb-titulo">
          {nombre ? `Bienvenido, ${nombre}` : 'Bienvenido a Vera'}
        </h2>
        <p className="cb-subtitulo">
          {cliente?.vivienda?.codigo_vivienda
            ? `Vera acompaña la postventa de ${cliente.vivienda.codigo_vivienda}.`
            : 'Vera acompaña tu postventa, paso a paso.'}
        </p>

        <ul className="cb-list">
          {BULLETS.map((b) => (
            <li key={b.titulo} className="cb-item">
              <span className="cb-item-icon" aria-hidden="true">{b.icon}</span>
              <div className="cb-item-body">
                <div className="cb-item-titulo">{b.titulo}</div>
                <div className="cb-item-texto">{b.texto}</div>
              </div>
            </li>
          ))}
        </ul>

        {error && <div className="cb-error">⚠ {error}</div>}

        <button
          type="button"
          className="cb-btn"
          onClick={handleEntendido}
          disabled={enviando}
        >
          {enviando ? 'Guardando…' : 'Entendido, vamos'}
        </button>
      </div>
    </div>
  );
}
