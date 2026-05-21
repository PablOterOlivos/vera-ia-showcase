// ──────────────────────────────────────────────────────────────────────────
// Sprint 15.14 — Dashboard de salud del sistema.
//
// Vista operativa para detectar problemas en vivo: errores activos en
// app_errors, fan-out de notificaciones, último run del cron, docs
// pendientes de verificación, pilotos activos, imports, visitas
// próximas. Complemento de SuperadminCapacidad (que mide uso vs límite).
// ──────────────────────────────────────────────────────────────────────────
import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import './SuperadminSalud.css';

const REFRESH_MS = 60_000;

export default function SuperadminSalud() {
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const { data: rpc, error: err } = await supabase.rpc('superadmin_salud');
      if (err) throw err;
      setData(rpc);
      setUpdatedAt(new Date());
    } catch (e) {
      setError(e.message || 'Error consultando salud');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    cargar();
    const t = setInterval(cargar, REFRESH_MS);
    return () => clearInterval(t);
  }, [cargar]);

  if (loading && !data) {
    return <div className="ss-loading">Cargando salud del sistema…</div>;
  }

  if (error && !data) {
    return (
      <div className="ss-error">
        ⚠ {error}
        <button type="button" onClick={cargar}>Reintentar</button>
      </div>
    );
  }

  const errores      = data?.errores || {};
  const notif        = data?.notif || {};
  const cron         = data?.cron_recordatorio || {};
  const pilotos      = data?.pilotos || {};
  const docs         = data?.documentos || {};
  const ultimoCronStr = cron.ultimo_envio
    ? new Date(cron.ultimo_envio).toLocaleString('es-CL')
    : '—';

  // Semáforos básicos
  const statusErrores =
    errores._24h === 0 ? 'ok' : errores._24h <= 3 ? 'warn' : 'critico';
  const statusNotif =
    notif.errores_24h === 0 ? 'ok'
      : notif.errores_24h <= 3 ? 'warn' : 'critico';
  const statusCron = (() => {
    if (!cron.ultimo_envio) return 'warn';
    const horas = (Date.now() - new Date(cron.ultimo_envio).getTime()) / 36e5;
    return horas < 30 ? 'ok' : horas < 50 ? 'warn' : 'critico';
  })();
  const statusDocs = (docs.pendientes_vera || 0) === 0 ? 'ok' : 'warn';

  // Gráfico simple de barras para errores serie 14d
  const serie = errores.serie14d || [];
  const maxSerie = Math.max(1, ...serie.map(s => s.n));

  return (
    <div className="ss-root">
      <header className="ss-header">
        <h2>🩺 Salud del sistema</h2>
        <div className="ss-header-right">
          {updatedAt && (
            <span className="ss-updated">
              Actualizado {updatedAt.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button type="button" className="ss-refresh" onClick={cargar} disabled={loading}>
            {loading ? '…' : '↻ Refrescar'}
          </button>
        </div>
      </header>

      {/* ── Semáforos ── */}
      <div className="ss-grid-status">
        <StatusCard
          status={statusErrores}
          icono="🛡"
          titulo="Errores activos"
          valor={errores._24h ?? 0}
          unidad={errores._24h === 1 ? 'evento (24h)' : 'eventos (24h)'}
          sub={`${errores._7d ?? 0} en últimos 7 días`}
        />
        <StatusCard
          status={statusNotif}
          icono="📨"
          titulo="Notificaciones"
          valor={notif._24h ?? 0}
          unidad="enviadas (24h)"
          sub={`${notif.errores_24h ?? 0} con error`}
        />
        <StatusCard
          status={statusCron}
          icono="🔔"
          titulo="Cron recordatorios"
          valor={cron.n_24h ?? 0}
          unidad="envíos (24h)"
          sub={`Último: ${ultimoCronStr}`}
        />
        <StatusCard
          status={statusDocs}
          icono="📄"
          titulo="Docs pendientes Vera"
          valor={docs.pendientes_vera ?? 0}
          unidad="por verificar"
          sub={`${docs.total ?? 0} totales`}
        />
      </div>

      {/* ── KPIs operacionales secundarios ── */}
      <section className="ss-section">
        <h3 className="ss-section-title">Operación</h3>
        <div className="ss-grid-kpi">
          <Kpi label="Pilotos activos"
               valor={pilotos.activos ?? 0}
               sub={`de ${pilotos.total_inmobiliarias ?? 0} clientes totales`} />
          <Kpi label="Imports al sistema (24h)"
               valor={data?.imports_24h ?? 0}
               sub="planillas verificadas → BD" />
          <Kpi label="Visitas próximas (7d)"
               valor={data?.visitas_proximas_7d ?? 0}
               sub="casos con fecha técnica" />
        </div>
      </section>

      {/* ── Errores: serie 14d ── */}
      {serie.length > 0 && (
        <section className="ss-section">
          <h3 className="ss-section-title">Errores · últimos 14 días</h3>
          <div className="ss-chart-bars">
            {serie.map(s => (
              <div className="ss-bar-col" key={s.dia} title={`${s.dia}: ${s.n}`}>
                <div className="ss-bar"
                     style={{ height: `${Math.round((s.n / maxSerie) * 100)}%` }}
                     data-n={s.n} />
                <div className="ss-bar-label">{s.dia.slice(5)}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Top errores ── */}
      {(errores.top || []).length > 0 && (
        <section className="ss-section">
          <h3 className="ss-section-title">Top errores · 7 días</h3>
          <table className="ss-table">
            <thead>
              <tr>
                <th>Severidad</th>
                <th>Fuente</th>
                <th>Mensaje</th>
                <th>N</th>
                <th>Último</th>
              </tr>
            </thead>
            <tbody>
              {errores.top.map((e, i) => (
                <tr key={i}>
                  <td><SevBadge sev={e.severidad} /></td>
                  <td>{e.fuente || '—'}</td>
                  <td className="ss-msg">{e.mensaje}</td>
                  <td>{e.n}</td>
                  <td>{e.ult ? new Date(e.ult).toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* ── Top tipos de notif ── */}
      {(notif.top_tipo || []).length > 0 && (
        <section className="ss-section">
          <h3 className="ss-section-title">Notificaciones · top 5 tipos en 7 días</h3>
          <ul className="ss-top-list">
            {notif.top_tipo.map((t, i) => (
              <li key={i}>
                <span className="ss-tipo-key">{t.tipo_key}</span>
                <span className="ss-tipo-n">{t.n}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="ss-foot">
        Datos calculados desde <code>app_errors</code>, <code>notif_log</code>,
        <code>documentos_cliente</code>, <code>import_planillas_log</code>,
        <code>casos_postventa</code>, <code>inmobiliarias</code>. Auto-refresh
        cada {REFRESH_MS / 1000}s.
      </p>
    </div>
  );
}

function StatusCard({ status, icono, titulo, valor, unidad, sub }) {
  return (
    <div className={`ss-status-card ss-status-${status}`}>
      <span className="ss-status-icono">{icono}</span>
      <div className="ss-status-body">
        <div className="ss-status-titulo">{titulo}</div>
        <div className="ss-status-valor">{valor}</div>
        <div className="ss-status-unidad">{unidad}</div>
        <div className="ss-status-sub">{sub}</div>
      </div>
    </div>
  );
}

function Kpi({ label, valor, sub }) {
  return (
    <div className="ss-kpi">
      <div className="ss-kpi-valor">{valor}</div>
      <div className="ss-kpi-label">{label}</div>
      {sub && <div className="ss-kpi-sub">{sub}</div>}
    </div>
  );
}

function SevBadge({ sev }) {
  const map = {
    error:   { color: '#b91c1c', bg: 'rgba(239,68,68,0.10)' },
    warning: { color: '#92400e', bg: 'rgba(217,119,6,0.12)' },
    info:    { color: '#1d4ed8', bg: 'rgba(59,130,246,0.12)' },
  };
  const s = map[sev] || map.error;
  return (
    <span style={{
      fontSize: 10.5, fontWeight: 700,
      padding: '3px 8px', borderRadius: 100,
      background: s.bg, color: s.color,
    }}>
      {sev || 'error'}
    </span>
  );
}
