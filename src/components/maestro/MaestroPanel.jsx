import React, { useState, lazy, Suspense } from 'react';
import { useAuth } from '../../context/AuthContext';
import MiCuentaMenu from '../shared/MiCuentaMenu';
import ThemeSwitch from '../shared/ThemeSwitch';
import './MaestroPanel.css';

const MaestroInicio     = lazy(() => import('./MaestroInicio'));
const MaestroAgenda     = lazy(() => import('./MaestroAgenda'));
const MaestroEquipo     = lazy(() => import('./MaestroEquipo'));
const MaestroVera       = lazy(() => import('./MaestroVera'));
const MaestroDocumentos = lazy(() => import('./MaestroDocumentos'));
const MaestroAnalisis   = lazy(() => import('./MaestroAnalisis'));

const MODULES = [
  { id: 'inicio',     label: 'Inicio',     icon: '🏠', desc: 'Tus OTs y avance' },
  { id: 'agenda',     label: 'Agenda',     icon: '📅', desc: 'Visitas programadas' },
  { id: 'analisis',   label: 'Análisis',   icon: '📊', desc: 'Tus problemas más frecuentes' },
  { id: 'equipo',     label: 'Mi Equipo',  icon: '👷', desc: 'Tu supervisor y colegas' },
  { id: 'consultar',  label: 'Consultar',  icon: '💬', desc: 'Pregúntale a Vera' },
  { id: 'documentos', label: 'Documentos', icon: '📁', desc: 'Planos del proyecto' },
];

function LoadingModule() {
  return <div className="mp-loading-module">Cargando…</div>;
}

export default function MaestroPanel({ logout }) {
  const { ejecutivo } = useAuth();
  const [modulo, setModulo] = useState('inicio');

  const moduloActivo = MODULES.find(m => m.id === modulo);

  return (
    <div className="mp-root">
      {/* ── Header sticky con backdrop blur (paridad supervisor) ── */}
      <header className="mp-header">
        <div className="mp-header-left">
          <span className="mp-header-icon">{moduloActivo?.icon}</span>
          <div>
            <h1 className="mp-header-title">{moduloActivo?.label}</h1>
            <p className="mp-header-desc">{moduloActivo?.desc}</p>
          </div>
        </div>
        <div className="mp-header-right">
          <ThemeSwitch />
          <MiCuentaMenu ejecutivo={ejecutivo} logout={logout} />
        </div>
      </header>

      {/* ── Contenido ── */}
      <main className="mp-content">
        <Suspense fallback={<LoadingModule />}>
          {modulo === 'inicio'     && <MaestroInicio     ejecutivo={ejecutivo} />}
          {modulo === 'agenda'     && <MaestroAgenda     ejecutivo={ejecutivo} />}
          {modulo === 'analisis'   && <MaestroAnalisis />}
          {modulo === 'equipo'     && <MaestroEquipo     ejecutivo={ejecutivo} />}
          {modulo === 'consultar'  && <MaestroVera       ejecutivo={ejecutivo} />}
          {modulo === 'documentos' && <MaestroDocumentos ejecutivo={ejecutivo} />}
        </Suspense>
      </main>

      {/* ── Tab bar inferior fija (paridad supervisor / cliente) ── */}
      <nav className="mp-tabbar" role="navigation">
        {MODULES.map(m => (
          <button
            key={m.id}
            type="button"
            className={`mp-tab-item${modulo === m.id ? ' active' : ''}`}
            onClick={() => setModulo(m.id)}
            title={m.desc}
          >
            <span className="mp-tab-icon">{m.icon}</span>
            <span className="mp-tab-label">{m.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
