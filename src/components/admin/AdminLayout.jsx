import React, { useState, useEffect, lazy, Suspense } from 'react';
import ErrorBoundary from '../ErrorBoundary';
import MiCuentaMenu from '../shared/MiCuentaMenu';
import ThemeSwitch from '../shared/ThemeSwitch';
import AdminBienvenidaModal from './AdminBienvenidaModal';
import './AdminLayout.css';

const AdminDashboard     = lazy(() => import('./AdminDashboard'));
const AdminProyectos     = lazy(() => import('./AdminProyectos'));
const AdminPropietarios  = lazy(() => import('./AdminPropietarios'));
const AdminEjecutivos    = lazy(() => import('./AdminEjecutivos'));
const AdminTrabajadores  = lazy(() => import('./AdminTrabajadores'));
const AdminDocumentos    = lazy(() => import('./AdminDocumentos'));
const AdminNotificaciones = lazy(() => import('./AdminNotificaciones'));
const AdminConfiguracion = lazy(() => import('./AdminConfiguracion'));
const AdminCasos         = lazy(() => import('./AdminCasos'));
const AdminInspecciones  = lazy(() => import('./AdminInspecciones'));
const AdminRanking       = lazy(() => import('./AdminRanking'));
const AdminCotizaciones  = lazy(() => import('./AdminCotizaciones'));
const AdminEmergencias   = lazy(() => import('../CodigosRojos'));
const AdminBenchmark     = lazy(() => import('../Benchmarking'));
const AdminInformeIA     = lazy(() => import('../PremiumTab'));

// Sprint 13.12 — Refactor del admin para que solo contenga lo que le
// corresponde al admin de UNA inmobiliaria. Sacamos:
//   - Inmobiliarias (movido al panel superadmin)
//   - Clientes (duplicaba Propietarios — mergeado)
//   - Flujo del proceso (gráfico documental — vivirá en help/docs)
//   - Facturación & IA (movido al superadmin: es contabilidad del SaaS Vera)
// Menú agrupado por flujo lógico del admin:
//
//   1. OPERACIÓN — lo urgente y diario (Emergencias arriba para que un
//      caso crítico no quede sepultado bajo Cotizaciones que casi no se
//      usa).
//   2. ANÁLISIS — reportes y métricas.
//   3. DATOS MAESTROS — el catálogo que rara vez se toca: proyectos,
//      gente, trabajadores. Set-up y mantenimiento.
//   4. CONFIGURACIÓN — settings, plantillas, archivos.
//
// Cotizaciones bajó del 1er lugar al medio del grupo "Operación": en
// producción tenemos 0 cotizaciones pendientes históricas (el flujo
// supervisor → admin no se está usando todavía), no tiene sentido que
// sea el primer item visible.
const MODULES = [
  // ── Operación ────────────────────────────────────────────────────────
  { id: 'emergencias',    label: 'Emergencias',            icon: '🚨', group: 'Operación' },
  { id: 'casos',          label: 'Casos',                  icon: '📋', group: 'Operación' },
  { id: 'cotizaciones',   label: 'Cotizaciones',           icon: '💰', group: 'Operación' },
  { id: 'inspecciones',   label: 'Inspecciones',           icon: '🔬', group: 'Operación' },
  // ── Análisis ─────────────────────────────────────────────────────────
  { id: 'dashboard',      label: 'Dashboard',              icon: '📊', group: 'Análisis' },
  { id: 'ranking',        label: 'Ranking & KPIs',         icon: '🏆', group: 'Análisis' },
  { id: 'benchmark',      label: 'Benchmark CChC',         icon: '📈', group: 'Análisis' },
  { id: 'informe-ia',     label: 'Informe Vera',           icon: '✨', group: 'Análisis' },
  // ── Datos maestros ───────────────────────────────────────────────────
  { id: 'proyectos',      label: 'Proyectos y Viviendas',  icon: '🏘', group: 'Datos' },
  { id: 'propietarios',   label: 'Propietarios',           icon: '👥', group: 'Datos' },
  { id: 'trabajadores',   label: 'Trabajadores',           icon: '👷', group: 'Datos' },
  { id: 'ejecutivos',     label: 'Ejecutivos',             icon: '👤', group: 'Datos' },
  // ── Configuración ────────────────────────────────────────────────────
  { id: 'documentos',     label: 'Documentos',             icon: '📁', group: 'Configuración' },
  { id: 'notificaciones', label: 'Notificaciones',         icon: '🔔', group: 'Configuración' },
  { id: 'configuracion',  label: 'Configuración',          icon: '⚙️', group: 'Configuración' },
];

