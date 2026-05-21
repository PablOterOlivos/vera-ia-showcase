// CommandPalette — búsqueda global tipo Linear/Vercel/OpenAI con Cmd+K.
// Sprint 15.2.
//
// Resultados:
//   1. Módulos del superadmin (Clientes, Onboarding, Métricas, etc.)
//   2. Inmobiliarias (busca por nombre, RUT, ciudad → al click abre drawer)
//   3. Acciones rápidas (Nuevo cliente, Enviar materiales, etc.)
//   4. Recientes (TODO: localStorage)
//
// Navegación:
//   ↑ ↓     mover selección
//   Enter   ejecutar
//   Esc     cerrar
//   Cmd+K   abrir/cerrar
//   /       abrir desde fuera del palette (atajo extra)

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import './CommandPalette.css';

// Módulos hardcoded (vienen de SuperadminPanel.MODULES — duplicamos para no
// crear dependencia circular).
const MODULOS = [
  { id: 'inmobiliarias', label: 'Clientes',                 icon: '🏢', desc: 'Listar y gestionar inmobiliarias / constructoras' },
  { id: 'onboarding',    label: 'Onboarding nuevo',         icon: '🪄', desc: 'Wizard de alta de cliente nuevo' },
  { id: 'plantillas',    label: 'Plantillas y borradores',  icon: '📂', desc: 'Documentos editables' },
  { id: 'proveedores',   label: 'Proveedores',              icon: '🔧', desc: 'Catálogo del marketplace' },
  { id: 'facturacion',   label: 'Facturación & IA',         icon: '💰', desc: 'Costos de IA y mensualidad' },
  { id: 'metricas',      label: 'Métricas SaaS',            icon: '📈', desc: 'MRR, churn, NPS' },
  { id: 'capacidad',     label: 'Capacidad',                icon: '📊', desc: 'Uso de Supabase, Resend, Anthropic, Vercel' },
  { id: 'seguridad',     label: 'Seguridad',                icon: '🛡', desc: 'Compliance GDPR / ISO 27001 / NIS2' },
  { id: 'logs',          label: 'Logs y soporte',           icon: '🛠', desc: 'Eventos del sistema' },
  { id: 'prompts',       label: 'Prompts del sistema',      icon: '💬', desc: 'Plantillas IA con versionado' },
];

// Acciones rápidas — disparan callbacks o navegan
const ACCIONES = [
  { id: 'nuevo-cliente',     label: 'Crear cliente nuevo (wizard)',  icon: '➕', desc: 'Abre Onboarding nuevo en paso 1' },
  { id: 'volver-clientes',   label: 'Volver a Clientes',             icon: '🏢', desc: 'Lista de inmobiliarias' },
];

// Score fuzzy simple: el query se busca como subsecuencia case-insensitive
// con bonus por matches contiguos al inicio.
function fuzzyScore(text, query) {
  if (!query) return 1;
  const t = (text || '').toLowerCase();
  const q = query.toLowerCase().trim();
  if (!q) return 1;
  // Match exacto al inicio: score alto
  if (t.startsWith(q)) return 100 + q.length;
  // Match en cualquier lugar
  if (t.includes(q)) return 50 + q.length;
  // Match por subsecuencia (cada char del query aparece en orden)
  let ti = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const c = q[qi];
    while (ti < t.length && t[ti] !== c) ti++;
    if (ti >= t.length) return 0;
    ti++;
  }
  return 10;
}

