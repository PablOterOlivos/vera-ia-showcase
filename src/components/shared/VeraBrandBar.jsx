import React from 'react';
import './VeraBrandBar.css';

// Brand bar reusable de Vera — la barra corporativa oscura que da identidad
// "marca Vera" a las pantallas que la usan. Pensada para hero de pantallas
// con cara externa (chats Vera, informes, modales de bienvenida) y NO para
// pantallas operativas (tablas, listados, forms).
//
// Variantes:
//   tone="dark"   → fondo oscuro con gradiente (default, máximo contraste)
//   tone="light"  → fondo claro con borde sutil (para pantallas que ya tienen
//                   mucho color o branding propio)
//
// Tamaños:
//   size="lg"     → para pantallas hero (login, modales de bienvenida)
//   size="md"     → para chats Vera y pantallas internas (default)
//   size="sm"     → para banners discretos arriba de tablas
//
// Uso:
//   <VeraBrandBar product="Vera Asistente" tagline="Pregúntale a Vera lo que necesites" />
export default function VeraBrandBar({
  product = 'Vera Intelligence',
  tagline = 'Inteligencia aplicada a la postventa inmobiliaria',
  tone = 'dark',
  size = 'md',
  className = '',
}) {
  return (
    <div className={`vbb vbb--${tone} vbb--${size} ${className}`.trim()}>
      <img src="/vera.png" alt="Vera" className="vbb-logo" />
      <div className="vbb-text">
        <div className="vbb-product">{product}</div>
        <div className="vbb-tagline">{tagline}</div>
      </div>
    </div>
  );
}
