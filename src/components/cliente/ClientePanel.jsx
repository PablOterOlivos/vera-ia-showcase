// ClientePanel — panel principal del cliente (propietario), mobile-first.
//
// Lista los casos del cliente. Cada caso muestra estado, vivienda,
// procedimiento (si hay) y supervisor asignado. Los que requieren acción
// (firmar entrega, completar checklist recepción) salen destacados.
//
// Sprint 8:    bienvenida primera vez + card "Mis mantenciones · X pendientes".
// Sprint 10:   mini-dashboard arriba (counters), cerrados a /cliente/historial,
//              card "Manual del propietario" cuando hay URL configurada.
// Sprint 13.1: bloque "Próximas visitas" con acción Reagendar.

import React, { useEffect, useState, useCallback } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import VeraLogo from '../VeraLogo';
import MiCuentaMenuCliente from './MiCuentaMenuCliente';
import ClienteNotifCampana from './ClienteNotifCampana';
import ClienteBienvenidaModal from './ClienteBienvenidaModal';
import ClienteTabBar from './ClienteTabBar';
import ReagendarModal from './ReagendarModal';
import { useUi } from '../../context/UiContext';
import './ClientePanel.css';
import './ClienteTabBar.css';

const ESTADOS_CERRADOS = new Set(['Cerrada', 'No aplica', 'No aplica en terreno']);
// Estados donde el caso tiene una visita pendiente y todavía es razonable
// reagendarla desde el lado del cliente. Cubre la visita del supervisor
// (Visita programada / Asignada) y la del maestro (OT emitida). Mantiene
// paridad con ESTADOS_REAGENDABLES en api/cliente/accion.js.
const ESTADOS_VISITA_PROXIMA = new Set(['Visita programada', 'Asignada', 'OT emitida']);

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