function LoadingModule() {
  return (
    <div style={{ padding: 48, textAlign: 'center', color: 'var(--ink-400)', fontSize: 13 }}>
      Cargando módulo…
    </div>
  );
}

export default function AdminLayout({ ejecutivo, logout }) {
  // Tour primer login: mostrar si onboarded_at es null. Una vez que el
  // admin lo cierra (o saltea), queda timestamp y no vuelve a aparecer.
  const [showBienvenida, setShowBienvenida] = useState(
    !!ejecutivo && ejecutivo.rol === 'admin' && !ejecutivo.onboarded_at
  );
  // Sprint 15.28: el superadmin abre /admin desde el drawer de su panel con
  // ?modulo=ejecutivos&inm=<id> para pre-filtrar. Si el query string trae
  // valores válidos, los usamos como estado inicial.
  const queryInicial = (() => {
    if (typeof window === 'undefined') return { modulo: null, inm: null };
    const p = new URLSearchParams(window.location.search);
    const m = p.get('modulo');
    const i = p.get('inm');
    return {
      modulo: MODULES.some(x => x.id === m) ? m : null,
      inm: i || null,
    };
  })();
  const [modulo,   setModulo]   = useState(queryInicial.modulo || 'cotizaciones');
  const [navInmId, setNavInmId] = useState(queryInicial.inm);
  const moduloActivo = MODULES.find(m => m.id === modulo);

  // Limpiar el query string después de leerlo para que un refresh manual no
  // mantenga el filtro pegado (UX confusa si el usuario navega manualmente).
  useEffect(() => {
    if (queryInicial.modulo || queryInicial.inm) {
      const url = new URL(window.location.href);
      url.searchParams.delete('modulo');
      url.searchParams.delete('inm');
      window.history.replaceState({}, '', url.pathname + url.hash);
    }
  }, []); // solo al montar — queryInicial es snapshot del mount

  // Navegar a otro módulo pre-filtrando por inmobiliaria
  const navegarA = (moduloId, inmId = null) => {
    setNavInmId(inmId);
    setModulo(moduloId);
  };

  // Al cambiar de módulo manualmente desde el sidebar, limpiar el filtro
  const cambiarModulo = (id) => {
    setNavInmId(null);
    setModulo(id);
  };

  return (
    <div className="admin-root">
      {/* ── Sidebar ── */}
      <aside className="admin-sidebar">
        <div className="admin-sidebar-brand">
          <span className="admin-sidebar-badge">ADMIN</span>
          <span className="admin-sidebar-title">Vera.ia</span>
        </div>

        <nav className="admin-nav">
          {MODULES.map((m, i) => {
            const prev = MODULES[i - 1];
            const showHeader = !prev || prev.group !== m.group;
            return (
              <React.Fragment key={m.id}>
                {showHeader && m.group && (
                  <div className="admin-nav-group" aria-hidden="true">{m.group}</div>
                )}
                <button
                  type="button"
                  className={`admin-nav-item${modulo === m.id ? ' active' : ''}`}
                  onClick={() => cambiarModulo(m.id)}
                  title={m.label}
                >
                  <span className="nav-icon">{m.icon}</span>
                  <span className="nav-label">{m.label}</span>
                </button>
              </React.Fragment>
            );
          })}
        </nav>

      </aside>

      {/* ── Main ── */}
      <div className="admin-main">
        <header className="admin-header">
          <div className="admin-header-left">
            <span className="admin-header-module">{moduloActivo?.icon} {moduloActivo?.label}</span>
            <TrialBadge inmobiliaria={ejecutivo?.inmobiliaria} />
          </div>
          <div className="admin-header-right">
            <ThemeSwitch />
            <MiCuentaMenu
              ejecutivo={ejecutivo}
              logout={logout}
            />
          </div>
        </header>

        <main className="admin-content">
          <Suspense fallback={<LoadingModule />}>
            {modulo === 'dashboard' && (
              <ErrorBoundary view="admin-dashboard">
                <AdminDashboard onNavegar={navegarA} />
              </ErrorBoundary>
            )}
            {modulo === 'proyectos' && (
              <ErrorBoundary view="admin-proyectos">
                <AdminProyectos inmInicialId={navInmId} />
              </ErrorBoundary>
            )}
            {modulo === 'propietarios' && (
              <ErrorBoundary view="admin-propietarios">
                <AdminPropietarios inmInicialId={navInmId} />
              </ErrorBoundary>
            )}
            {modulo === 'ejecutivos' && (
              <ErrorBoundary view="admin-ejecutivos">
                <AdminEjecutivos inmInicialId={navInmId} />
              </ErrorBoundary>
            )}
            {modulo === 'trabajadores' && (
              <ErrorBoundary view="admin-trabajadores">
                <AdminTrabajadores />
              </ErrorBoundary>
            )}
            {modulo === 'documentos' && (
              <ErrorBoundary view="admin-documentos">
                <AdminDocumentos />
              </ErrorBoundary>
            )}
            {modulo === 'notificaciones' && (
              <ErrorBoundary view="admin-notificaciones">
                <AdminNotificaciones />
              </ErrorBoundary>
            )}
            {modulo === 'configuracion' && (
              <ErrorBoundary view="admin-configuracion">
                <AdminConfiguracion />
              </ErrorBoundary>
            )}
            {modulo === 'casos' && (
              <ErrorBoundary view="admin-casos">
                <AdminCasos inmInicialId={navInmId} />
              </ErrorBoundary>
            )}
            {modulo === 'inspecciones' && (
              <ErrorBoundary view="admin-inspecciones">
                <AdminInspecciones />
              </ErrorBoundary>
            )}
            {modulo === 'ranking' && (
              <ErrorBoundary view="admin-ranking">
                <AdminRanking />
              </ErrorBoundary>
            )}
            {modulo === 'cotizaciones' && (
              <ErrorBoundary view="admin-cotizaciones">
                <AdminCotizaciones />
              </ErrorBoundary>
            )}
            {modulo === 'emergencias' && (
              <ErrorBoundary view="admin-emergencias">
                <AdminEmergencias />
              </ErrorBoundary>
            )}
            {modulo === 'benchmark' && (
              <ErrorBoundary view="admin-benchmark">
                <AdminBenchmark />
              </ErrorBoundary>
            )}
            {modulo === 'informe-ia' && (
              <ErrorBoundary view="admin-informe-ia">
                <AdminInformeIA plan={ejecutivo?.inmobiliaria?.plan ?? 'Starter'} />
              </ErrorBoundary>
            )}
          </Suspense>
        </main>
      </div>

      {showBienvenida && (
        <AdminBienvenidaModal
          ejecutivoId={ejecutivo?.id}
          onClose={() => setShowBienvenida(false)}
        />
      )}
    </div>
  );
}

