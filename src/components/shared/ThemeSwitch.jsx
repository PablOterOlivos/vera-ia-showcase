// ThemeSwitch — selector de 3 modos: light / dark / auto (sigue al sistema)
// Sprint 15.3.
//
// Reemplaza el botón binario `btn-theme-toggle` que solo cambiaba entre
// light y dark. Ahora el user puede elegir explícitamente el modo, o
// dejarlo en 'auto' para que siga el `prefers-color-scheme` del SO.
//
// Uso:
//   import ThemeSwitch from '../shared/ThemeSwitch';
//   <ThemeSwitch />

import React from 'react';
import { useUi } from '../../context/UiContext';
import './ThemeSwitch.css';

export default function ThemeSwitch() {
  const { themeMode, setMode } = useUi();

  return (
    <div className="theme-switch" role="radiogroup" aria-label="Modo de visualización">
      <button
        type="button"
        role="radio"
        aria-checked={themeMode === 'light'}
        className={`theme-switch-btn${themeMode === 'light' ? ' theme-switch-btn--active' : ''}`}
        onClick={() => setMode('light')}
        title="Modo claro"
      >
        {/* Sol */}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </svg>
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={themeMode === 'dark'}
        className={`theme-switch-btn${themeMode === 'dark' ? ' theme-switch-btn--active' : ''}`}
        onClick={() => setMode('dark')}
        title="Modo oscuro"
      >
        {/* Luna */}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={themeMode === 'auto'}
        className={`theme-switch-btn${themeMode === 'auto' ? ' theme-switch-btn--active' : ''}`}
        onClick={() => setMode('auto')}
        title="Seguir configuración del sistema"
      >
        {/* Monitor */}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2" y="3" width="20" height="14" rx="2" />
          <line x1="8" y1="21" x2="16" y2="21" />
          <line x1="12" y1="17" x2="12" y2="21" />
        </svg>
      </button>
    </div>
  );
}