const ESTADO_LABELS = {
  'Nueva':                   { label: 'Recibida', kind: 'pendiente' },
  'Abierta':                 { label: 'En revisión', kind: 'pendiente' },
  'En revisión':             { label: 'En revisión', kind: 'pendiente' },
  'Evaluación':              { label: 'En evaluación', kind: 'pendiente' },
  'Visita programada':       { label: 'Visita programada', kind: 'progreso' },
  'visita_en_curso':         { label: 'Visita en curso', kind: 'progreso' },
  'En diagnóstico':          { label: 'En diagnóstico', kind: 'progreso' },
  'OT emitida':              { label: 'Trabajos por iniciar', kind: 'progreso' },
  'En ejecución':            { label: 'En reparación', kind: 'progreso' },
  'Reparación en ejecución': { label: 'En reparación', kind: 'progreso' },
  'QC pendiente':            { label: 'En revisión final', kind: 'progreso' },
  'QC rechazado':            { label: 'Re-trabajo en curso', kind: 'progreso' },
  'Entrega pendiente':       { label: 'Listo para entrega', kind: 'accion' },
  'Resuelta':                { label: 'Esperando tu firma', kind: 'accion' },
  'Cerrada':                 { label: 'Cerrado', kind: 'cerrado' },
  'No aplica':               { label: 'No aplica postventa', kind: 'cerrado' },
  'No aplica en terreno':    { label: 'No aplica postventa', kind: 'cerrado' },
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

function CasoCard({ caso }) {
  const meta = ESTADO_LABELS[caso.estado] || { label: caso.estado, kind: 'pendiente' };
  const dirs = [
    caso.vivienda?.codigo_vivienda,
    caso.vivienda?.proyecto_edificio,
  ].filter(Boolean).join(' · ');

  // SPA navigation con <a>: si el cliente tiene JS, interceptamos el click
  // y hacemos pushState (sin recargar). Si el JS está cacheado o falla,
  // el <a> funciona como link normal y carga la página entera.
  const handleClick = (e) => {
    e.preventDefault();
    navegarA(`/cliente/caso/${caso.id}`);
  };

  return (
    <a
      href={`/cliente/caso/${caso.id}`}
      onClick={handleClick}
      className={`cp-card cp-card--${meta.kind}${caso.accion_requerida ? ' cp-card--accion' : ''}`}
    >
      <div className="cp-card-top">
        <span className="cp-card-folio">{caso.folio || `Caso ${caso.id.slice(0, 6)}`}</span>
        <span className={`cp-estado cp-estado--${meta.kind}`}>{meta.label}</span>
      </div>

      {caso.accion_requerida && (
        <div className="cp-banner-accion">
          🔔 Necesitamos tu confirmación
        </div>
      )}

      <div className="cp-card-meta">
        {dirs && <div className="cp-meta-row">🏠 {dirs}</div>}
        {caso.vivienda?.direccion && (
          <div className="cp-meta-row cp-meta-row--soft">{caso.vivienda.direccion}</div>
        )}
        {caso.partida && <div className="cp-meta-row cp-meta-row--soft">Partida: {caso.partida}</div>}
        {caso.procedimiento_nombre && (
          <div className="cp-meta-row">🔧 {caso.procedimiento_nombre}</div>
        )}
        {caso.supervisor?.nombre && (
          <div className="cp-meta-row cp-meta-row--soft">Supervisor: {caso.supervisor.nombre}</div>
        )}
      </div>

      {caso.descripcion_problema && (
        <div className="cp-descripcion">
          <span className="cp-descripcion-label">Tu reporte</span>
          <p>{caso.descripcion_problema}</p>
        </div>
      )}

      <div className="cp-card-footer">
        <span>Ingresado: {formatFecha(caso.created_at)}</span>
        {caso.fecha_entrega && (
          <span>Entrega: {formatFecha(caso.fecha_entrega)}</span>
        )}
        {caso.fecha_cierre && (
          <span>Cerrado: {formatFecha(caso.fecha_cierre)}</span>
        )}
      </div>
    </a>
  );
}

// Sprint 13.1: card de próxima visita con acción Reagendar.
function ProximaVisitaCard({ caso, onReagendar }) {
  const fecha = caso.fecha_visita_tecnica
    ? new Date(caso.fecha_visita_tecnica + 'T00:00:00').toLocaleDateString('es-CL', {
        weekday: 'long', day: 'numeric', month: 'long',
      })
    : null;
  const folio = caso.folio || `Caso ${caso.id.slice(0, 6)}`;
  const handleVer = (e) => {
    e.preventDefault();
    navegarA(`/cliente/caso/${caso.id}`);
  };
  return (
    <div className="cp-visita">
      <div className="cp-visita-top">
        <span className="cp-visita-emoji" aria-hidden="true">📅</span>
        <div className="cp-visita-meta">
          <div className="cp-visita-fecha">{fecha || 'Fecha por confirmar'}</div>
          <div className="cp-visita-sub">
            {folio}{caso.supervisor?.nombre ? ` · Supervisor ${caso.supervisor.nombre.split(' ')[0]}` : ''}
          </div>
        </div>
      </div>
      <div className="cp-visita-actions">
        <a
          href={`/cliente/caso/${caso.id}`}
          onClick={handleVer}
          className="cp-visita-btn cp-visita-btn--ghost"
        >
          Ver caso
        </a>
        <button
          type="button"
          className="cp-visita-btn cp-visita-btn--primary"
          onClick={() => onReagendar(caso)}
        >
          Reagendar
        </button>
      </div>
    </div>
  );
}

// Mini-dashboard: 4 cards horizontal con counters. Las cards "Cerrados" y
// "Próx. mantención" son navegables (a historial y mantenciones).
function DashboardCards({ activos, accion, cerrados, proximaMantencion }) {
  const handleHistClick = (e) => {
    e.preventDefault();
    navegarA('/cliente/historial');
  };
  const handleMantClick = (e) => {
    e.preventDefault();
    navegarA('/cliente/mantenciones');
  };

  // Texto de la próxima mantención: "en X días" si está cerca, fecha corta
  // si está lejos.
  let mantencionTxt = '—';
  let mantencionLabel = 'Próx. mantención';
  if (proximaMantencion?.fecha_programada) {
    const hoy = new Date();
    const fecha = new Date(proximaMantencion.fecha_programada + 'T00:00:00');
    const diffDays = Math.ceil((fecha - hoy) / 86400000);
    if (diffDays <= 0) mantencionTxt = 'Hoy';
    else if (diffDays <= 30) mantencionTxt = `${diffDays}d`;
    else mantencionTxt = fecha.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' });
    mantencionLabel = proximaMantencion.nombre
      ? proximaMantencion.nombre.length > 18
        ? proximaMantencion.nombre.slice(0, 16) + '…'
        : proximaMantencion.nombre
      : 'Próx. mantención';
  }

  return (
    <div className="cp-dash">
      <div className={`cp-dash-card${activos > 0 ? ' cp-dash-card--info' : ''}`}>
        <div className="cp-dash-num">{activos}</div>
        <div className="cp-dash-lbl">{activos === 1 ? 'Activo' : 'Activos'}</div>
      </div>
      <div className={`cp-dash-card${accion > 0 ? ' cp-dash-card--alerta' : ''}`}>
        <div className="cp-dash-num">{accion}</div>
        <div className="cp-dash-lbl">Acción</div>
      </div>
      <a
        href="/cliente/mantenciones"
        onClick={handleMantClick}
        className={`cp-dash-card cp-dash-card--link${!proximaMantencion ? ' cp-dash-card--off' : ''}`}
        aria-label="Ver mantenciones"
      >
        <div className="cp-dash-num">{mantencionTxt}</div>
        <div className="cp-dash-lbl">{mantencionLabel}</div>
      </a>
      <a
        href="/cliente/historial"
        onClick={handleHistClick}
        className={`cp-dash-card cp-dash-card--link${cerrados === 0 ? ' cp-dash-card--off' : ''}`}
        aria-label="Ver historial de casos cerrados"
      >
        <div className="cp-dash-num">{cerrados}</div>
        <div className="cp-dash-lbl">Cerrados {cerrados > 0 && '→'}</div>
      </a>
    </div>
  );
}

// Widget de garantías LGUC — vencimiento de las 3 garantías (estructural,
// terminaciones, instalaciones) según art. 18 de la LGUC. Si no hay
// `vivienda` cargada todavía, no se renderiza. Si la vivienda existe
// pero NO tiene `fecha_entrega` registrada (caso edge: la inmobiliaria
// la cargó sin la fecha — bug detectado en simulación 3, propietario
// Maximiliano de Habitar Norte BM-204), mostramos un placeholder con
// instrucción clara en vez de retornar null silencioso.
function GarantiasCard({ vivienda }) {
  if (!vivienda) return null;
  const { fecha_entrega, vence_garantia_estructura, vence_garantia_terminaciones, vence_garantia_instalaciones } = vivienda;

  // Caso edge: vivienda sin fecha de entrega registrada → no podemos
  // calcular vencimientos. Mostramos card informativa con CTA.
  if (!fecha_entrega && !vence_garantia_estructura && !vence_garantia_terminaciones && !vence_garantia_instalaciones) {
    return (
      <section className="cp-section">
        <div className="cp-garantias">
          <div className="cp-garantias-head">
            <span className="cp-garantias-icon">🛡️</span>
            <div>
              <div className="cp-garantias-titulo">Tus garantías legales</div>
              <div className="cp-garantias-sub">
                Cubiertas por la LGUC (Ley General de Urbanismo y Construcciones), art. 18.
              </div>
            </div>
          </div>
          <div className="cp-garantias-empty">
            <p style={{ margin: '12px 0 6px', fontSize: 13, color: 'var(--text-soft)', lineHeight: 1.55 }}>
              ⚠️ <strong>Fecha de entrega no registrada</strong> en tu vivienda.
            </p>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.55 }}>
              Sin esta fecha no podemos calcular tus garantías legales (10 años obra gruesa, 5 años instalaciones, 3 años terminaciones).
              Contacta a tu inmobiliaria para que la registre.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const hoy = new Date();
  function calcularEstado(fechaIso) {
    if (!fechaIso) return { txt: '—', kind: 'na' };
    const fecha = new Date(fechaIso + 'T00:00:00');
    const diffMs = fecha - hoy;
    const diffDays = Math.ceil(diffMs / 86400000);
    if (diffDays < 0) return { txt: 'Vencida', kind: 'vencida', fecha };
    if (diffDays <= 90) return { txt: `Vence en ${diffDays}d`, kind: 'pronto', fecha };
    const diffMeses = Math.round(diffDays / 30);
    return { txt: diffMeses >= 12 ? `${Math.floor(diffMeses / 12)}a ${diffMeses % 12}m` : `${diffMeses} meses`, kind: 'vigente', fecha };
  }

  // Plazos según LGUC art. 18 (literal):
  //   a) 10 años — estructura soportante
  //   b)  5 años — elementos constructivos o instalaciones
  //   c)  3 años — terminaciones o acabados
  // (Las columnas GENERATED de la BD se corrigieron en migration sprint_15_29_lguc
  //  porque tenían instalaciones↔terminaciones invertidos. Antes este label
  //  decía 5/3/1 — bug visible al propietario detectado 2026-05-20.)
  const garantias = [
    { label: 'Obra gruesa / estructural', plazo: '10 años', estado: calcularEstado(vence_garantia_estructura) },
    { label: 'Instalaciones',             plazo: '5 años',  estado: calcularEstado(vence_garantia_instalaciones) },
    { label: 'Terminaciones',             plazo: '3 años',  estado: calcularEstado(vence_garantia_terminaciones) },
  ];

  return (
    <section className="cp-section">
      <div className="cp-garantias">
        <div className="cp-garantias-head">
          <span className="cp-garantias-icon">🛡️</span>
          <div>
            <div className="cp-garantias-titulo">Tus garantías legales</div>
            <div className="cp-garantias-sub">
              Cubiertas por la LGUC (Ley General de Urbanismo y Construcciones), art. 18.
            </div>
          </div>
        </div>
        <ul className="cp-garantias-list">
          {garantias.map((g) => (
            <li key={g.label} className={`cp-garantia cp-garantia--${g.estado.kind}`}>
              <div className="cp-garantia-label">
                <strong>{g.label}</strong>
                <span className="cp-garantia-plazo">{g.plazo}</span>
              </div>
              <div className="cp-garantia-estado">{g.estado.txt}</div>
            </li>
          ))}
        </ul>
        {fecha_entrega && (
          <div className="cp-garantias-foot">
            Fecha de entrega registrada: {new Date(fecha_entrega + 'T00:00:00').toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })}
          </div>
        )}
      </div>
    </section>
  );
}

