// ClienteTabBar — bottom tab bar fija estilo app nativa iOS, compartida
// entre las vistas del cliente (Sprint 11).
//
// Siempre visible cuando el cliente está autenticado. Refleja la ruta
// actual y permite saltar entre Inicio, Mantenciones, Historial y Vera
// (chat para reportar un caso nuevo).

import React from 'react';
import './ClienteTabBar.css';

const TABS = [
  { id: 'inicio',       path: '/cliente',              label: 'Inicio',     icon: '🏠' },
  { id: 'vera',         path: '/cliente/vera',         label: 'Reportar',   icon: '💬' },
  { id: 'documentos',   path: '/cliente/documentos',   label: 'Documentos', icon: '📁' },
  { id: 'mantenciones', path: '/cliente/mantenciones', label: 'Mantención', icon: '🧰' },
];

function navegarA(path) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export default function ClienteTabBar({ activeTab }) {
  return (
    <nav className="ctb-root" aria-label="Navegación principal">
      {TABS.map(tab => {
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => navegarA(tab.path)}
            className={`ctb-item${isActive ? ' ctb-item--active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            aria-label={tab.label}
          >
            <span className="ctb-icon" aria-hidden="true">{tab.icon}</span>
            <span className="ctb-label">{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
