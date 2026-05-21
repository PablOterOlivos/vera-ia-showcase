// SolicitarPresupuestoModal — modal que se abre cuando el cliente quiere
// pedir cotización a proveedores certificados para una mantención (Sprint 14
// Bloque B).
//
// Captura descripción + opcionalmente fotos del problema, llama al endpoint
// /api/cliente/accion con tipo='solicitar_cotizacion' y muestra el resultado:
// cuántos proveedores recibirán la solicitud, o un mensaje de "ningún
// proveedor disponible en tu ciudad para esa categoría todavía".

import React, { useState, useEffect } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import './SolicitarPresupuestoModal.css';

const MAX_DESC = 2000;
const MIN_DESC = 10;

export default function SolicitarPresupuestoModal({ rec, onClose, onSuccess }) {
  const { fetchAuth } = useClienteAuth();
  const [descripcion, setDescripcion] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [resultado, setResultado] = useState(null);

  // Cerrar con ESC
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !enviando) onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enviando, onClose]);

  const t = rec?.mantencion_tipo;
  const descLen = descripcion.trim().length;
  const puedeEnviar = descLen >= MIN_DESC && descLen <= MAX_DESC && !enviando;

  async function enviar() {
    if (!puedeEnviar) return;
    setEnviando(true);
    setError(null);
    try {
      const res = await fetchAuth('/api/cliente/accion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipo:            'solicitar_cotizacion',
          recordatorio_id: rec.id,
          descripcion:     descripcion.trim(),
          // fotos_urls: [] — el upload de fotos del problema se suma en
          // siguiente iteración. Por ahora la solicitud solo lleva la
          // descripción textual.
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo crear la solicitud');
      }
      setResultado(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  }

  // ── Render: pantalla de éxito (después de crear la solicitud) ──────
  if (resultado) {
    const n = resultado.proveedores_match || 0;
    return (
      <div className="spm-overlay" role="dialog" aria-modal="true">
        <div className="spm-card">
          <div className="spm-header">
            <h2 className="spm-titulo">✓ Solicitud enviada</h2>
            <button type="button" className="spm-close" onClick={() => onClose?.()} aria-label="Cerrar">✕</button>
          </div>
          <div className="spm-body">
            {n > 0 ? (
              <>
                <p>
                  Tu solicitud de cotización para <strong>{t?.nombre || 'la mantención'}</strong> se
                  envió a <strong>{n} proveedor{n === 1 ? '' : 'es'}</strong> certificado{n === 1 ? '' : 's'} de tu ciudad.
                </p>
                <p className="spm-info">
                  Los proveedores tienen <strong>72 horas</strong> para mandarte una propuesta.
                  Te avisamos por email cuando tengas propuestas para revisar y comparar.
                </p>
              </>
            ) : (
              <>
                <p>
                  Tu solicitud quedó registrada, pero <strong>aún no hay proveedores certificados
                  en tu ciudad</strong> para la categoría {resultado.mantencion_categoria
                    ? <em>"{resultado.mantencion_categoria}"</em>
                    : 'pedida'}.
                </p>
                <p className="spm-info">
                  Estamos sumando proveedores constantemente. Te avisamos apenas alguien
                  apto pueda atender tu solicitud. También puedes hacer la mantención por tu
                  cuenta o con un técnico de confianza.
                </p>
              </>
            )}
          </div>
          <div className="spm-actions">
            <button type="button" className="spm-btn-primary" onClick={() => { onSuccess?.(); onClose?.(); }}>
              Entendido
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Render: pantalla del formulario ────────────────────────────────
  return (
    <div className="spm-overlay" role="dialog" aria-modal="true" aria-labelledby="spm-titulo">
      <div className="spm-card">
        <div className="spm-header">
          <h2 id="spm-titulo" className="spm-titulo">💰 Pedir presupuesto</h2>
          <button type="button" className="spm-close" onClick={() => !enviando && onClose?.()} aria-label="Cerrar" disabled={enviando}>✕</button>
        </div>

        {t && (
          <div className="spm-rec">
            <div className="spm-rec-tit">{t.nombre}</div>
            {t.categoria && <span className="spm-rec-cat">{t.categoria}</span>}
            {t.descripcion && <p className="spm-rec-desc">{t.descripcion}</p>}
          </div>
        )}

        <div className="spm-info">
          Vamos a pedirle cotización a proveedores certificados de tu ciudad
          que trabajen esta categoría. Cada uno tiene <strong>72 horas</strong> para
          mandar su propuesta. Después puedes comparar precio, plazo y rating
          para adjudicar.
        </div>

        <div className="spm-field">
          <label htmlFor="spm-desc">Descripción del problema *</label>
          <textarea
            id="spm-desc"
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            placeholder="Cuéntale al proveedor qué hay que hacer. Mientras más específico, más exacta será la cotización. Por ejemplo: marca y modelo del artefacto, año, tipo de espacio, accesos…"
            rows={6}
            maxLength={MAX_DESC}
            disabled={enviando}
          />
          <div className="spm-field-hint">
            {descLen < MIN_DESC
              ? <>Faltan {MIN_DESC - descLen} caracteres mínimos</>
              : <>{descLen} / {MAX_DESC} caracteres</>}
          </div>
        </div>

        {error && <div className="spm-error">⚠ {error}</div>}

        <div className="spm-actions">
          <button type="button" className="spm-btn-secondary" onClick={() => !enviando && onClose?.()} disabled={enviando}>
            Cancelar
          </button>
          <button
            type="button"
            className="spm-btn-primary"
            onClick={enviar}
            disabled={!puedeEnviar}
          >
            {enviando ? 'Enviando…' : '💰 Pedir cotización'}
          </button>
        </div>
      </div>
    </div>
  );
}
