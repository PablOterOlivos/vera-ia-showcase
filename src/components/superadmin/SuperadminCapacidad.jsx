// SuperadminCapacidad — módulo del panel superadmin para monitorear el uso
// de las plataformas externas que usa Vera.ia y compararlo contra los
// límites de cada plan.
//
// Plataformas y fuentes de datos:
//
//   Supabase  → RPC superadmin_capacidad() (DB size + Storage + row counts)
//   Resend    → notif_log filtrado por canal=email del mes (RLS superadmin)
//   Anthropic → consumo_tokens del mes (tokens + costo USD)
//   Vercel    → conteo de api/*.js del repo (frontend) + links a dashboard
//   Namecheap → fecha de expiración del dominio (hardcoded; renovación manual)
//
// Lo que NO incluye porque requiere API key externa:
//   - Bandwidth real de Vercel/Supabase (manual: ver dashboard)
//   - Storage de Resend / quota de envíos
//   - Estado real del DNS en Namecheap
//
// Patrón de cada card: nombre de la plataforma · uso actual · barra de
// progreso vs límite · color según severidad · link al dashboard externo
// para ver detalle real-time.

import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import InfoTip from '../shared/InfoTip';
import './SuperadminCapacidad.css';

// ── Límites de cada plan (free/Hobby) ──────────────────────────────────
// Si Pablo upgradea, cambiamos estos números. La UI los lee y calcula %.
const LIMITES = {
  supabase: {
    db_mb:        500,        // Free tier
    storage_mb:   1024,       // 1 GB
    bandwidth_gb: 5,          // 5 GB / mes (no medido aquí)
    mau:          50000,      // (no medido aquí — Auth)
  },
  resend: {
    emails_dia: 100,
    emails_mes: 3000,
  },
  vercel: {
    functions_max: 12,        // Hobby tiene 12 funciones máx
    bandwidth_gb:  100,
    invocaciones:  100000,    // por día
  },
};

// Plan actual de cada plataforma (visible en cada card)
const PLAN_ACTUAL = {
  supabase:  'Free',
  resend:    'Free (con dominio verificado)',
  vercel:    'Hobby',
  namecheap: 'Estándar',
  anthropic: 'Pay-as-you-go',
};

// Funciones API en el repo (hardcoded; lo cuentas con `find api -name *.js`)
// Se actualiza manualmente. Si Pablo agrega un endpoint nuevo, sumar 1 acá.
const FUNCIONES_API_VERCEL = 12;

// Fecha de expiración del dominio ia-vera.com en Namecheap. Actualizar
// manualmente cuando se renueve. Se calcula días restantes en el componente.
const DOMINIO_EXPIRA = '2027-04-01';

