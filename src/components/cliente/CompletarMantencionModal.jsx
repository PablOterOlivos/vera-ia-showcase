// CompletarMantencionModal — modal que se abre cuando el cliente quiere
// marcar una mantención como hecha (Sprint 8.2).
//
// Pide 4 cosas obligatorias antes de validar:
//   1. Foto antes  (cámara o galería)
//   2. Foto después
//   3. Nombre del maestro que la ejecutó
//   4. RUT del maestro (con validación de DV chileno)
//
// Las fotos se comprimen client-side con canvas (max 1280x720, JPEG q=0.75)
// antes de mandarlas para no saturar el body de la API serverless.

import React, { useEffect, useRef, useState } from 'react';
import './CompletarMantencionModal.css';

// ── RUT helpers (replica de ClienteLogin.jsx) ─────────────────────────────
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

// ── Compresión de imagen ───────────────────────────────────────────────────
// Carga el File en una <img>, lo dibuja en canvas reescalado a maxW × maxH
// manteniendo aspecto, y devuelve un data URL JPEG comprimido.
function comprimirImagen(file, { maxW = 1280, maxH = 1280, quality = 0.75 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith('image/')) {
      return reject(new Error('No es una imagen válida'));
    }
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error('Error leyendo archivo'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('No se pudo decodificar la imagen'));
      img.onload = () => {
        let { width, height } = img;
        const ratio = Math.min(maxW / width, maxH / height, 1);
        width  = Math.round(width  * ratio);
        height = Math.round(height * ratio);

        const canvas = document.createElement('canvas');
        canvas.width  = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// ── Componente ─────────────────────────────────────────────────────────────

function FotoSlot({ slot, label, dataUrl, onChange, onClear, disabled }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const compressed = await comprimirImagen(file);
      onChange(compressed);
    } catch (err) {
      setError(err.message || 'Error procesando la foto');
    } finally {
      setBusy(false);
      // Resetear el input para permitir volver a elegir el mismo archivo
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const tieneFoto = !!dataUrl;

  return (
    <div className={`cmm-slot${tieneFoto ? ' cmm-slot--ok' : ''}`}>
      <div className="cmm-slot-label">{label}</div>
      {tieneFoto ? (
        <div className="cmm-slot-preview">
          <img src={dataUrl} alt={`Foto ${slot}`} />
          <button
            type="button"
            className="cmm-slot-clear"
            onClick={onClear}
            disabled={disabled}
            aria-label="Quitar foto"
          >
            ✕
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="cmm-slot-btn"
          onClick={() => inputRef.current?.click()}
          disabled={disabled || busy}
        >
          {busy ? 'Procesando…' : '📷 Tomar / elegir foto'}
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFile}
        className="cmm-slot-input"
        disabled={disabled}
      />
      {error && <div className="cmm-slot-error">⚠ {error}</div>}
    </div>
  );
}

export default function CompletarMantencionModal({ rec, onClose, onSubmit }) {
  const [fotoAntes, setFotoAntes]     = useState(null);
  const [fotoDespues, setFotoDespues] = useState(null);
  const [maestroNombre, setMaestroNombre] = useState('');
  const [maestroRut, setMaestroRut]       = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);

  // Cerrar con ESC
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !enviando) onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enviando, onClose]);

  // Auto-formato on-the-fly: el RUT se va separando con puntos y guión a
  // medida que el cliente lo tipea (antes solo formateaba en blur).
  const handleRutChange = (e) => {
    setMaestroRut(formatRut(e.target.value));
    if (error) setError(null);
  };
  const handleRutBlur = () => {};

  const rutOk    = !!maestroRut && validarRut(maestroRut);
  const nombreOk = maestroNombre.trim().length >= 2;
  const fotosOk  = !!fotoAntes && !!fotoDespues;
  const allOk    = rutOk && nombreOk && fotosOk;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!allOk) {
      if (!fotosOk) setError('Sube las fotos antes y después.');
      else if (!nombreOk) setError('Ingresa el nombre del maestro.');
      else if (!rutOk) setError('Revisá el RUT del maestro.');
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      await onSubmit({
        foto_antes:     fotoAntes,
        foto_despues:   fotoDespues,
        maestro_nombre: maestroNombre.trim(),
        maestro_rut:    limpiarRut(maestroRut),
      });
      // El padre cierra el modal y recarga la vista
    } catch (err) {
      setError(err.message || 'No se pudo guardar. Prueba de nuevo.');
    } finally {
      setEnviando(false);
    }
  };

  const t = rec?.mantencion_tipo;

  return (
    <div className="cmm-overlay" role="dialog" aria-modal="true" aria-labelledby="cmm-titulo">
      <div className="cmm-card">
        <div className="cmm-header">
          <h2 id="cmm-titulo" className="cmm-titulo">Validar mantención</h2>
          <button
            type="button"
            className="cmm-close"
            onClick={onClose}
            disabled={enviando}
            aria-label="Cerrar"
          >
            ✕
          </button>
        </div>

        {t && (
          <div className="cmm-rec">
            <div className="cmm-rec-tit">{t.nombre}</div>
            {t.categoria && <span className="cmm-rec-cat">{t.categoria}</span>}
          </div>
        )}

        <p className="cmm-intro">
          Para validar la mantención necesitamos foto del antes y del después,
          más el nombre y RUT del maestro que la hizo.
        </p>

        <form onSubmit={handleSubmit} className="cmm-form">
          <div className="cmm-fotos">
            <FotoSlot
              slot="antes"
              label="Foto antes"
              dataUrl={fotoAntes}
              onChange={setFotoAntes}
              onClear={() => setFotoAntes(null)}
              disabled={enviando}
            />
            <FotoSlot
              slot="despues"
              label="Foto después"
              dataUrl={fotoDespues}
              onChange={setFotoDespues}
              onClear={() => setFotoDespues(null)}
              disabled={enviando}
            />
          </div>

          <div className="cmm-field">
            <label className="cmm-label" htmlFor="cmm-nombre">Nombre del maestro</label>
            <input
              id="cmm-nombre"
              type="text"
              className="cmm-input"
              value={maestroNombre}
              onChange={(e) => setMaestroNombre(e.target.value)}
              placeholder="Ej. Juan Pérez Soto"
              autoComplete="name"
              required
              disabled={enviando}
            />
          </div>

          <div className="cmm-field">
            <label className="cmm-label" htmlFor="cmm-rut">RUT del maestro</label>
            <input
              id="cmm-rut"
              type="text"
              className={`cmm-input${maestroRut && !rutOk ? ' cmm-input--err' : ''}`}
              value={maestroRut}
              onChange={handleRutChange}
              onBlur={handleRutBlur}
              placeholder="12.345.678-9"
              inputMode="text"
              autoComplete="off"
              autoCapitalize="characters"
              required
              disabled={enviando}
            />
            {maestroRut && !rutOk && (
              <div className="cmm-input-hint cmm-input-hint--err">RUT inválido</div>
            )}
          </div>

          {error && <div className="cmm-error">⚠ {error}</div>}

          <div className="cmm-actions">
            <button
              type="button"
              className="cmm-btn cmm-btn--ghost"
              onClick={onClose}
              disabled={enviando}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="cmm-btn cmm-btn--primary"
              disabled={enviando || !allOk}
            >
              {enviando ? 'Validando…' : 'Validar mantención'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
