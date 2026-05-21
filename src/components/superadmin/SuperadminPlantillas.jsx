// SuperadminPlantillas — módulo del panel superadmin para gestionar
// archivos que se comparten con clientes nuevos durante onboarding:
// borradores de contrato Word, plantillas CSV, manuales, etc.
//
// Tiene dos secciones:
//
//   1. Plantillas integradas (inmutables, viven en el código): la
//      plantilla CSV de propietarios. Botón de descarga directo (usa
//      generarPlantillaCSV() del helper compartido).
//
//   2. Borradores subidos (editables, viven en Supabase Storage):
//      contratos Word, manuales PDF, otros docs. El superadmin puede
//      subir, descargar (signed URL 60 min) y archivar.
//
// El botón "Compartir por email" abre un mailto: pre-armado con el
// signed URL embebido en el cuerpo. Pablo lo dispara desde su cliente
// de email, así no toca el quota de Resend para envíos no transaccionales.

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { descargarPlantillaPropietarios } from '../../lib/plantillaPropietarios';
import InfoTip from '../shared/InfoTip';
import './SuperadminPlantillas.css';

const BUCKET = 'plantillas-onboarding';

const CATEGORIAS = [
  { id: 'contrato', label: '📄 Contrato',  desc: 'Borradores Word de contratos de servicio' },
  { id: 'manual',   label: '📘 Manual',    desc: 'Manuales y guías para el admin del cliente' },
  { id: 'csv',      label: '📋 CSV',       desc: 'Plantillas y ejemplos de carga masiva' },
  { id: 'otro',     label: '📎 Otro',      desc: 'Cualquier otro documento útil' },
];

const FORM_VACIO = {
  nombre: '',
  descripcion: '',
  categoria: 'contrato',
  archivo: null,
};

function bytesHumanos(n) {
  if (!n) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function fechaCorta(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-CL', {
    day: 'numeric', month: 'short', year: '2-digit',
  });
}

