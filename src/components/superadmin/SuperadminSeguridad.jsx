// SuperadminSeguridad — tablero de control de seguridad y compliance.
//
// Muestra el estado de Vera frente a:
//   - GDPR (Reglamento General de Protección de Datos UE 2016/679)
//   - Ley 19.628 Chile (Protección de la vida privada — equivalente local)
//   - ISO/IEC 27001 (subset aplicable a SaaS pequeño)
//
// Datos en vivo desde RPC superadmin_seguridad():
//   - Estado RLS por tabla
//   - Tablas con PII (Personally Identifiable Information)
//   - Conteo de policies
//   - Logins recientes / errores
//
// Items de compliance hardcoded reflejan el estado real verificado al
// fecha (4 may 2026). Cuando algo cambie (ej. upgrade a Pro de Supabase
// activa leaked password protection), actualizar el componente.

import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import InfoTip from '../shared/InfoTip';
import './SuperadminSeguridad.css';

// ── Items de compliance (hardcoded — reflejan estado actual) ──────────
//
// Cada item tiene:
//   norma:  qué estándar lo exige
//   art:    artículo / cláusula específica si aplica
//   estado: 'ok' | 'parcial' | 'pendiente' | 'na'
//   nota:   detalle del estado actual y/o acción pendiente
const COMPLIANCE_ITEMS = [
  // ── GDPR Art. 32 — Seguridad del tratamiento ──
  {
    grupo: 'cifrado',
    titulo: '🔒 Cifrado en tránsito (HTTPS / TLS 1.3)',
    norma: 'GDPR Art. 32 · ISO 27001 A.8.24',
    estado: 'ok',
    nota: 'Todo el tráfico va por HTTPS forzado. Vercel + Supabase usan TLS 1.3 con HSTS. Dominio ia-vera.com con redirect www→apex.',
  },
  {
    grupo: 'cifrado',
    titulo: '🔐 Cifrado en reposo (AES-256)',
    norma: 'GDPR Art. 32',
    estado: 'ok',
    nota: 'Supabase cifra automáticamente todos los datos en disco con AES-256. Storage de archivos también.',
  },
  {
    grupo: 'cifrado',
    titulo: '🔑 Passwords con bcrypt',
    norma: 'GDPR Art. 32 · ISO 27001 A.5.17',
    estado: 'ok',
    nota: 'Supabase Auth usa bcrypt para hashear passwords. Costo de hashing alto (10+ rondas).',
  },
  {
    grupo: 'cifrado',
    titulo: '🛡 Protección contra passwords filtrados (HaveIBeenPwned)',
    norma: 'GDPR Art. 32 · NIST 800-63B',
    estado: 'pendiente',
    nota: 'Toggle disponible solo en plan Pro de Supabase (USD 25/mes). Mitigación: la mayoría del flujo usa magic link sin password.',
  },

  // ── GDPR Art. 25 — Privacy by design ──
  {
    grupo: 'rls',
    titulo: '🚧 Row-Level Security (RLS) en tablas con PII',
    norma: 'GDPR Art. 25 · Ley 19.628 Chile Art. 7',
    estado: 'ok',
    nota: 'Multi-tenant aislado: cada inmobiliaria solo ve sus propios clientes/proyectos/casos. RLS habilitado en clientes, propietarios, proveedores, ejecutivos, casos_postventa, viviendas.',
  },
  {
    grupo: 'rls',
    titulo: '🎯 Principio del menor privilegio',
    norma: 'GDPR Art. 32 · ISO 27001 A.5.15',
    estado: 'ok',
    nota: 'anon role no puede ejecutar SECURITY DEFINER functions internas. Triggers solo accesibles por el motor. Service role solo desde backend.',
  },
  {
    grupo: 'rls',
    titulo: '👁 Logs de auditoría',
    norma: 'GDPR Art. 30 · ISO 27001 A.8.15',
    estado: 'ok',
    nota: 'Tabla notif_log con todas las notificaciones enviadas (email/push/inapp). Tabla consumo_tokens con cada llamada a IA. Visible en superadmin > Logs.',
  },

  // ── GDPR Art. 12-22 — Derechos del titular ──
  {
    grupo: 'derechos',
    titulo: '📋 Derecho de acceso (Art. 15)',
    norma: 'GDPR Art. 15 · Ley 19.628 Art. 12',
    estado: 'ok',
    nota: 'Cliente ve sus datos en /cliente y puede exportar TODO desde "Mi cuenta → Mis datos · GDPR" (botón Descargar JSON con perfil + casos + mantenciones + cotizaciones + documentos).',
  },
  {
    grupo: 'derechos',
    titulo: '✏️ Derecho de rectificación (Art. 16)',
    norma: 'GDPR Art. 16 · Ley 19.628 Art. 12',
    estado: 'ok',
    nota: 'Cliente edita su perfil desde "Mi cuenta". Admin de la inmobiliaria edita datos de propietarios/viviendas.',
  },
  {
    grupo: 'derechos',
    titulo: '🗑 Derecho al olvido (Art. 17)',
    norma: 'GDPR Art. 17 · Ley 19.628 Art. 12',
    estado: 'ok',
    nota: 'Self-service desde portal cliente "Mis datos · GDPR → Eliminar mi cuenta". Flujo: borrado_solicitado_at marcado → login bloqueado → cron anonimiza la fila (PII blanqueada, FKs preservados) tras 30 días de gracia. Reversible vía soporte dentro de la ventana.',
  },
  {
    grupo: 'derechos',
    titulo: '⏸ Derecho a la limitación (Art. 18)',
    norma: 'GDPR Art. 18',
    estado: 'ok',
    nota: 'Self-service desde "Mi cuenta → Mis datos · GDPR → Pausar procesamiento". El cron de mantenciones, el dispatcher de notificaciones del marketplace y los flujos de IA respetan tratamiento_limitado_at. Reversible en cualquier momento por el propio cliente. También se respetan borrado_solicitado_at y anonimizado_at en las mismas queries.',
  },
  {
    grupo: 'derechos',
    titulo: '📤 Derecho a la portabilidad (Art. 20)',
    norma: 'GDPR Art. 20',
    estado: 'ok',
    nota: 'Admin exporta CSV de propietarios desde su panel. Cliente exporta TODO en JSON estructurado desde "Mis datos · GDPR → Descargar JSON" (perfil + casos + mantenciones + cotizaciones + documentos).',
  },
  {
    grupo: 'derechos',
    titulo: '🔕 Derecho a la oposición (Art. 21)',
    norma: 'GDPR Art. 21',
    estado: 'ok',
    nota: 'Cliente puede pausar notificaciones por canal (email/push/inapp) desde "Mi cuenta > Preferencias de notificaciones".',
  },

  // ── GDPR Art. 33 — Notificación de brechas ──
  {
    grupo: 'incidentes',
    titulo: '📢 Notificación de brechas <72h',
    norma: 'GDPR Art. 33 · NIS2',
    estado: 'ok',
    nota: 'Política formal documentada en docs/legal/Vera-ia-Politica-brechas-72h-v1.0.pdf (v1.0, 7 may 2026). Cubre: clasificación S1/S2/S3, timeline T₀+1h/4h/12h/48h/72h/7d, roles (comandante/owner técnico/owner comunicación/asesoría legal), checklist de contención (rotación de service-role key, API keys, magic links, snapshot BD), templates de email para clientes inmobiliarias y titulares afectados, registro interno de incidentes con retención 5 años. Alertas técnicas de Supabase/Vercel ya integradas como trigger automático.',
  },
  {
    grupo: 'incidentes',
    titulo: '🚨 Monitoreo continuo',
    norma: 'NIS2 · ISO 27001 A.8.16',
    estado: 'ok',
    nota: 'Supabase Database Linter, Vercel logs, app_errors, notif_log. Pablo recibe alertas críticas de Supabase por email.',
  },

  // ── GDPR Art. 28 — Encargados del tratamiento ──
  {
    grupo: 'sub_procesadores',
    titulo: '🤝 Sub-procesadores documentados',
    norma: 'GDPR Art. 28',
    estado: 'ok',
    nota: 'Lista de sub-procesadores publicada en /privacidad sección 5 (Supabase, Vercel, Anthropic, Resend, Namecheap). DPA template v1.0 firmable disponible en docs/legal/Vera-ia-DPA-template-v1.0.pdf — se firma con cada inmobiliaria al contratar el servicio. Anexos I (categorías de datos), II (medidas técnicas) y III (lista de sub-procesadores con salvaguardas) incluidos.',
  },
  {
    grupo: 'sub_procesadores',
    titulo: '🌍 Transferencias internacionales',
    norma: 'GDPR Cap. V',
    estado: 'pendiente',
    nota: 'Datos de propietarios chilenos viajan a EE.UU. (Anthropic API, Resend SMTP). Para clientes UE futuros: SCCs (Standard Contractual Clauses) o región Supabase EU exclusiva.',
  },

  // ── Otros ──
  {
    grupo: 'backups',
    titulo: '💾 Respaldos automáticos',
    norma: 'GDPR Art. 32(1c) · ISO 27001 A.8.13',
    estado: 'parcial',
    nota: 'Plan Free de Supabase incluye snapshots diarios pero retención limitada. Plan Pro: backups diarios 7 días. Plan Team: backups por hora. Para compliance robusto, considerar Pro.',
  },
  {
    grupo: 'politicas',
    titulo: '📜 Política de privacidad pública',
    norma: 'GDPR Art. 13 · Ley 19.628 Art. 4',
    estado: 'ok',
    nota: 'Página /privacidad publicada (v2.0, 6 may 2026). Cubre: qué datos recolectamos, finalidad y base legal por categoría, conservación, sub-procesadores con ubicación, transferencias internacionales (SCCs), derechos del titular Arts. 12-22 GDPR + Art. 12 Ley 19.628, notificación de brechas Art. 33, medidas de seguridad Art. 32 y contacto del DPO.',
  },
  {
    grupo: 'politicas',
    titulo: '🍪 Banner de cookies (si aplica)',
    norma: 'ePrivacy Directive · GDPR Art. 7',
    estado: 'na',
    nota: 'No usamos cookies de tracking publicitario ni analytics third-party. Solo cookies funcionales (sesión, tema, idioma). Excepción del consentimiento aplicable.',
  },
];