function fmtBytes(n) {
  if (!n || n < 1024) return `${n || 0} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function fmtNum(n) {
  return new Intl.NumberFormat('es-CL').format(n || 0);
}

function fmtUSD(n) {
  return '$' + Number(n || 0).toFixed(4);
}

function pct(actual, max) {
  if (!max) return 0;
  return Math.min(100, (actual / max) * 100);
}

function severidadDePct(p) {
  if (p >= 90) return 'critico';
  if (p >= 70) return 'alto';
  if (p >= 50) return 'medio';
  return 'ok';
}

// Card de barra de progreso con porcentaje y label
function BarraUso({ label, actual, max, fmt = fmtNum, sufijo = '', infoTerm }) {
  const p = pct(actual, max);
  const sev = severidadDePct(p);
  return (
    <div className="sc-barra">
      <div className="sc-barra-header">
        <span className="sc-barra-label">
          {label}
          {infoTerm && <> <InfoTip term={infoTerm} /></>}
        </span>
        <span className={`sc-barra-pct sc-pct--${sev}`}>{p.toFixed(1)}%</span>
      </div>
      <div className="sc-barra-track">
        <div className={`sc-barra-fill sc-barra-fill--${sev}`} style={{ width: `${p}%` }} />
      </div>
      <div className="sc-barra-sub">
        {fmt(actual)}{sufijo} <span className="sc-barra-sub-mut">/ {fmt(max)}{sufijo}</span>
      </div>
    </div>
  );
}

export default function SuperadminCapacidad() {
  const [supa, setSupa]       = useState(null);   // resultado de RPC
  const [resend, setResend]   = useState(null);
  const [anthropic, setAntr]  = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // 1. Supabase via RPC
      const { data: supaData, error: errSup } = await supabase.rpc('superadmin_capacidad');
      if (errSup) throw new Error(`Supabase RPC: ${errSup.message}`);

      // 2. Resend: emails enviados este mes
      const inicioMes = new Date();
      inicioMes.setDate(1); inicioMes.setHours(0, 0, 0, 0);
      const inicioHoy = new Date();
      inicioHoy.setHours(0, 0, 0, 0);

      const [{ count: emailsMes }, { count: emailsHoy }] = await Promise.all([
        supabase.from('notif_log').select('id', { count: 'exact', head: true })
          .eq('canal', 'email').eq('estado', 'enviado')
          .gte('enviado_at', inicioMes.toISOString()),
        supabase.from('notif_log').select('id', { count: 'exact', head: true })
          .eq('canal', 'email').eq('estado', 'enviado')
          .gte('enviado_at', inicioHoy.toISOString()),
      ]);

      // 3. Anthropic: tokens + costo del mes
      const { data: tokRows, error: errTok } = await supabase
        .from('consumo_tokens')
        .select('input_tokens, output_tokens, costo_usd')
        .gte('created_at', inicioMes.toISOString());
      if (errTok) throw new Error(`consumo_tokens: ${errTok.message}`);

      const tokTotales = (tokRows || []).reduce((acc, r) => ({
        input:  acc.input  + (r.input_tokens || 0),
        output: acc.output + (r.output_tokens || 0),
        costo:  acc.costo  + Number(r.costo_usd || 0),
      }), { input: 0, output: 0, costo: 0 });

      setSupa(supaData);
      setResend({ mes: emailsMes || 0, hoy: emailsHoy || 0 });
      setAntr(tokTotales);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  // ── Cálculos derivados de Supabase ──
  const dbMB        = supa ? supa.db_bytes / (1024 * 1024) : 0;
  const storageData = supa?.storage || [];
  const storageMB   = storageData.reduce((a, b) => a + (b.bytes || 0), 0) / (1024 * 1024);
  const filas       = supa?.filas || {};

  // ── Días hasta vencimiento del dominio ──
  const diasDominio = Math.floor((new Date(DOMINIO_EXPIRA) - new Date()) / (1000 * 60 * 60 * 24));
  const dominioSev  = diasDominio < 30 ? 'critico' : diasDominio < 90 ? 'alto' : 'ok';

  return (
    <div className="sc-root">
      <header className="sc-header">
        <div>
          <h2 className="sc-titulo">📊 Capacidad y uso de plataformas</h2>
          <p className="sc-sub">
            Monitoreo del uso actual de las plataformas externas que usa Vera.ia
            contra los límites de cada plan. Las métricas se calculan en tiempo
            real desde la base de datos. Para datos que requieren API externa
            (bandwidth real, MAU de Auth) revisa el dashboard de cada proveedor.
          </p>
        </div>
        <button type="button" className="sc-btn-refresh" onClick={cargar} disabled={loading}>
          {loading ? '⟳ Cargando…' : '🔄 Refrescar'}
        </button>
      </header>

      {error && <div className="sc-error">⚠ {error}</div>}

      {loading && !supa ? (
        <div className="sc-empty">Cargando métricas…</div>
      ) : (
        <div className="sc-grid">

          {/* ── Supabase ── */}
          <section className="sc-card">
            <header className="sc-card-header">
              <span className="sc-card-icon">🐘</span>
              <div>
                <h3>Supabase</h3>
                <span className="sc-plan">{PLAN_ACTUAL.supabase} · BD + Auth + Storage</span>
              </div>
              <a href="https://supabase.com/dashboard/project/jhexfffdhktpgtaheehp/settings/billing" target="_blank" rel="noopener noreferrer" className="sc-link-extern">↗ Dashboard</a>
            </header>
            <div className="sc-card-body">
              <BarraUso
                label="Tamaño base de datos"
                actual={dbMB} max={LIMITES.supabase.db_mb}
                fmt={n => n.toFixed(1)} sufijo=" MB"
              />
              <BarraUso
                label="Storage total"
                actual={storageMB} max={LIMITES.supabase.storage_mb}
                fmt={n => n.toFixed(1)} sufijo=" MB"
                infoTerm="storage"
              />
              {storageData.length > 0 && (
                <details className="sc-details">
                  <summary>Storage por bucket ({storageData.length})</summary>
                  <table className="sc-mini-table">
                    <thead>
                      <tr><th>Bucket</th><th>Archivos</th><th>Tamaño</th></tr>
                    </thead>
                    <tbody>
                      {storageData.map(b => (
                        <tr key={b.bucket}>
                          <td><code>{b.bucket}</code></td>
                          <td>{fmtNum(b.objetos)}</td>
                          <td>{fmtBytes(b.bytes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              )}
              <details className="sc-details">
                <summary>Filas en tablas principales</summary>
                <table className="sc-mini-table">
                  <tbody>
                    <tr><td>Clientes (inmobiliarias)</td><td>{fmtNum(filas.inmobiliarias)}</td></tr>
                    <tr><td>Ejecutivos activos</td><td>{fmtNum(filas.ejecutivos)}</td></tr>
                    <tr><td>Viviendas</td><td>{fmtNum(filas.viviendas)}</td></tr>
                    <tr><td>Propietarios</td><td>{fmtNum(filas.propietarios)}</td></tr>
                    <tr><td>Casos (total histórico)</td><td>{fmtNum(filas.casos_total)}</td></tr>
                    <tr><td>Notificaciones (30d)</td><td>{fmtNum(filas.notif_log_30d)}</td></tr>
                    <tr><td>Llamadas a IA (30d)</td><td>{fmtNum(filas.tokens_log_30d)}</td></tr>
                  </tbody>
                </table>
              </details>
            </div>
          </section>

          {/* ── Resend ── */}
          <section className="sc-card">
            <header className="sc-card-header">
              <span className="sc-card-icon">📧</span>
              <div>
                <h3>Resend</h3>
                <span className="sc-plan">{PLAN_ACTUAL.resend} · Envío de emails</span>
              </div>
              <a href="https://resend.com/emails" target="_blank" rel="noopener noreferrer" className="sc-link-extern">↗ Dashboard</a>
            </header>
            <div className="sc-card-body">
              <BarraUso
                label="Emails enviados hoy"
                actual={resend?.hoy || 0} max={LIMITES.resend.emails_dia}
              />
              <BarraUso
                label="Emails enviados este mes"
                actual={resend?.mes || 0} max={LIMITES.resend.emails_mes}
              />
              <p className="sc-nota">
                Datos calculados desde <code>notif_log</code> (canal=email,
                estado=enviado). El conteo real puede diferir si Resend rebotó
                emails después de marcarlos como enviados.
              </p>
            </div>
          </section>

          {/* ── Anthropic ── */}
          <section className="sc-card">
            <header className="sc-card-header">
              <span className="sc-card-icon">🤖</span>
              <div>
                <h3>Anthropic API <InfoTip term="api" /></h3>
                <span className="sc-plan">{PLAN_ACTUAL.anthropic} · Modelo Claude</span>
              </div>
              <a href="https://console.anthropic.com/usage" target="_blank" rel="noopener noreferrer" className="sc-link-extern">↗ Dashboard</a>
            </header>
            <div className="sc-card-body">
              <div className="sc-stats-grid">
                <div className="sc-stat">
                  <span className="sc-stat-label">Tokens <InfoTip term="tokens" /> input · mes</span>
                  <span className="sc-stat-value">{fmtNum(anthropic?.input)}</span>
                </div>
                <div className="sc-stat">
                  <span className="sc-stat-label">Tokens output · mes</span>
                  <span className="sc-stat-value">{fmtNum(anthropic?.output)}</span>
                </div>
                <div className="sc-stat sc-stat--accent">
                  <span className="sc-stat-label">Costo · mes</span>
                  <span className="sc-stat-value">{fmtUSD(anthropic?.costo)}</span>
                </div>
              </div>
              <p className="sc-nota">
                Sin cuota fija — pago por uso. La proyección a fin de mes y
                el límite duro para protegerse de gastos descontrolados se
                configuran en la consola de Anthropic.
              </p>
            </div>
          </section>

          {/* ── Vercel ── */}
          <section className="sc-card">
            <header className="sc-card-header">
              <span className="sc-card-icon">▲</span>
              <div>
                <h3>Vercel</h3>
                <span className="sc-plan">{PLAN_ACTUAL.vercel} · Hosting + Functions</span>
              </div>
              <a href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer" className="sc-link-extern">↗ Dashboard</a>
            </header>
            <div className="sc-card-body">
              <BarraUso
                label="API Functions del proyecto"
                actual={FUNCIONES_API_VERCEL} max={LIMITES.vercel.functions_max}
                infoTerm="endpoint"
              />
              <p className="sc-nota">
                <strong>{FUNCIONES_API_VERCEL}/{LIMITES.vercel.functions_max} functions usadas.</strong>{' '}
                {FUNCIONES_API_VERCEL >= LIMITES.vercel.functions_max
                  ? 'Estás en el límite — para agregar otro endpoint hay que upgradear a Pro o consolidar dos endpoints en uno.'
                  : `Quedan ${LIMITES.vercel.functions_max - FUNCIONES_API_VERCEL} disponibles.`}
              </p>
              <p className="sc-nota sc-nota--mut">
                Bandwidth y invocaciones reales no se miden aquí (requieren
                API token de Vercel). Ver dashboard.
              </p>
            </div>
          </section>

          {/* ── Namecheap ── */}
          <section className="sc-card">
            <header className="sc-card-header">
              <span className="sc-card-icon">🌐</span>
              <div>
                <h3>Namecheap</h3>
                <span className="sc-plan">{PLAN_ACTUAL.namecheap} · Dominio</span>
              </div>
              <a href="https://ap.www.namecheap.com/Domains/DomainControlPanel/ia-vera.com" target="_blank" rel="noopener noreferrer" className="sc-link-extern">↗ Panel</a>
            </header>
            <div className="sc-card-body">
              <div className="sc-stats-grid">
                <div className="sc-stat">
                  <span className="sc-stat-label">Dominio</span>
                  <span className="sc-stat-value sc-stat-value--mono">ia-vera.com</span>
                </div>
                <div className={`sc-stat sc-stat--${dominioSev}`}>
                  <span className="sc-stat-label">Días hasta vencimiento</span>
                  <span className="sc-stat-value">
                    {diasDominio} días
                    {dominioSev === 'critico' && ' ⚠'}
                  </span>
                </div>
                <div className="sc-stat">
                  <span className="sc-stat-label">Vence</span>
                  <span className="sc-stat-value">
                    {new Date(DOMINIO_EXPIRA).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })}
                  </span>
                </div>
              </div>
              <p className="sc-nota sc-nota--mut">
                Fecha hardcodeada en el código. Cuando renueves, actualiza la
                constante <code>DOMINIO_EXPIRA</code> en <code>SuperadminCapacidad.jsx</code>.
              </p>
            </div>
          </section>

        </div>
      )}
    </div>
  );
}
