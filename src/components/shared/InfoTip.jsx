import React, { useState, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { GLOSARIO } from './glosario';
import './InfoTip.css';

// Glosario inline: icono ⓘ con tooltip que se renderiza en document.body via
// portal para que NO quede atrapado por overflow-x:auto de tablas u otros
// contenedores. Posición calculada al hover/focus.
//
// Uso:
//   <InfoTip text="Texto custom..." />
//   <InfoTip term="sla" />              ← usa la definición central de GLOSARIO
//   <InfoTip term="csat" extra="..." /> ← anexa nota extra al final
export default function InfoTip({ text, term, extra }) {
  const [pos, setPos] = useState(null);
  const ref = useRef(null);

  const mostrar = useCallback(() => {
    if (!ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({ top: r.top, left: r.left + r.width / 2 });
  }, []);

  const ocultar = useCallback(() => setPos(null), []);

  // Resolver el texto final: prioriza `text`, sino `term` del glosario.
  let finalText = text;
  if (!finalText && term) {
    const def = GLOSARIO[term.toLowerCase()];
    finalText = def ? (extra ? `${def} ${extra}` : def) : null;
  }
  if (!finalText) return null;

  return (
    <>
      <span
        ref={ref}
        className="infotip"
        tabIndex={0}
        aria-label="Más información"
        onMouseEnter={mostrar}
        onMouseLeave={ocultar}
        onFocus={mostrar}
        onBlur={ocultar}
      >
        <span aria-hidden="true">ⓘ</span>
      </span>
      {pos && typeof document !== 'undefined' && createPortal(
        <div
          className="infotip-bubble"
          role="tooltip"
          style={{ top: pos.top, left: pos.left }}
        >
          {finalText}
        </div>,
        document.body
      )}
    </>
  );
}