const GRUPOS = {
  cifrado:          { label: '🔒 Cifrado y autenticación',        descr: 'GDPR Art. 32' },
  rls:              { label: '🚧 Aislamiento y mínimo privilegio', descr: 'GDPR Art. 25' },
  derechos:         { label: '⚖️ Derechos del titular',           descr: 'GDPR Art. 12-22 · Ley 19.628' },
  incidentes:       { label: '🚨 Gestión de incidentes',          descr: 'GDPR Art. 33 · NIS2' },
  sub_procesadores: { label: '🤝 Sub-procesadores',                descr: 'GDPR Art. 28-30' },
  backups:          { label: '💾 Continuidad y respaldo',          descr: 'GDPR Art. 32(1c)' },
  politicas:        { label: '📜 Políticas y transparencia',       descr: 'GDPR Art. 13' },
};

const ESTADOS = {
  ok:        { label: '✓ Cumple',     clase: 'sx-estado--ok' },
  parcial:   { label: '⚠ Parcial',    clase: 'sx-estado--parcial' },
  pendiente: { label: '✕ Pendiente',  clase: 'sx-estado--pendiente' },
  na:        { label: '— N/A',         clase: 'sx-estado--na' },
};

function calcularResumen(items) {
  const r = { ok: 0, parcial: 0, pendiente: 0, na: 0, total: items.length };
  items.forEach(i => { r[i.estado] = (r[i.estado] || 0) + 1; });
  return r;
}

