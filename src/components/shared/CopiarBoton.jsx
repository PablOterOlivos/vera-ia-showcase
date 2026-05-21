import React, { useState, useRef, useEffect } from 'react';

/**
 * Botón "Copiar" con feedback visual. Al hacer click, escribe `text` al
 * clipboard y muestra "✓ Copiado" por 2 segundos antes de volver al estado
 * normal. Reusable para cualquier valor que el usuario deba pegar después
 * (passwords temporales, IDs, tokens, links).
 *
 * Props:
 * - text: lo que se copia al portapapeles
 * - children: contenido normal del botón (default: "Copiar")
 * - className: clases CSS para estilizar (default: "btn-secondary")
 * - style: inline style adicional
 */
export default function CopiarBoton({
  text,
  children = 'Copiar',
  className = 'btn-secondary',
  style = {},
}) {
  const [copiado, setCopiado] = useState(false);
  const timeoutRef = useRef(null);

  // Limpiar timer si el componente desmonta antes de los 2s
  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  async function handleClick() {
    try {
      await navigator.clipboard.writeText(text);
      setCopiado(true);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Fallback para navegadores viejos / iframes sin permiso de clipboard
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
        setCopiado(true);
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        timeoutRef.current = setTimeout(() => setCopiado(false), 2000);
      } catch {
        // Ni siquiera el fallback funcionó — no hacemos nada (silent fail)
      }
    }
  }

  return (
    <button
      type="button"
      className={className}
      onClick={handleClick}
      style={{
        whiteSpace: 'nowrap',
        transition: 'background 0.15s, color 0.15s',
        ...(copiado && {
          background: 'var(--sev-ok-bg, rgba(58, 110, 16, 0.12))',
          color: 'var(--sev-ok, #3a6e10)',
          borderColor: 'var(--sev-ok, #3a6e10)',
        }),
        ...style,
      }}
    >
      {copiado ? '✓ Copiado' : children}
    </button>
  );
}