export default function SuperadminPlantillas() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filtroCategoria, setFiltroCategoria] = useState('todas');

  // Modal subir
  const [showSubir, setShowSubir] = useState(false);
  const [form, setForm] = useState(FORM_VACIO);
  const [subiendo, setSubiendo] = useState(false);
  const [errSubir, setErrSubir] = useState(null);
  const fileRef = useRef(null);

  // Toast/flash
  const [flash, setFlash] = useState(null);
  function flashOk(msg) {
    setFlash({ tipo: 'ok', msg });
    setTimeout(() => setFlash(null), 3000);
  }
  function flashError(msg) {
    setFlash({ tipo: 'error', msg });
    setTimeout(() => setFlash(null), 4500);
  }

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: err } = await supabase
        .from('plantillas_onboarding')
        .select('*')
        .eq('archivado', false)
        .order('created_at', { ascending: false });
      if (err) throw err;
      setItems(data || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  // ── Subir nuevo archivo ───────────────────────────────────────────
  function abrirSubir() {
    setForm(FORM_VACIO);
    setErrSubir(null);
    setShowSubir(true);
  }
  function cerrarSubir() {
    setShowSubir(false);
    setForm(FORM_VACIO);
    setErrSubir(null);
  }

  async function subir(e) {
    e.preventDefault();
    if (!form.nombre.trim()) { setErrSubir('El nombre es obligatorio'); return; }
    if (!form.archivo)       { setErrSubir('Selecciona un archivo'); return; }
    if (form.archivo.size > 20 * 1024 * 1024) {
      setErrSubir('El archivo supera el límite de 20 MB');
      return;
    }

    setSubiendo(true);
    setErrSubir(null);
    try {
      // Path único: {categoria}/{timestamp}-{nombreOriginal}
      const ext = form.archivo.name.split('.').pop() || 'bin';
      const safeName = form.archivo.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${form.categoria}/${Date.now()}-${safeName}`;

      // 1. Subir al bucket
      const { error: upErr } = await supabase.storage
        .from(BUCKET)
        .upload(storagePath, form.archivo, {
          contentType: form.archivo.type || `application/${ext}`,
          upsert: false,
        });
      if (upErr) throw new Error(`Subida: ${upErr.message}`);

      // 2. Registrar en plantillas_onboarding
      const { data: { user } } = await supabase.auth.getUser();
      const { error: insErr } = await supabase
        .from('plantillas_onboarding')
        .insert({
          nombre:       form.nombre.trim(),
          descripcion:  form.descripcion.trim() || null,
          categoria:    form.categoria,
          storage_path: storagePath,
          mime_type:    form.archivo.type || null,
          size_bytes:   form.archivo.size,
          uploaded_by:  user?.id || null,
        });
      if (insErr) {
        // Si la fila falla, limpiar el archivo huérfano del bucket
        await supabase.storage.from(BUCKET).remove([storagePath]).catch(() => {});
        throw new Error(`Registro: ${insErr.message}`);
      }

      cerrarSubir();
      cargar();
      flashOk(`✓ "${form.nombre.trim()}" subido`);
    } catch (e) {
      setErrSubir(e.message);
    } finally {
      setSubiendo(false);
    }
  }

  // ── Descargar (signed URL temporal) ──────────────────────────────
  async function descargar(item) {
    try {
      const { data, error: err } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(item.storage_path, 60 * 60);  // 1 h
      if (err || !data?.signedUrl) throw err || new Error('Sin URL');
      // Abrir en nueva pestaña — el navegador descarga si el MIME no es viewable
      window.open(data.signedUrl, '_blank', 'noopener');
      flashOk(`Abriendo "${item.nombre}"`);
    } catch (e) {
      flashError(`No se pudo descargar: ${e.message}`);
    }
  }

  // ── Compartir por email (mailto: con signed URL en el cuerpo) ────
  async function compartirPorEmail(item) {
    try {
      // URL más larga (7 días) para que el destinatario tenga tiempo
      const { data, error: err } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(item.storage_path, 60 * 60 * 24 * 7);
      if (err || !data?.signedUrl) throw err || new Error('Sin URL');

      const subject = `Vera · ${item.nombre}`;
      const body = [
        `Hola,`,
        ``,
        `Te comparto el archivo "${item.nombre}" para tu revisión.`,
        item.descripcion ? `${item.descripcion}\n` : '',
        `Link de descarga (válido 7 días):`,
        data.signedUrl,
        ``,
        `Cualquier duda, responde este email y te ayudamos.`,
        ``,
        `— El equipo de Vera`,
      ].filter(Boolean).join('\n');

      const mailto = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      window.location.href = mailto;
      flashOk('Abriendo cliente de email…');
    } catch (e) {
      flashError(`No se pudo generar link: ${e.message}`);
    }
  }

  // ── Archivar (soft delete) ────────────────────────────────────────
  async function archivar(item) {
    if (!window.confirm(`¿Archivar "${item.nombre}"? Desaparecerá del listado pero el archivo queda en Storage.`)) return;
    try {
      const { error: err } = await supabase
        .from('plantillas_onboarding')
        .update({ archivado: true })
        .eq('id', item.id);
      if (err) throw err;
      cargar();
      flashOk('Archivado');
    } catch (e) {
      flashError(`No se pudo archivar: ${e.message}`);
    }
  }

  // ── Filtrado ──────────────────────────────────────────────────────
  const visibles = filtroCategoria === 'todas'
    ? items
    : items.filter(i => i.categoria === filtroCategoria);

  return (
    <div className="sp-root">
      <header className="sp-header">
        <div>
          <h2 className="sp-titulo">📂 Plantillas y borradores</h2>
          <p className="sp-sub">
            Archivos que se comparten con clientes nuevos durante onboarding:
            borradores de contrato Word, plantillas CSV, manuales y otros documentos.
            Solo el superadmin tiene acceso a este módulo.
          </p>
        </div>
        <button type="button" className="sp-btn-primary" onClick={abrirSubir}>
          ⬆ Subir archivo
        </button>
      </header>

      {flash && (
        <div className={`sp-flash sp-flash--${flash.tipo}`}>{flash.msg}</div>
      )}

      {/* ── Sección 1: Plantilla CSV integrada (de código) ── */}
      <section className="sp-section">
        <h3 className="sp-section-title">Plantillas integradas</h3>
        <div className="sp-card sp-card--integrada">
          <div className="sp-card-body">
            <div className="sp-card-icon">📋</div>
            <div className="sp-card-info">
              <div className="sp-card-nombre">Plantilla CSV <InfoTip term="csv" /> de propietarios</div>
              <div className="sp-card-meta">
                <span className="sp-badge sp-badge--csv">CSV</span>
                <span>10 columnas · viviendas + propietarios</span>
              </div>
              <div className="sp-card-desc">
                Misma plantilla que aparece en el wizard de onboarding y en el panel
                del admin del cliente.
              </div>
            </div>
          </div>
          <div className="sp-card-actions">
            <button type="button" className="sp-btn-row" onClick={descargarPlantillaPropietarios}>
              📥 Descargar
            </button>
          </div>
        </div>
      </section>

      {/* ── Sección 2: Borradores subidos ── */}
      <section className="sp-section">
        <div className="sp-section-header">
          <h3 className="sp-section-title">Borradores y otros archivos</h3>
          <div className="sp-tabs">
            <button
              type="button"
              className={`sp-tab${filtroCategoria === 'todas' ? ' active' : ''}`}
              onClick={() => setFiltroCategoria('todas')}
            >
              Todas ({items.length})
            </button>
            {CATEGORIAS.map(c => {
              const n = items.filter(i => i.categoria === c.id).length;
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`sp-tab${filtroCategoria === c.id ? ' active' : ''}`}
                  onClick={() => setFiltroCategoria(c.id)}
                  title={c.desc}
                >
                  {c.label} ({n})
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <div className="sp-empty">Cargando archivos…</div>
        ) : error ? (
          <div className="sp-error">⚠ {error}</div>
        ) : visibles.length === 0 ? (
          <div className="sp-empty">
            {filtroCategoria === 'todas'
              ? 'No hay archivos subidos todavía. Usa "⬆ Subir archivo" para agregar el primero.'
              : `No hay archivos en la categoría "${CATEGORIAS.find(c => c.id === filtroCategoria)?.label}".`}
          </div>
        ) : (
          <div className="sp-grid">
            {visibles.map(item => {
              const cat = CATEGORIAS.find(c => c.id === item.categoria);
              return (
                <div key={item.id} className="sp-card">
                  <div className="sp-card-body">
                    <div className="sp-card-icon">{cat?.label.split(' ')[0] || '📎'}</div>
                    <div className="sp-card-info">
                      <div className="sp-card-nombre">{item.nombre}</div>
                      <div className="sp-card-meta">
                        <span className={`sp-badge sp-badge--${item.categoria}`}>
                          {cat?.label.split(' ').slice(1).join(' ') || item.categoria}
                        </span>
                        <span>{bytesHumanos(item.size_bytes)}</span>
                        <span>· subido {fechaCorta(item.created_at)}</span>
                      </div>
                      {item.descripcion && (
                        <div className="sp-card-desc">{item.descripcion}</div>
                      )}
                    </div>
                  </div>
                  <div className="sp-card-actions">
                    <button type="button" className="sp-btn-row" onClick={() => descargar(item)}>
                      📥 Descargar
                    </button>
                    <button type="button" className="sp-btn-row" onClick={() => compartirPorEmail(item)}>
                      ✉ Compartir por email
                    </button>
                    <button type="button" className="sp-btn-row sp-btn-row--danger" onClick={() => archivar(item)}>
                      🗑 Archivar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ── Modal: subir archivo ── */}
      {showSubir && (
        <div className="sp-overlay" onClick={() => !subiendo && cerrarSubir()}>
          <div className="sp-modal" onClick={e => e.stopPropagation()}>
            <div className="sp-modal-header">
              <h3>⬆ Subir nuevo archivo</h3>
              <button type="button" className="sp-modal-close" onClick={cerrarSubir} disabled={subiendo}>✕</button>
            </div>
            <form onSubmit={subir} className="sp-form">
              <div className="sp-form-grupo">
                <label>Nombre *</label>
                <input
                  type="text"
                  value={form.nombre}
                  onChange={e => setForm(f => ({ ...f, nombre: e.target.value }))}
                  placeholder="Contrato base · Plan Pro"
                  autoFocus
                  required
                />
              </div>

              <div className="sp-form-grupo">
                <label>Categoría *</label>
                <select
                  value={form.categoria}
                  onChange={e => setForm(f => ({ ...f, categoria: e.target.value }))}
                >
                  {CATEGORIAS.map(c => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
              </div>

              <div className="sp-form-grupo">
                <label>Descripción (opcional)</label>
                <textarea
                  value={form.descripcion}
                  onChange={e => setForm(f => ({ ...f, descripcion: e.target.value }))}
                  placeholder="Borrador de contrato base para clientes Plan Pro. Incluye anexo de SLA."
                  rows={2}
                />
              </div>

              <div className="sp-form-grupo">
                <label>Archivo *</label>
                <input
                  ref={fileRef}
                  type="file"
                  onChange={e => setForm(f => ({ ...f, archivo: e.target.files?.[0] || null }))}
                  required
                  accept=".doc,.docx,.pdf,.csv,.xlsx,.txt,.odt"
                />
                <div className="sp-form-hint">
                  Máx 20 MB · Word, PDF, CSV, Excel, TXT
                  {form.archivo && (
                    <> · seleccionado: <strong>{form.archivo.name}</strong> ({bytesHumanos(form.archivo.size)})</>
                  )}
                </div>
              </div>

              {errSubir && <div className="sp-form-error">⚠ {errSubir}</div>}

              <div className="sp-form-actions">
                <button type="button" className="sp-btn-secondary" onClick={cerrarSubir} disabled={subiendo}>
                  Cancelar
                </button>
                <button type="submit" className="sp-btn-primary" disabled={subiendo}>
                  {subiendo ? 'Subiendo…' : 'Subir archivo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