export default function SuperadminSeguridad() {
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data: result, error: err } = await supabase.rpc('superadmin_seguridad');
      if (err) throw err;
      setData(result);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const resumen = calcularResumen(COMPLIANCE_ITEMS);
  const cumplimientoPct = Math.round(((resumen.ok + 0.5 * resumen.parcial) / (resumen.total - resumen.na)) * 100);
  const nivelPct = cumplimientoPct >= 85 ? 'alto' : cumplimientoPct >= 60 ? 'medio' : 'bajo';

  // Tablas con PII → buscar en data.rls_status las que tienen tiene_pii=true
  const piiSinRls = (data?.rls_status || []).filter(t => t.tiene_pii && !t.rls);

  return (
    <div className="sx-root">
      <header className="sx-header">
        <div>
          <h2 className="sx-titulo">🛡 Tablero de seguridad y compliance</h2>
          <p className="sx-sub">
            Estado de cumplimiento de Vera frente a estándares europeos
            (GDPR <InfoTip text="GDPR (General Data Protection Regulation) — Reglamento UE 2016/679 que regula la protección de datos personales en la Unión Europea." />,
            ISO 27001 <InfoTip text="ISO/IEC 27001 — Estándar internacional de gestión de seguridad de la información." />,
            NIS2 <InfoTip text="NIS2 (Network and Information Security Directive 2) — Directiva UE 2022/2555 sobre ciberseguridad de servicios esenciales." />)
            y la normativa local chilena (Ley 19.628 sobre protección de la vida privada).
          </p>
        </div>
        <button type="button" className="sx-btn-refresh" onClick={cargar} disabled={loading}>
          {loading ? '⟳' : '🔄'} Refrescar
        </button>
      </header>

      {error && <div className="sx-error">⚠ {error}</div>}

      {/* ── Resumen general ── */}
      <section className={`sx-summary sx-summary--${nivelPct}`}>
        <div className="sx-summary-circle">
          <div className="sx-summary-pct">{cumplimientoPct}%</div>
          <div className="sx-summary-label">Cumplimiento</div>
        </div>
        <div className="sx-summary-stats">
          <div className="sx-summary-stat sx-stat--ok">
            <div className="sx-stat-num">{resumen.ok}</div>
            <div className="sx-stat-label">Cumple</div>
          </div>
          <div className="sx-summary-stat sx-stat--parcial">
            <div className="sx-stat-num">{resumen.parcial}</div>
            <div className="sx-stat-label">Parcial</div>
          </div>
          <div className="sx-summary-stat sx-stat--pendiente">
            <div className="sx-stat-num">{resumen.pendiente}</div>
            <div className="sx-stat-label">Pendiente</div>
          </div>
          <div className="sx-summary-stat sx-stat--na">
            <div className="sx-stat-num">{resumen.na}</div>
            <div className="sx-stat-label">N/A</div>
          </div>
        </div>
      </section>

      {/* ── Alerta si hay PII sin RLS (debe ser cero) ── */}
      {piiSinRls.length > 0 && (
        <div className="sx-alert sx-alert--critico">
          <strong>🚨 Alerta crítica:</strong> {piiSinRls.length} tabla(s) con datos personales sin RLS habilitado:
          <ul>
            {piiSinRls.map(t => <li key={t.tabla}><code>{t.tabla}</code></li>)}
          </ul>
          Habilitar RLS inmediatamente — riesgo de exposición de datos personales.
        </div>
      )}

      {/* ── Items por grupo ── */}
      {Object.entries(GRUPOS).map(([key, g]) => {
        const items = COMPLIANCE_ITEMS.filter(i => i.grupo === key);
        const r = calcularResumen(items);
        return (
          <section key={key} className="sx-grupo">
            <header className="sx-grupo-header">
              <h3>{g.label}</h3>
              <span className="sx-grupo-meta">
                {g.descr} · {r.ok} OK · {r.parcial} parcial · {r.pendiente} pendiente
              </span>
            </header>
            <div className="sx-items">
              {items.map((it, idx) => (
                <article key={idx} className="sx-item">
                  <div className="sx-item-head">
                    <span className="sx-item-titulo">{it.titulo}</span>
                    <span className={`sx-estado ${ESTADOS[it.estado].clase}`}>
                      {ESTADOS[it.estado].label}
                    </span>
                  </div>
                  <div className="sx-item-norma">{it.norma}</div>
                  <p className="sx-item-nota">{it.nota}</p>
                </article>
              ))}
            </div>
          </section>
        );
      })}

      {/* ── Inventario PII ── */}
      <section className="sx-grupo">
        <header className="sx-grupo-header">
          <h3>📋 Inventario de datos personales (PII)</h3>
          <span className="sx-grupo-meta">GDPR Art. 30 · Registro de actividades de tratamiento</span>
        </header>
        <div className="sx-table-wrap">
          <table className="sx-table">
            <thead>
              <tr>
                <th>Tabla</th>
                <th>Datos personales</th>
                <th>Titular</th>
                <th>Base legal</th>
                <th>RLS</th>
                <th>Policies</th>
              </tr>
            </thead>
            <tbody>
              {(data?.pii_tablas || []).map(p => {
                const rls = (data?.rls_status || []).find(t => t.tabla === p.tabla);
                const policies = (data?.policies || {})[p.tabla] || 0;
                return (
                  <tr key={p.tabla}>
                    <td><code>{p.tabla}</code></td>
                    <td>{p.datos}</td>
                    <td>{p.titular}</td>
                    <td>{p.base_legal}</td>
                    <td>
                      {rls?.rls
                        ? <span className="sx-pill sx-pill--ok">✓ Habilitado</span>
                        : <span className="sx-pill sx-pill--err">✕ Deshabilitado</span>}
                    </td>
                    <td>{policies}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── Estado RLS de todas las tablas ── */}
      <section className="sx-grupo">
        <header className="sx-grupo-header">
          <h3>🚧 Estado RLS por tabla</h3>
          <span className="sx-grupo-meta">
            {data?.rls_status?.filter(t => t.rls).length || 0} de {data?.rls_status?.length || 0} tablas con RLS habilitado
          </span>
        </header>
        <details className="sx-details">
          <summary>Ver listado completo</summary>
          <div className="sx-tabla-grid">
            {(data?.rls_status || []).map(t => (
              <div key={t.tabla} className={`sx-tabla-chip${t.rls ? ' sx-tabla-chip--ok' : ' sx-tabla-chip--err'}${t.tiene_pii ? ' sx-tabla-chip--pii' : ''}`}>
                {t.rls ? '✓' : '✕'} <code>{t.tabla}</code>
                {t.tiene_pii && <span className="sx-pii-tag">PII</span>}
              </div>
            ))}
          </div>
        </details>
      </section>

      {/* ── Métricas de acceso ── */}
      {data?.acceso_30d && (
        <section className="sx-grupo">
          <header className="sx-grupo-header">
            <h3>👁 Auditoría · últimos 30 días</h3>
            <span className="sx-grupo-meta">GDPR Art. 30 · ISO 27001 A.8.15</span>
          </header>
          <div className="sx-stats-grid">
            <div className="sx-stat-card">
              <div className="sx-stat-card-num">{data.acceso_30d.logins_ejecutivos_30d || 0}</div>
              <div className="sx-stat-card-label">Logins de ejecutivos</div>
            </div>
            <div className="sx-stat-card">
              <div className={`sx-stat-card-num${data.acceso_30d.errores_app_30d > 50 ? ' sx-stat-card-num--alerta' : ''}`}>
                {data.acceso_30d.errores_app_30d || 0}
              </div>
              <div className="sx-stat-card-label">Errores de aplicación</div>
            </div>
          </div>
        </section>
      )}

      {/* ── Acciones recomendadas ── */}
      <section className="sx-grupo">
        <header className="sx-grupo-header">
          <h3>📌 Próximos pasos para mejorar el cumplimiento</h3>
        </header>
        <ol className="sx-acciones">
          <li>Documentar y firmar DPA (Data Processing Agreement) plantilla para clientes que lo soliciten.</li>
          <li>Documentar política interna de notificación de brechas en &lt;72h (GDPR Art. 33).</li>
          <li>Cuando llegue el primer cliente UE: evaluar Supabase región EU + SCCs.</li>
          <li>Considerar upgrade a Supabase Pro para activar protección contra passwords filtrados + backups robustos.</li>
        </ol>
      </section>
    </div>
  );
}