// ── Badge de plan Trial con días restantes ─────────────────────────────
// Visible en el header del admin solo si la inmobiliaria está en estado
// 'Trial'. Calcula días desde fecha_inicio o created_at + 30 días.
function TrialBadge({ inmobiliaria }) {
  if (!inmobiliaria || inmobiliaria.estado_cuenta !== 'Trial') return null;

  const desde = inmobiliaria.fecha_inicio || inmobiliaria.created_at;
  if (!desde) return null;
  const inicio = new Date(desde);
  const fin = new Date(inicio.getTime() + 30 * 24 * 60 * 60 * 1000);
  const diasRestantes = Math.ceil((fin.getTime() - Date.now()) / (24 * 60 * 60 * 1000));

  // Color cambia con la urgencia
  let bg = 'rgba(245,158,11,0.15)', color = '#b45309', label;
  if (diasRestantes <= 0) {
    bg = 'rgba(220,38,38,0.15)'; color = '#dc2626';
    label = 'Trial · Expirado';
  } else if (diasRestantes <= 7) {
    bg = 'rgba(220,38,38,0.10)'; color = '#dc2626';
    label = `Trial · ${diasRestantes} día${diasRestantes === 1 ? '' : 's'} restantes`;
  } else {
    label = `Trial · ${diasRestantes} días restantes`;
  }

  return (
    <span
      style={{
        marginLeft: 12,
        fontSize: 11,
        fontWeight: 700,
        background: bg,
        color,
        padding: '4px 10px',
        borderRadius: 12,
        whiteSpace: 'nowrap',
      }}
      title="Tu cuenta está en período de prueba. Hablá con tu contacto en Vera para pasar a plan pago."
    >
      {label}
    </span>
  );
}
