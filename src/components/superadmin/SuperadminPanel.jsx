import React, { useState, useEffect, lazy, Suspense } from 'react';
import { useAuth } from '../../context/AuthContext';
import MiCuentaMenu from '../shared/MiCuentaMenu';
import InfoTip from '../shared/InfoTip';
import ThemeSwitch from '../shared/ThemeSwitch';
import './SuperadminPanel.css';

// El panel del superadmin es de escritorio (sidebar lateral) — paridad con
// el AdminLayout, dado que es para dueños de Vera trabajando desde un
// notebook, no desde el celular.

const SuperadminInmobiliarias = lazy(() => import('./SuperadminInmobiliarias'));
const SuperadminOnboarding    = lazy(() => import('./SuperadminOnboarding'));
const SuperadminPlantillas    = lazy(() => import('./SuperadminPlantillas'));
const SuperadminProveedores   = lazy(() => import('./SuperadminProveedores'));
const SuperadminFacturacion   = lazy(() => import('../admin/AdminFacturacion'));
const SuperadminMetricas      = lazy(() => import('./SuperadminMetricas'));
const SuperadminCapacidad     = lazy(() => import('./SuperadminCapacidad'));
const SuperadminSalud         = lazy(() => import('./SuperadminSalud'));
const SuperadminSeguridad     = lazy(() => import('./SuperadminSeguridad'));
const SuperadminLogs          = lazy(() => import('./SuperadminLogs'));
const SuperadminPrompts       = lazy(() => import('./SuperadminPrompts'));
const SuperadminPilotoDashboard = lazy(() => import('./SuperadminPilotoDashboard'));
const CommandPalette          = lazy(() => import('./CommandPalette'));

const MODULES = [
  // 'Clientes' (antes 'Inmobiliarias') — el cliente puede ser inmobiliaria
  // o constructora. La tabla en BD sigue siendo `inmobiliarias` por
  // compatibilidad, solo cambia el copy visible.
  { id: 'inmobiliarias', label: 'Clientes',            icon: '🏢' },
  // Dashboard del piloto (Sprint 15.8): vista única con estado de
  // onboarding y métricas de cada cliente en modalidad piloto.
  { id: 'piloto',        label: 'Piloto',              icon: '📊', term: 'piloto' },
  { id: 'onboarding',    label: 'Onboarding nuevo',    icon: '🪄', term: 'onboarding' },
  // Plantillas vive cerca de Onboarding porque su uso típico es el mismo
  // contexto: descargar el contrato Word para el cliente que se acaba de
  // crear, o compartirle la plantilla CSV de propietarios.
  { id: 'plantillas',    label: 'Plantillas y borradores', icon: '📂' },
  // Proveedores del marketplace (Sprint 14): catálogo transversal de
  // empresas/profesionales que pueden cotizar mantenciones de los clientes.
  { id: 'proveedores',   label: 'Proveedores',         icon: '🔧' },
  { id: 'facturacion',   label: 'Facturación & IA',    icon: '💰' },
  { id: 'metricas',      label: 'Métricas SaaS',       icon: '📈', term: 'saas' },
  // Capacidad mide el uso de Supabase, Resend, Anthropic, Vercel y
  // Namecheap contra los límites de cada plan free/Hobby. Va junto a
  // Métricas porque ambas son vista de "cómo va el negocio".
  { id: 'capacidad',     label: 'Capacidad',           icon: '📊' },
  // Sprint 15.14: salud operativa (errores activos, notif, cron, docs pendientes).
  // Complementa Capacidad (uso vs límites) con la dimensión "qué está pasando ahora".
  { id: 'salud',         label: 'Salud del sistema',   icon: '🩺' },
  // Seguridad: tablero de compliance GDPR + ISO 27001 + NIS2 + Ley 19.628 Chile.
  { id: 'seguridad',     label: 'Seguridad',           icon: '🛡' },
  { id: 'logs',          label: 'Logs y soporte',      icon: '🛠', term: 'log' },
  { id: 'prompts',       label: 'Prompts del sistema', icon: '💬', term: 'prompt' },
];

function LoadingModule() {
  return <div className="sa-loading-module">Cargando módulo…</div>;
}

