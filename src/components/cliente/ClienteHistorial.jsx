// ClienteHistorial — vista de casos cerrados del propietario (Sprint 10).
//
// Reusa el mismo endpoint /api/cliente/casos pero filtra por estado en
// {Cerrada, No aplica, No aplica en terreno}. Ordena por fecha_cierre desc
// para que lo más reciente quede arriba.

import React, { useEffect, useState, useCallback } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import { useUi } from '../../context/UiContext';
import VeraLogo from '../VeraLogo';
import MiCuentaMenuCliente from './MiCuentaMenuCliente';
import ClienteTabBar from './ClienteTabBar';
import './ClienteHistorial.css';
import './ClienteTabBar.css';

const ESTADOS_CERRADOS = new Set(['Cerrada', 'No aplica', 'No aplica en terreno']);

const ESTADO_LABELS = {
  'Cerrada':              { label: 'Cerrado', kind: 'cerrado' },
  'No aplica':            { label: 'No aplica postventa', kind: 'cerrado' },
  'No aplica en terreno': { label: 'No aplica postventa', kind: 'cerrado' },
};

function formatFecha(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-CL', {
    day: 'numeric', month: 'short', year: '2-digit',
  });
}

function navegarA(path) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function ThemeToggle() {
  const { theme, toggleTheme } = useUi();
  const isDark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Modo claro' : 'Modo oscuro'}
      title={isDark ? 'Modo claro' : 'Modo oscuro'}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        width: 30, height: 30, border: '0.5px solid var(--border-200)',
        borderRadius: 7, background: 'var(--bg-muted)', color: 'var(--ink-500)',
        cursor: 'pointer', fontFamily: 'inherit',
      }}
    >
      {isDark ? (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4"/>
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>
        </svg>
      ) : (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
        </svg>
      )}
    </button>
  );
}

function CasoHistorialCard({ caso }) {
  const meta = ESTADO_LABELS[caso.estado] || { label: caso.estado, kind: 'cerrado' };
  const dirs = [
    caso.vivienda?.codigo_vivienda,
    caso.vivienda?.proyecto_edificio,
  ].filter(Boolean).join(' · ');

  const handleClick = (e) => {
    e.preventDefault();
    navegarA(`/cliente/caso/${caso.id}`);
  };

  return (
    <a
      href={`/cliente/caso/${caso.id}`}
      onClick={handleClick}
      className={`ch-card ch-card--${meta.kind}`}
    >
      <div className="ch-card-top">
        <span className="ch-card-folio">{caso.folio || `Caso ${caso.id.slice(0, 6)}`}</span>
        <span className="ch-card-estado">{meta.label}</span>
      </div>

      <div className="ch-card-meta">
        {dirs && <div className="ch-meta-row">🏠 {dirs}</div>}
        {caso.partida && <div className="ch-meta-row ch-meta-row--soft">Partida: {caso.partida}</div>}
        {caso.procedimiento_nombre && (
          <div className="ch-meta-row">🔧 {caso.procedimiento_nombre}</div>
        )}
      </div>

      <div className="ch-card-footer">
        {caso.fecha_cierre && <span>Cerrado: {formatFecha(caso.fecha_cierre)}</span>}
        {!caso.fecha_cierre && caso.created_at && (
          <span>Ingresado: {formatFecha(caso.created_at)}</span>
        )}
        {caso.firma_propietario && <span className="ch-card-firma">✍ Firmado</span>}
      </div>
    </a>
  );
}

export default function ClienteHistorial() {
  const { fetchAuth } = useClienteAuth();
  const [cerrados, setCerrados] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAuth('/api/cliente/casos');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'No se pudo cargar el historial');
        return;
      }
      const lista = (data.casos || [])
        .filter(c => ESTADOS_CERRADOS.has(c.estado))
        .sort((a, b) => {
          const ax = a.fecha_cierre || a.created_at || '';
          const bx = b.fecha_cierre || b.created_at || '';
          return ax < bx ? 1 : ax > bx ? -1 : 0;
        });
      setCerrados(lista);
    } catch (err) {
      if (err.message !== 'Sesión expirada') {
        setError('Error de conexión.');
      }
    } finally {
      setLoading(false);
    }
  }, [fetchAuth]);

  useEffect(() => { cargar(); }, [cargar]);

  return (
    <div className="ch-root cliente-with-tabbar">
      <header className="ch-header">
        <button type="button" className="ch-back" onClick={() => navegarA('/cliente')}>
          ← Volver
        </button>
        <div className="ch-header-logo"><VeraLogo size={16} /></div>
        <div className="ch-header-actions">
          <ThemeToggle />
          <MiCuentaMenuCliente />
        </div>
      </header>

      <main className="ch-main">
        <section className="ch-intro">
          <h1 className="ch-titulo">Historial</h1>
          <p className="ch-sub">Tus casos cerrados, ordenados del más reciente al más antiguo.</p>
        </section>

        {loading && <div className="ch-loading">Cargando historial…</div>}

        {error && (
          <div className="ch-error">
            ⚠ {error}
            <button type="button" onClick={cargar}>Reintentar</button>
          </div>
        )}

        {!loading && !error && cerrados.length === 0 && (
          <div className="ch-empty">
            <div className="ch-empty-icon">🗂</div>
            <div className="ch-empty-text">Todavía no tienes casos cerrados.</div>
          </div>
        )}

        {!loading && !error && cerrados.length > 0 && (
          <div className="ch-list">
            {cerrados.map(c => <CasoHistorialCard key={c.id} caso={c} />)}
          </div>
        )}
      </main>

      <ClienteTabBar activeTab="historial" />
    </div>
  );
}
