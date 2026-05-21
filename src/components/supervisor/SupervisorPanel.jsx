import React, { useState, lazy, Suspense } from 'react';
import { useAuth } from '../../context/AuthContext';
import VeraLogo from '../VeraLogo';
import MiCuentaMenu from '../shared/MiCuentaMenu';
import ThemeSwitch from '../shared/ThemeSwitch';
import './SupervisorPanel.css';

const MiAgenda       = lazy(() => import('./MiAgenda'));
const MisCasos       = lazy(() => import('./MisCasos'));
const MisDocumentos  = lazy(() => import('./MisDocumentos'));
const MiEquipo       = lazy(() => import('./MiEquipo'));
const SupervisorVera = lazy(() => import('./SupervisorVera'));
const MisViviendas   = lazy(() => import('./MisViviendas'));

const MODULES = [
  { id: 'casos',      label: 'Inicio',      icon: '🏠', desc: 'Tus casos asignados' },
  { id: 'agenda',     label: 'Agenda',      icon: '📅', desc: 'Visitas programadas' },
  { id: 'viviendas',  label: 'Viviendas',   icon: '🏡', desc: 'Ranking de tus viviendas problemáticas' },
  { id: 'equipo',     label: 'Mi Equipo',   icon: '👷', desc: 'Trabajadores a tu cargo' },
  { id: 'consultar',  label: 'Consultar',   icon: '💬', desc: 'Pregúntale a Vera' },
  { id: 'documentos', label: 'Documentos',  icon: '📁', desc: 'Planos, garantías y procedimientos' },
];

function LoadingModule() {
  return (
    <div className="sv-loading-module">Cargando…</div>
  );
}

export default function SupervisorPanel({ logout }) {
  const { ejecutivo } = useAuth();
  const [modulo, setModulo] = useState('casos');

  const moduloActivo = MODULES.find(m => m.id === modulo);

  const iniciales = (ejecutivo?.nombre ?? 'SV')
    .split(' ').map(s => s[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();

  return (
    <div className="sv-root">
      {/* ── Sidebar ── */}
      <aside className="sv-sidebar">
        <div className="sv-brand">
          <VeraLogo size={18} />
          <span className="sv-brand-badge">SUPERVISOR</span>
        </div>

        <div className="sv-user-card">
          <div className="sv-avatar">{iniciales}</div>
          <div className="sv-user-info">
            <span className="sv-user-nombre">{ejecutivo?.nombre ?? 'Supervisor'}</span>
            <span className="sv-user-inm">{ejecutivo?.inmobiliaria?.nombre_empresa ?? ''}</span>
          </div>
        </div>

        <nav className="sv-nav">
          {MODULES.map(m => (
            <button
              key={m.id}
              className={`sv-nav-item${modulo === m.id ? ' active' : ''}`}
              onClick={() => setModulo(m.id)}
              title={m.desc}
            >
              <span className="sv-nav-icon">{m.icon}</span>
              <span className="sv-nav-label">{m.label}</span>
            </button>
          ))}
        </nav>

      </aside>

      {/* ── Main ── */}
      <div className="sv-main">
        <header className="sv-header">
          <div className="sv-header-left">
            <span className="sv-header-icon">{moduloActivo?.icon}</span>
            <div>
              <h1 className="sv-header-title">{moduloActivo?.label}</h1>
              <p className="sv-header-desc">{moduloActivo?.desc}</p>
            </div>
          </div>
          <div className="sv-header-right">
            <ThemeSwitch />
            <MiCuentaMenu
              ejecutivo={ejecutivo}
              logout={logout}
            />
          </div>
        </header>

        <main className="sv-content">
          <Suspense fallback={<LoadingModule />}>
            {modulo === 'casos'      && <MisCasos       ejecutivo={ejecutivo} />}
            {modulo === 'agenda'     && <MiAgenda       ejecutivo={ejecutivo} />}
            {modulo === 'viviendas'  && <MisViviendas />}
            {modulo === 'equipo'     && <MiEquipo       ejecutivo={ejecutivo} />}
            {modulo === 'consultar'  && <SupervisorVera ejecutivo={ejecutivo} />}
            {modulo === 'documentos' && <MisDocumentos  ejecutivo={ejecutivo} />}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