export default function ClientePanel() {
  const { cliente, session, fetchAuth, updateCliente } = useClienteAuth();
  const [casos, setCasos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showBienvenida, setShowBienvenida] = useState(false);
  const [casoReagendar, setCasoReagendar] = useState(null);
  const [proximaMantencion, setProximaMantencion] = useState(null);
  const [viviendaInfo, setViviendaInfo] = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAuth('/api/cliente/casos');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || 'No se pudieron cargar tus casos.';
        const debug = data.detail ? ` · ${data.detail}` : '';
        setError(msg + debug);
        return;
      }
      setCasos(data.casos || []);
      setProximaMantencion(data.mantenciones?.proxima || null);
      setViviendaInfo(data.vivienda_info || null);

      // Sincronizar onboarded_at desde la API con la sesión local. Si la
      // sesión local lo tiene null pero la API devuelve algo (cliente más
      // viejo que la columna, o que cerró el modal en otra pestaña), evitamos
      // mostrar el modal de nuevo.
      if (data.cliente?.onboarded_at && !cliente?.onboarded_at) {
        updateCliente({ onboarded_at: data.cliente.onboarded_at });
      } else if (!cliente?.onboarded_at && data.cliente?.onboarded_at == null) {
        setShowBienvenida(true);
      }
    } catch (err) {
      // Si fetchAuth lanzó "Sesión expirada" ya hizo logout; el render
      // baja al login automáticamente vía isAuthenticated=false en App.
      if (err.message !== 'Sesión expirada') {
        setError('Error de conexión. Intentá de nuevo.');
      }
    } finally {
      setLoading(false);
    }
  }, [fetchAuth, cliente?.onboarded_at, updateCliente]);

  useEffect(() => { cargar(); }, [cargar]);

  // Sprint 10: separar cerrados (van a /cliente/historial) de los activos.
  const casosAbiertos    = casos.filter(c => !ESTADOS_CERRADOS.has(c.estado));
  const casosCerrados    = casos.filter(c =>  ESTADOS_CERRADOS.has(c.estado));
  const casosConAccion   = casosAbiertos.filter(c => c.accion_requerida);
  const casosSinAccion   = casosAbiertos.filter(c => !c.accion_requerida);

  // Sprint 13.1: próximas visitas reagendables (estado válido + fecha hoy o
  // futuro). Comparamos contra hoy en zona Chile, no UTC: si el cliente entra
  // a las 11 PM, fecha_visita_tecnica = hoy (Chile) seguiría siendo válida
  // aunque en UTC ya sea mañana.
  const hoyIso = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
  const proximasVisitas = casosAbiertos
    .filter(c => ESTADOS_VISITA_PROXIMA.has(c.estado))
    .filter(c => c.fecha_visita_tecnica && c.fecha_visita_tecnica >= hoyIso)
    .sort((a, b) => (a.fecha_visita_tecnica < b.fecha_visita_tecnica ? -1 : 1));

  return (
    <div className="cp-root cliente-with-tabbar">
      <header className="cp-header">
        <div className="cp-header-left">
          <VeraLogo size={18} />
        </div>
        <div className="cp-header-right">
          <ClienteNotifCampana token={session?.token} />
          <ThemeToggle />
          <MiCuentaMenuCliente />
        </div>
      </header>

      <div className="cp-saludo">
        <div className="cp-saludo-hi">Hola, {cliente?.nombre_completo?.split(' ')[0] || 'propietario'}</div>
        <div className="cp-saludo-sub">
          {cliente?.vivienda?.codigo_vivienda
            ? `Vivienda ${cliente.vivienda.codigo_vivienda}${cliente.vivienda.proyecto_edificio ? ' · ' + cliente.vivienda.proyecto_edificio : ''}`
            : 'Tu portal de postventa'}
        </div>
      </div>

      <main className="cp-main">
        {loading && <div className="cp-loading">Cargando tus casos…</div>}

        {error && (
          <div className="cp-error">
            ⚠ {error}
            <button type="button" onClick={cargar}>Reintentar</button>
          </div>
        )}

        {!loading && !error && (
          <>
            <DashboardCards
              activos={casosAbiertos.length}
              accion={casosConAccion.length}
              cerrados={casosCerrados.length}
              proximaMantencion={proximaMantencion}
            />

            <GarantiasCard vivienda={viviendaInfo} />
            <ManualPropietarioCard cliente={cliente} />
            <DocumentosTecnicosCard token={session?.token} />
            <PushCard token={session?.token} />

            {/* Sprint 13.1: próximas visitas técnicas con acción Reagendar. */}
            {proximasVisitas.length > 0 && (
              <section className="cp-section">
                <h2 className="cp-section-titulo">📅 Próximas visitas</h2>
                <div className="cp-list">
                  {proximasVisitas.map(c => (
                    <ProximaVisitaCard
                      key={c.id}
                      caso={c}
                      onReagendar={setCasoReagendar}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* "Acción requerida": casos que esperan confirmación del cliente.
                Las mantenciones vencidas viven en su propia tab — no se mezclan
                aquí para no duplicar info entre el inicio y "Mantención". */}
            {casosConAccion.length > 0 && (
              <section className="cp-section">
                <h2 className="cp-section-titulo">🔔 Acción requerida</h2>
                <div className="cp-list">
                  {casosConAccion.map(c => <CasoCard key={c.id} caso={c} />)}
                </div>
              </section>
            )}

            {casosAbiertos.length === 0 && (
              <div className="cp-empty">
                <div className="cp-empty-icon">📭</div>
                <div className="cp-empty-titulo">Sin casos abiertos</div>
                <div className="cp-empty-sub">
                  {casosCerrados.length > 0
                    ? 'Tus casos resueltos están en el historial.'
                    : 'Cuando reportes algún problema con Vera, vas a verlo aquí.'}
                </div>
              </div>
            )}

            {casosSinAccion.length > 0 && (
              <section className="cp-section">
                <h2 className="cp-section-titulo">
                  {casosConAccion.length > 0 ? 'Otros casos en curso' : 'Tus casos en curso'}
                </h2>
                <div className="cp-list">
                  {casosSinAccion.map(c => <CasoCard key={c.id} caso={c} />)}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      <footer className="cp-footer">
        <span>Vera.ia · Portal del propietario</span>
        {cliente?.email && <span className="cp-footer-email">{cliente.email}</span>}
      </footer>

      {showBienvenida && (
        <ClienteBienvenidaModal onClose={() => setShowBienvenida(false)} />
      )}

      {casoReagendar && (
        <ReagendarModal
          caso={casoReagendar}
          onClose={() => setCasoReagendar(null)}
          onSuccess={() => {
            setCasoReagendar(null);
            cargar();
          }}
        />
      )}

      <ClienteTabBar activeTab="inicio" />
    </div>
  );
}


// URL del Manual de Postventa CChC oficial. Si la inmobiliaria configura
// uno propio (REACT_APP_MANUAL_CCHC_URL o vivienda.manual_url), se prefiere
// el de ellos. Si no, siempre mostramos el oficial — el cliente nunca debe
// quedar sin acceso a este recurso.
const MANUAL_CCHC_OFICIAL = 'https://www.cchc.cl/comunicaciones/publicaciones/guia-de-postventa';

function ManualPropietarioCard({ cliente }) {
  const urlCustom = process.env.REACT_APP_MANUAL_CCHC_URL || cliente?.vivienda?.manual_url;
  const url = urlCustom || MANUAL_CCHC_OFICIAL;
  const esCustom = !!urlCustom;
  return (
    <section className="cp-section">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="cp-manual-card"
      >
        <div className="cp-manual-icono">📘</div>
        <div className="cp-manual-body">
          <div className="cp-manual-titulo">
            {esCustom ? 'Manual del propietario' : 'Guía de postventa CChC'}
          </div>
          <div className="cp-manual-sub">
            {esCustom
              ? 'Mantenciones recomendadas, garantías legales (LGUC) y cuidado de tu vivienda.'
              : 'Documento oficial de la Cámara Chilena de la Construcción con tus derechos, garantías legales (LGUC) y mantenciones recomendadas.'}
          </div>
        </div>
        <div className="cp-manual-cta">Abrir →</div>
      </a>
    </section>
  );
}

// Card de documentos técnicos del proyecto (Sprint 15.11).
// Planos, EETT, plan de emergencia y otros documentos técnicos que la
// inmobiliaria/constructora subió al sistema y que Vera ya verificó.
// El propietario los puede descargar para uso propio (referencia,
// mantenciones, reclamaciones de garantía).
const TIPO_TECNICO_INFO = {
  tecnico_planos_viviendas:   { icono: '📐', label: 'Planos de mi vivienda' },
  tecnico_planos_condominio:  { icono: '🗺️', label: 'Planos del condominio' },
  tecnico_plan_emergencia:    { icono: '🚨', label: 'Plan de emergencia' },
  tecnico_eett:               { icono: '📋', label: 'Especificaciones técnicas (EETT)' },
  tecnico_red_gas:            { icono: '🔥', label: 'Red de gas' },
  tecnico_sala_bombas:        { icono: '⚙️', label: 'Sala de bombas' },
  tecnico_otros:              { icono: '📎', label: 'Otros documentos técnicos' },
};

function DocumentosTecnicosCard({ token }) {
  const [docs, setDocs]       = React.useState(null); // null = cargando, [] = vacío
  const [error, setError]     = React.useState(null);
  const [opening, setOpening] = React.useState(null); // id del doc que se está abriendo

  React.useEffect(() => {
    if (!token) return;
    let cancelado = false;
    (async () => {
      try {
        const r = await fetch('/api/cliente/casos?view=tecnicos', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Error cargando documentos');
        if (!cancelado) setDocs(j.items || []);
      } catch (e) {
        if (!cancelado) { setError(e.message); setDocs([]); }
      }
    })();
    return () => { cancelado = true; };
  }, [token]);

  async function abrir(doc) {
    if (opening) return;
    setOpening(doc.id);
    try {
      const r = await fetch(`/api/cliente/casos?view=tecnico_url&doc_id=${doc.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const j = await r.json();
      if (!r.ok || !j.url) throw new Error(j.error || 'No se pudo abrir');
      window.open(j.url, '_blank', 'noopener');
    } catch (e) {
      alert('No se pudo abrir el documento: ' + e.message);
    } finally {
      setOpening(null);
    }
  }

  // Loading silencioso o sin documentos → no renderizamos la card
  // (no contaminamos el dashboard con secciones vacías).
  if (docs === null || (docs.length === 0 && !error)) return null;

  return (
    <section className="cp-section">
      <h2 className="cp-section-titulo">📁 Documentos técnicos de tu proyecto</h2>
      <p className="cp-section-sub" style={{ fontSize: 13, color: 'var(--text-muted)', margin: '0 0 12px' }}>
        Planos, EETT y documentos técnicos que la constructora entregó. Te sirven
        para mantenciones, garantías y consultas con especialistas.
      </p>
      {error && <div className="cp-error" style={{ marginBottom: 10 }}>⚠ {error}</div>}
      <div className="cp-doctec-list">
        {docs.map(d => {
          const info = TIPO_TECNICO_INFO[d.tipo] || TIPO_TECNICO_INFO.tecnico_otros;
          const aprobado = d.verificado_vera_at && d.verificado_cliente_at;
          return (
            <button
              type="button"
              key={d.id}
              className="cp-doctec-item"
              onClick={() => abrir(d)}
              disabled={opening === d.id}
            >
              <span className="cp-doctec-icono">{info.icono}</span>
              <div className="cp-doctec-info">
                <div className="cp-doctec-titulo">{info.label}</div>
                <div className="cp-doctec-meta">
                  {d.nombre_archivo}
                  {aprobado && <span style={{ color: 'var(--green, #16a34a)', marginLeft: 6 }}>· ✓ Aprobado</span>}
                </div>
              </div>
              <span className="cp-doctec-cta">
                {opening === d.id ? '…' : 'Abrir →'}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// Card para activar push notifications (PWA) en el dispositivo del cliente.
// Si el browser no soporta push o el cliente ya está suscrito, oculta o
// cambia el texto del CTA.
function PushCard({ token }) {
  const [estado, setEstado] = React.useState(null);
  const [pending, setPending] = React.useState(false);

  React.useEffect(() => {
    let cancelado = false;
    import('../../lib/pushNotifCliente').then(m => {
      m.getEstadoActualCliente().then(s => { if (!cancelado) setEstado(s); });
    });
    return () => { cancelado = true; };
  }, []);

  if (!estado || !estado.soportado) return null;
  const activo     = estado.permiso === 'granted' && estado.suscrito;
  const bloqueado  = estado.permiso === 'denied';

  async function toggle() {
    if (pending || !token) return;
    setPending(true);
    try {
      const m = await import('../../lib/pushNotifCliente');
      if (activo) {
        await m.desuscribirCliente(token);
        setEstado(s => ({ ...s, suscrito: false }));
      } else {
        if (bloqueado) {
          alert('Las notificaciones están bloqueadas. Habilitalas desde la configuración del navegador.');
          return;
        }
        await m.solicitarPermisoCliente(token);
        setEstado({ soportado: true, permiso: 'granted', suscrito: true });
      }
    } catch (e) {
      alert(e.message || 'No se pudo cambiar el estado de las alertas.');
    } finally { setPending(false); }
  }

  return (
    <section className="cp-section">
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        className="cp-manual-card"
        style={{ cursor: pending ? 'wait' : 'pointer', textAlign: 'left', width: '100%', border: 'none', borderLeft: '3px solid var(--vera-orange)' }}
      >
        <div className="cp-manual-icono">{activo ? '📱' : '🔕'}</div>
        <div className="cp-manual-body">
          <div className="cp-manual-titulo">
            {activo ? 'Alertas activas en este dispositivo' : 'Activá alertas en tu celular'}
          </div>
          <div className="cp-manual-sub">
            {activo
              ? 'Recibís notif al instante cuando te toca una mantención o se actualiza un caso.'
              : 'Recibí en el celular o computador cuando te toca una mantención, además del email.'}
          </div>
        </div>
        <div className="cp-manual-cta">
          {pending ? '…' : activo ? 'Desactivar' : 'Activar →'}
        </div>
      </button>
    </section>
  );
}