export default function CommandPalette({ abierto, onClose, onIrAModulo, onAbrirInmobiliaria }) {
  const [query, setQuery] = useState('');
  const [seleccionado, setSeleccionado] = useState(0);
  const [inmobiliarias, setInmobiliarias] = useState([]);
  const inputRef = useRef(null);

  // Cargar inmobiliarias al primer abrir (cache simple)
  useEffect(() => {
    if (!abierto) return;
    if (inmobiliarias.length > 0) return; // ya cargado
    (async () => {
      try {
        const { data } = await supabase
          .from('inmobiliarias')
          .select('id, nombre_empresa, rut_empresa, ciudad, estado_cuenta, contrato_tipo, eliminado_en')
          .is('eliminado_en', null)
          .order('nombre_empresa')
          .limit(200);
        setInmobiliarias(data || []);
      } catch (_) { /* sin perms o sin red */ }
    })();
  }, [abierto, inmobiliarias.length]);

  // Auto-focus al abrir + reset query
  useEffect(() => {
    if (abierto) {
      setQuery('');
      setSeleccionado(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [abierto]);

  // Construir lista de resultados con fuzzy score
  const resultados = useMemo(() => {
    const items = [];
    // Módulos
    for (const m of MODULOS) {
      const score = Math.max(
        fuzzyScore(m.label, query),
        fuzzyScore(m.desc, query) * 0.5
      );
      if (score > 0) items.push({ tipo: 'modulo', score, ...m });
    }
    // Inmobiliarias
    for (const i of inmobiliarias) {
      const score = Math.max(
        fuzzyScore(i.nombre_empresa, query) * 1.2,
        fuzzyScore(i.rut_empresa, query),
        fuzzyScore(i.ciudad, query) * 0.5
      );
      if (score > 0) items.push({
        tipo: 'inmobiliaria',
        id: i.id,
        score,
        label: i.nombre_empresa,
        icon: '🏢',
        desc: [i.ciudad, i.rut_empresa, i.contrato_tipo].filter(Boolean).join(' · '),
        raw: i,
      });
    }
    // Acciones
    for (const a of ACCIONES) {
      const score = fuzzyScore(a.label, query);
      if (score > 0) items.push({ tipo: 'accion', score, ...a });
    }
    // Ordenar por score desc, luego por label asc
    items.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
    return items.slice(0, 12);
  }, [query, inmobiliarias]);

  const ejecutar = useCallback((item) => {
    if (!item) return;
    if (item.tipo === 'modulo') {
      onIrAModulo?.(item.id);
    } else if (item.tipo === 'inmobiliaria') {
      onAbrirInmobiliaria?.(item.id);
    } else if (item.tipo === 'accion') {
      if (item.id === 'nuevo-cliente')   onIrAModulo?.('onboarding');
      if (item.id === 'volver-clientes') onIrAModulo?.('inmobiliarias');
    }
    onClose?.();
  }, [onIrAModulo, onAbrirInmobiliaria, onClose]);

  // Reset seleccion al cambiar resultados
  useEffect(() => { setSeleccionado(0); }, [query]);

  // Keyboard nav adentro del palette
  function onKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSeleccionado(s => Math.min(s + 1, resultados.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSeleccionado(s => Math.max(s - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      ejecutar(resultados[seleccionado]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose?.();
    }
  }

  if (!abierto) return null;

  return (
    <div className="cp-overlay" onClick={onClose}>
      <div className="cp-card" onClick={e => e.stopPropagation()} onKeyDown={onKeyDown}>
        <div className="cp-search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
          </svg>
          <input
            ref={inputRef}
            type="text"
            placeholder="Buscar clientes, módulos o acciones…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            spellCheck={false}
            autoComplete="off"
          />
          <kbd className="cp-kbd">Esc</kbd>
        </div>

        <div className="cp-results">
          {resultados.length === 0 && (
            <div className="cp-empty">
              {query
                ? `Sin resultados para "${query}"`
                : 'Empieza a escribir para buscar inmobiliarias, módulos o acciones'
              }
            </div>
          )}
          {resultados.map((r, i) => (
            <button
              key={`${r.tipo}-${r.id}`}
              type="button"
              className={`cp-item${i === seleccionado ? ' cp-item--active' : ''}`}
              onClick={() => ejecutar(r)}
              onMouseEnter={() => setSeleccionado(i)}
            >
              <span className="cp-item-icon">{r.icon}</span>
              <span className="cp-item-text">
                <span className="cp-item-label">{r.label}</span>
                {r.desc && <span className="cp-item-desc">{r.desc}</span>}
              </span>
              <span className="cp-item-tag">{
                r.tipo === 'modulo' ? 'Módulo'
                : r.tipo === 'inmobiliaria' ? 'Cliente'
                : 'Acción'
              }</span>
            </button>
          ))}
        </div>

        <div className="cp-footer">
          <span><kbd className="cp-kbd">↑</kbd> <kbd className="cp-kbd">↓</kbd> navegar</span>
          <span><kbd className="cp-kbd">↵</kbd> ejecutar</span>
          <span><kbd className="cp-kbd">esc</kbd> cerrar</span>
        </div>
      </div>
    </div>
  );
}