export default function SuperadminPanel({ logout }) {
  const { ejecutivo } = useAuth();
  const [modulo, setModulo] = useState('inmobiliarias');
  // ID de la inmobiliaria que se está continuando desde el wizard.
  // Cuando es null, el wizard arranca de cero (modo "nuevo cliente").
  const [continuarInmId, setContinuarInmId] = useState(null);
  // Sprint 15.2: command palette con Cmd+K
  const [paletteAbierto, setPaletteAbierto] = useState(false);
  // ID de la inmobiliaria que el palette pide abrir en drawer (cross-component).
  // SuperadminInmobiliarias / AdminInmobiliarias lee `window.veraOpenInmId` y
  // abre el drawer al cambiar (event listener montado abajo).
  const [pendingDrawerInmId, setPendingDrawerInmId] = useState(null);

  const moduloActivo = MODULES.find(m => m.id === modulo);

  function abrirContinuarOnboarding(inmId) {
    setContinuarInmId(inmId);
    setModulo('onboarding');
  }
  function salirOnboarding() {
    setContinuarInmId(null);
    setModulo('inmobiliarias');
  }

  // Listener global Cmd+K / Ctrl+K para abrir el palette
  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setPaletteAbierto(prev => !prev);
      }
      // "/" abre el palette si no estás escribiendo en otro input
      if (e.key === '/' && !paletteAbierto) {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (!['input', 'textarea'].includes(tag) && !document.activeElement?.isContentEditable) {
          e.preventDefault();
          setPaletteAbierto(true);
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paletteAbierto]);

  // Cuando el palette pide abrir un cliente, dispatchamos un custom event
  // que SuperadminInmobiliarias escucha (evita pasar prop drilling profundo).
  function abrirInmobiliariaDesdePalette(inmId) {
    setPendingDrawerInmId(inmId);
    setModulo('inmobiliarias');
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('vera-open-inm', { detail: { inmId } }));
    }, 100);
  }

  return (
    <div className="sa-root">
      {/* ── Sidebar lateral (escritorio) ── */}
      <aside className="sa-sidebar">
        <div className="sa-sidebar-brand">
          <span className="sa-sidebar-badge">
            SUPERADMIN <InfoTip term="superadmin" />
          </span>
          <span className="sa-sidebar-title">Vera.ia</span>
        </div>

        <nav className="sa-nav">
          {MODULES.map(m => (
            <button
              key={m.id}
              type="button"
              className={`sa-nav-item${modulo === m.id ? ' active' : ''}`}
              onClick={() => setModulo(m.id)}
              title={m.label}
            >
              <span className="sa-nav-icon">{m.icon}</span>
              <span className="sa-nav-label">
                {m.label}
                {m.term && <> <InfoTip term={m.term} /></>}
              </span>
            </button>
          ))}
        </nav>

        <div className="sa-sidebar-footer">
          <span className="sa-owner-label">DUEÑO DE VERA</span>
          <span className="sa-owner-nombre">{ejecutivo?.nombre || '—'}</span>
        </div>
      </aside>

      {/* ── Main ── */}
      <div className="sa-main">
        <header className="sa-header">
          <div className="sa-header-left">
            <span className="sa-header-icon">{moduloActivo?.icon}</span>
            <h1 className="sa-header-title">{moduloActivo?.label}</h1>
          </div>
          <div className="sa-header-right">
            {/* Sprint 15.2: barra de búsqueda trigger del Cmd+K */}
            <button
              type="button"
              className="cp-trigger"
              onClick={() => setPaletteAbierto(true)}
              title="Buscar (⌘K)"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
              </svg>
              <span className="cp-trigger-text">Buscar</span>
              <span className="cp-trigger-kbd">
                <kbd>⌘</kbd><kbd>K</kbd>
              </span>
            </button>
            <ThemeSwitch />
            <MiCuentaMenu ejecutivo={ejecutivo} logout={logout} />
          </div>
        </header>

        <main className="sa-content">
          <Suspense fallback={<LoadingModule />}>
            {modulo === 'inmobiliarias' && <SuperadminInmobiliarias onContinuarOnboarding={abrirContinuarOnboarding} />}
            {modulo === 'piloto'        && <SuperadminPilotoDashboard />}
            {modulo === 'onboarding'    && <SuperadminOnboarding onSalir={salirOnboarding} continuarInmobiliariaId={continuarInmId} />}
            {modulo === 'plantillas'    && <SuperadminPlantillas />}
            {modulo === 'proveedores'   && <SuperadminProveedores />}
            {modulo === 'capacidad'     && <SuperadminCapacidad />}
            {modulo === 'salud'         && <SuperadminSalud />}
            {modulo === 'seguridad'     && <SuperadminSeguridad />}
            {modulo === 'facturacion'   && <SuperadminFacturacion />}
            {modulo === 'metricas'      && <SuperadminMetricas />}
            {modulo === 'logs'          && <SuperadminLogs />}
            {modulo === 'prompts'       && <SuperadminPrompts />}
          </Suspense>
        </main>
      </div>

      {/* Sprint 15.2: Command palette global (Cmd+K) */}
      <Suspense fallback={null}>
        <CommandPalette
          abierto={paletteAbierto}
          onClose={() => setPaletteAbierto(false)}
          onIrAModulo={(id) => setModulo(id)}
          onAbrirInmobiliaria={abrirInmobiliariaDesdePalette}
        />
      </Suspense>
    </div>
  );
}
