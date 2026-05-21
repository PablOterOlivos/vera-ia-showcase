import React from 'react';

// VeraLogo — isotipo + wordmark oficial de Vera.ia.
//
// El isotipo es una burbuja de chat naranja con cara sonriente adentro.
// 3 variantes (light / dark / pro) que se eligen automáticamente según
// el tema o se fuerzan con el prop `variant`.
//
// Implementación SVG inline para que escale perfecto en cualquier tamaño
// y reaccione a CSS variables. El asset `public/vera.png` queda como
// fallback para sharing / manifest icons / contextos no-React.
//
// Variantes:
//   <VeraIsotipo size={28} />            → solo bocadillo (auto theme)
//   <VeraIsotipo size={28} variant="dark" />
//   <VeraIsotipo size={28} variant="pro" />
//   <VeraWordmark size={18} />           → solo texto "Vera.ia"
//   <VeraLogo size={28} />               → isotipo + wordmark

// El isotipo se sirve desde /vera.png (master 1024×1024 con fondo
// transparente) — mismo asset que usa el manifest PWA, share previews
// y el header del email. Un solo archivo = consistencia visual total.
//
// El prop `variant` quedó por compatibilidad con call sites legacy
// (light/dark/pro) pero todos usan el mismo PNG hoy. Si en el futuro
// quieres diferenciar tema oscuro, agrega /vera-dark.png y ramificá aquí.
export function VeraIsotipo({ size = 28, variant = 'auto', alt = 'Vera.ia' }) {
  return (
    <img
      src="/vera.png"
      alt={alt}
      width={size}
      height={size}
      style={{ display: 'block', objectFit: 'contain' }}
    />
  );
}

export function VeraWordmark({ size = 18, tone = 'dark' }) {
  const orange = 'var(--vera-orange, #FF6428)';
  const brick  = 'var(--vera-brick, #C83C3C)';
  return (
    <span
      style={{
        fontFamily: '"Manrope", system-ui, sans-serif',
        fontSize: size,
        fontWeight: 800,
        letterSpacing: '-0.035em',
        lineHeight: 1,
        display: 'inline-flex',
        alignItems: 'baseline',
      }}
      aria-label="Vera.ia"
    >
      <span style={{ color: tone === 'light' ? '#ffffff' : orange }}>Vera</span>
      <span style={{ color: brick }}>.ia</span>
    </span>
  );
}

export default function VeraLogo({ size = 28, tone = 'dark', variant = 'auto' }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <VeraIsotipo size={size} variant={variant} />
      <VeraWordmark size={Math.round(size * 0.72)} tone={tone} />
    </span>
  );
}
