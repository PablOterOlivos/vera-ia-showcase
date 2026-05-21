import React, { useRef, useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import './FirmaDigital.css';
import { abrirActa } from '../../lib/actaPdf';


/**
 * Props:
 * - caso: caso a firmar
 * - onFirmado(payload): callback con payload guardado
 * - onSubmit({ firma_data }): si se pasa, se delega el guardado externo
 *   (cliente lo usa para llamar /api/cliente/firma). Sin esto, hace UPDATE
 *   directo a Supabase (modo supervisor).
 */
export default function FirmaDigital({ caso, onFirmado, onSubmit }) {
  const canvasRef  = useRef(null);
  const drawingRef = useRef(false);
  const [tieneFirma, setTieneFirma] = useState(false);
  const [guardando,  setGuardando]  = useState(false);
  const [error,      setError]      = useState(null);

  const yaFirmado = caso.firma_propietario === true;

  /* ── Setup canvas ── */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width  = canvas.offsetWidth  * window.devicePixelRatio;
    canvas.height = canvas.offsetHeight * window.devicePixelRatio;
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
    ctx.strokeStyle = '#1a1a18';
    ctx.lineWidth   = 2;
    ctx.lineCap     = 'round';
    ctx.lineJoin    = 'round';
  }, [yaFirmado]);

  const getPos = (e, canvas) => {
    const r = canvas.getBoundingClientRect();
    const src = e.touches ? e.touches[0] : e;
    return { x: src.clientX - r.left, y: src.clientY - r.top };
  };

  const startDraw = useCallback((e) => {
    e.preventDefault();
    drawingRef.current = true;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const { x, y } = getPos(e, canvas);
    ctx.beginPath();
    ctx.moveTo(x, y);
  }, []);

  const draw = useCallback((e) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const { x, y } = getPos(e, canvas);
    ctx.lineTo(x, y);
    ctx.stroke();
    setTieneFirma(true);
  }, []);

  const endDraw = useCallback(() => { drawingRef.current = false; }, []);

  function limpiar() {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setTieneFirma(false);
  }

  async function firmarYCerrar() {
    if (!tieneFirma) return;
    setGuardando(true);
    setError(null);
    try {
      const firmaData = canvasRef.current.toDataURL('image/png');
      const hoy = new Date().toISOString().slice(0, 10);
      const payload = {
        firma_propietario: true,
        firma_data:        firmaData,
        estado:            'Cerrada',
        fecha_cierre:      hoy,
      };
      if (onSubmit) {
        await onSubmit({ firma_data: firmaData });
      } else {
        const { error: err } = await supabase
          .from('casos_postventa')
          .update(payload)
          .eq('id', caso.id);
        if (err) throw err;
      }
      onFirmado?.(payload);
      abrirActa({ caso, firmaData });
    } catch (e) {
      setError(e.message ?? 'Error al guardar');
    } finally {
      setGuardando(false);
    }
  }

  /* ── Ya firmado ── */
  if (yaFirmado) {
    return (
      <div className="fd-wrap">
        <div className="fd-label">✍️ Firma del propietario</div>
        <div className="fd-firmado">
          <span className="fd-firmado-icon">✅</span>
          <div>
            <div className="fd-firmado-titulo">Caso cerrado con firma conforme</div>
            <div className="fd-firmado-sub">
              {caso.fecha_cierre
                ? new Date(caso.fecha_cierre).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })
                : ''}
            </div>
          </div>
          {caso.firma_data && (
            <button
              className="fd-btn-acta"
              style={{ marginLeft: 'auto' }}
              onClick={() => abrirActa({ caso, firmaData: caso.firma_data })}
            >
              📄 Ver acta
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fd-wrap">
      <div className="fd-label">✍️ Firma del propietario</div>

      {/* Info resumida del caso */}
      <div className="fd-info">
        <span>📋 <strong>{caso.folio}</strong> · {caso.ot_numero || 'Sin OT'}</span>
        {caso.propietario?.nombre_completo && <span>👤 {caso.propietario.nombre_completo}</span>}
        {caso.procedimiento_nombre && <span>🔧 {caso.procedimiento_nombre}</span>}
      </div>

      {/* Canvas */}
      <div className="fd-canvas-wrap">
        <canvas
          ref={canvasRef}
          className="fd-canvas"
          onMouseDown={startDraw}
          onMouseMove={draw}
          onMouseUp={endDraw}
          onMouseLeave={endDraw}
          onTouchStart={startDraw}
          onTouchMove={draw}
          onTouchEnd={endDraw}
        />
        {!tieneFirma && (
          <div className="fd-canvas-hint">Firmar aquí</div>
        )}
        <div className="fd-canvas-line" />
        <div className="fd-canvas-sublabel">Firma del propietario</div>
      </div>

      <div className="fd-canvas-actions">
        <button type="button" className="fd-btn-clear" onClick={limpiar} disabled={!tieneFirma}>
          ✕ Limpiar
        </button>
      </div>

      {error && <p className="fd-error">⚠ {error}</p>}

      <div className="fd-btns">
        <button
          className="fd-btn-cerrar"
          onClick={firmarYCerrar}
          disabled={!tieneFirma || guardando}
        >
          {guardando ? 'Guardando…' : '✍️ Firmar y cerrar caso'}
        </button>
      </div>
    </div>
  );
}
