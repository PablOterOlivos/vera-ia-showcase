import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { runQuery } from '../../lib/supabaseQuery';
import { ESTADOS_CERRADOS as EC } from '../../lib/casos';
import InfoTip from '../shared/InfoTip';
import SuperadminMaterialesEnvioModal from '../superadmin/SuperadminMaterialesEnvioModal';
import SuperadminSaludoModal from '../superadmin/SuperadminSaludoModal';
import ImportarPlanillaModal from './ImportarPlanillaModal';
import './AdminInmobiliariaDrawer.css';

const SLA_HORAS = 48;

async function cargarCasosInm(vivIds) {
  if (!vivIds.length) return [];
  const SELECT = 'id, estado, prioridad, fecha_ingreso, vivienda_id';
  // Sprint 15.28: límite defensivo de 2000 casos por inmobiliaria.
  // El drawer solo necesita conteo y cálculo de SLA — no muestra cada caso.
  // Si en el futuro un cliente supera ese volumen, agregar paginación o
  // mover el cómputo a server-side (RPC con agregación).
  const HARD_LIMIT = 2000;
  // intentar casos_postventa
  try {
    const { data, error } = await supabase
      .from('casos_postventa')
      .select(SELECT)
      .in('vivienda_id', vivIds)
      .limit(HARD_LIMIT);
    if (!error && Array.isArray(data) && data.length > 0) return data;
  } catch (_) {}
  // fallback solicitudes
  try {
    const { data, error } = await supabase
      .from('solicitudes')
      .select(SELECT)
      .in('vivienda_id', vivIds)
      .limit(HARD_LIMIT);
    if (!error && Array.isArray(data)) return data;
  } catch (_) {}
  return [];
}

export default function AdminInmobiliariaDrawer({ inmId, onClose, onNavegar, onEditar }) {
  const { isSuperadmin } = useAuth();
  const [inm,      setInm]      = useState(null);
  const [stats,    setStats]    = useState(null);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState(null);
  const [materialesModal, setMaterialesModal] = useState(false);
  const [saludoModal, setSaludoModal] = useState(false);
  const [enviosMateriales, setEnviosMateriales] = useState([]);
  const [documentos, setDocumentos] = useState([]);
  const [documentosImportados, setDocumentosImportados] = useState(new Set());
  const [importarDoc, setImportarDoc] = useState(null);

  const cargar = useCallback(async () => {
    if (!inmId) return;
    setLoading(true);
    setError(null);
    try {
      const [inmData, vivs, props, ejecs] = await Promise.all([
        runQuery('drawer-inm', supabase
          .from('inmobiliarias')
          .select('*')
          .eq('id', inmId)
          .single()
        ),
        runQuery('drawer-vivs', supabase
          .from('viviendas')
          .select('id, proyecto_edificio, tipo_vivienda, inmobiliaria_id')
          .eq('inmobiliaria_id', inmId)
        ),
        runQuery('drawer-props', supabase
          .from('propietarios')
          .select('id, vivienda_id, nombre_completo')
          .in('vivienda_id',
            // placeholder — se reemplaza abajo una vez tengamos vivs
            ['00000000-0000-0000-0000-000000000000']
          )
        ),
        runQuery('drawer-ejecs', supabase
          .from('ejecutivos')
          .select('id, nombre, email, rol, activo')
          .eq('inmobiliaria_id', inmId)
          .eq('activo', true)
          .order('nombre')
        ),
      ]);

      const vivIds = (vivs || []).map(v => v.id);

      // Re-fetch propietarios con los IDs correctos
      let propsReal = [];
      if (vivIds.length) {
        propsReal = await runQuery('drawer-props2', supabase
          .from('propietarios')
          .select('id, vivienda_id, nombre_completo')
          .in('vivienda_id', vivIds)
        );
      }

      // Proyectos únicos
      const proyMap = {};
      (vivs || []).forEach(v => {
        const p = v.proyecto_edificio || '(sin proyecto)';
        if (!proyMap[p]) proyMap[p] = 0;
        proyMap[p]++;
      });
      const proyectos = Object.entries(proyMap)
        .map(([nombre, total]) => ({ nombre, total }))
        .sort((a, b) => b.total - a.total);

      // Propietarios por vivienda (para cobertura)
      const propByViv = new Set((propsReal || []).map(p => p.vivienda_id));

      // Casos
      const casos = await cargarCasosInm(vivIds);
      const ahora = Date.now();
      let casosAbiertos = 0, casosCriticos = 0, casosVencidos = 0;
      (casos || []).forEach(c => {
        if (!EC.includes(c.estado)) {
          casosAbiertos++;
          if (c.prioridad === 'Crítica') casosCriticos++;
          const hs = (ahora - new Date(c.fecha_ingreso).getTime()) / 3600000;
          if (hs > SLA_HORAS) casosVencidos++;
        }
      });

      const totalVivs  = (vivs || []).length;
      const conProp    = vivIds.filter(id => propByViv.has(id)).length;
      const cobertura  = totalVivs ? Math.round((conProp / totalVivs) * 100) : null;
      const slaOk      = casosAbiertos
        ? Math.round(((casosAbiertos - casosVencidos) / casosAbiertos) * 100)
        : null;

      // Sprint 15.1: cargar historial de envíos de materiales (solo si superadmin
      // — el RLS de la tabla rechaza al resto, así que no fallamos: simplemente
      // dejamos enviosMateriales vacío).
      if (isSuperadmin) {
        try {
          const envios = await runQuery('drawer-envios-materiales', supabase
            .from('materiales_envios')
            .select('id, destinatario_email, destinatario_nombre, materiales, enviado_at, abierto_at, descargas, mensaje_personal')
            .eq('inmobiliaria_id', inmId)
            .order('enviado_at', { ascending: false })
            .limit(20)
          );
          setEnviosMateriales(envios || []);
        } catch (_) { /* no es superadmin o RLS rechaza — silencioso */ }

        // Sprint 15.7: documentos del cliente (planillas + firmas)
        try {
          const docs = await runQuery('drawer-documentos-cliente', supabase
            .from('documentos_cliente')
            .select('id, tipo, nombre_archivo, storage_path, tamano_bytes, mime_type, subido_por, subido_por_email, subido_at, verificado_vera_at, verificado_vera_por, verificado_cliente_at, verificado_cliente_email, rechazado_at, motivo_rechazo')
            .eq('inmobiliaria_id', inmId)
            .order('subido_at', { ascending: false })
            .limit(50)
          );
          setDocumentos(docs || []);
        } catch (_) { /* silencioso */ }

        // Sprint 15.10: documentos ya importados (idempotencia del botón)
        try {
          const logs = await runQuery('drawer-import-log', supabase
            .from('import_planillas_log')
            .select('documento_id')
            .eq('inmobiliaria_id', inmId)
          );
          setDocumentosImportados(new Set((logs || []).map(l => l.documento_id)));
        } catch (_) { /* silencioso */ }
      }

      setInm(inmData);
      setStats({
        viviendas:    totalVivs,
        propietarios: (propsReal || []).length,
        cobertura,
        ejecutivos:   (ejecs || []).length,
        casosAbiertos,
        casosCriticos,
        slaOk,
        proyectos,
        ejecList:     ejecs || [],
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [inmId]);

  useEffect(() => { cargar(); }, [cargar]);

  // Cerrar con Escape
  useEffect(() => {
    const fn = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [onClose]);

  return (
    <>
      {/* Backdrop */}
      <div className="drawer-backdrop" onClick={onClose} />

      {/* Panel */}
      <aside className="drawer-panel">
        {/* Header */}
        <div className="drawer-header">
          <div className="drawer-header-left">
            <span className="drawer-icon">🏢</span>
            <div>
              {loading || !inm
                ? <div className="drawer-title-skeleton" />
                : <h2 className="drawer-title">{inm.nombre_empresa}</h2>}
              {inm && (
                <span className={`adm-badge ${inm.activo !== false ? 'activo' : 'inactivo'}`}
                  style={{ marginTop: 4 }}>
                  {inm.activo !== false ? 'Activa' : 'Inactiva'}
                </span>
              )}
            </div>
          </div>
          <div className="drawer-header-right">
            {onEditar && inm && (
              <button type="button" className="drawer-btn-edit" onClick={() => onEditar(inm)} title="Editar">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                </svg>
                Editar
              </button>
            )}
            <button type="button" className="drawer-btn-close" onClick={onClose} title="Cerrar (Esc)">✕</button>
          </div>
        </div>

        <div className="drawer-body">
          {error && (
            <div className="adm-error" style={{ margin: '0 0 16px' }}>
              ⚠ {error}
              <button type="button" onClick={() => { setError(null); cargar(); }}>Reintentar</button>
            </div>
          )}

          {loading ? (
            <DrawerSkeleton />
          ) : !inm ? null : (
            <>
              {/* Info de empresa */}
              <section className="drawer-section">
                <h3 className="drawer-section-title">Datos de la empresa</h3>

                {/* Badge estado datos del cliente */}
                {inm.datos_completados_at ? (
                  <div style={{
                    margin: '0 0 12px',
                    padding: '10px 12px',
                    background: 'rgba(34, 197, 94, 0.10)',
                    border: '1px solid rgba(34, 197, 94, 0.35)',
                    borderRadius: 8,
                    fontSize: 13,
                    color: '#16a34a',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                  }}>
                    <span>✓</span>
                    <span>
                      <strong>Datos completados por el cliente</strong>
                      {' · '}
                      {new Date(inm.datos_completados_at).toLocaleDateString('es-CL', {
                        day: 'numeric', month: 'long', year: 'numeric',
                      })}
                    </span>
                  </div>
                ) : (
                  <div style={{
                    margin: '0 0 12px',
                    padding: '10px 12px',
                    background: 'rgba(234, 179, 8, 0.10)',
                    border: '1px solid rgba(234, 179, 8, 0.35)',
                    borderRadius: 8,
                    fontSize: 13,
                    color: '#a16207',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <span>⏳</span>
                      <strong>Esperando datos del cliente</strong>
                    </div>
                    <div style={{ fontSize: 12, lineHeight: 1.4 }}>
                      Todavía no completó el formulario con los datos legales y representante.
                      Las plantillas de DPA y contrato se rellenan automáticamente cuando lo haga.
                    </div>
                  </div>
                )}

                <dl className="drawer-dl">
                  <InfoRow label="RUT"        value={inm.rut} />
                  <InfoRow label="Ciudad"     value={inm.ciudad} />
                  <InfoRow label="Dirección"  value={inm.direccion} />
                  <InfoRow label="Teléfono"   value={inm.telefono} />
                  <InfoRow label="Email"      value={inm.email_contacto} email />
                  <InfoRow label="Creada"     value={
                    inm.created_at
                      ? new Date(inm.created_at).toLocaleDateString('es-CL',
                          { day: 'numeric', month: 'long', year: 'numeric' })
                      : null
                  } />
                </dl>
              </section>

              {/* KPIs */}
              <section className="drawer-section">
                <h3 className="drawer-section-title">Resumen operacional</h3>
                <div className="drawer-kpis">
                  <DrawerKpi icon="🏠" label="Viviendas"    value={stats.viviendas} />
                  <DrawerKpi icon="👥" label="Propietarios" value={stats.propietarios} />
                  <DrawerKpi icon="👤" label="Ejecutivos"   value={stats.ejecutivos} />
                  <DrawerKpi
                    icon="📋" label="Casos abiertos"
                    value={stats.casosAbiertos}
                    accent={stats.casosAbiertos > 0 ? 'warn' : 'ok'}
                  />
                  {stats.casosCriticos > 0 && (
                    <DrawerKpi
                      icon="🔴" label="Críticos"
                      value={stats.casosCriticos}
                      accent="critico"
                    />
                  )}
                  {stats.cobertura !== null && (
                    <DrawerKpi
                      icon="📊" label="Cobertura"
                      value={`${stats.cobertura}%`}
                      accent={stats.cobertura >= 80 ? 'ok' : stats.cobertura >= 50 ? 'warn' : 'critico'}
                    />
                  )}
                  {stats.slaOk !== null && (
                    <DrawerKpi
                      icon="⏱" label="SLA OK"
                      term="sla"
                      value={`${stats.slaOk}%`}
                      accent={stats.slaOk >= 80 ? 'ok' : stats.slaOk >= 50 ? 'warn' : 'critico'}
                    />
                  )}
                </div>
              </section>

              {/* Proyectos */}
              {stats.proyectos.length > 0 && (
                <section className="drawer-section">
                  <h3 className="drawer-section-title">
                    Proyectos / edificios
                    <span className="drawer-section-count">{stats.proyectos.length}</span>
                  </h3>
                  <ul className="drawer-list">
                    {stats.proyectos.map(p => (
                      <li key={p.nombre} className="drawer-list-item">
                        <span className="drawer-list-label">{p.nombre}</span>
                        <span className="drawer-list-value">
                          {p.total} vivienda{p.total !== 1 ? 's' : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Ejecutivos activos */}
              {stats.ejecList.length > 0 && (
                <section className="drawer-section">
                  <h3 className="drawer-section-title">
                    Ejecutivos activos
                    <span className="drawer-section-count">{stats.ejecList.length}</span>
                  </h3>
                  <ul className="drawer-list">
                    {stats.ejecList.map(e => (
                      <li key={e.id} className="drawer-list-item">
                        <span className="drawer-list-label">{e.nombre}</span>
                        <span className={`adm-badge ${e.rol === 'admin' ? 'admin' : 'ejecutivo'}`}>
                          {e.rol}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Materiales (solo superadmin) — Sprint 15.1 */}
              {isSuperadmin && (
                <section className="drawer-section drawer-nav-section">
                  <h3 className="drawer-section-title">Materiales del cliente</h3>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 10px', lineHeight: 1.5 }}>
                    Envía DPA, manuales y plantillas CSV al admin de la inmobiliaria.
                    El link sirve siempre la última versión.
                  </p>
                  <button
                    type="button"
                    className="drawer-nav-btn"
                    onClick={() => setSaludoModal(true)}
                    style={{ marginBottom: 6 }}
                    title="Email simple introductorio para construir reputación de inbox antes de mandar los materiales completos. Recomendado: enviar este saludo 1-2 días antes del envío de materiales."
                  >
                    👋 Mandar saludo introductorio
                  </button>
                  <button
                    type="button"
                    className="drawer-nav-btn"
                    onClick={() => setMaterialesModal(true)}
                    style={{ background: 'var(--vera-orange)', color: '#fff', border: 0, marginBottom: 10 }}
                  >
                    📦 Enviar materiales por email
                  </button>

                  {/* Historial de envíos */}
                  {enviosMateriales.length > 0 && (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>
                        Envíos previos ({enviosMateriales.length})
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {enviosMateriales.slice(0, 10).map(e => {
                          const portalUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/cliente-onboarding?t=${e.id}`;
                          const dpaUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/dpa-personalizado.html?t=${e.id}`;
                          const totalDescargas = Object.values(e.descargas || {}).reduce((a, b) => a + (Number(b) || 0), 0);
                          // Saludo introductorio = materiales=['saludo'] (Sprint 15.4)
                          const esSaludo = (e.materiales || []).length === 1 && e.materiales[0] === 'saludo';
                          return (
                            <div key={e.id} style={{
                              background: 'var(--bg-muted)', borderRadius: 6, padding: '8px 10px',
                              fontSize: 11.5, lineHeight: 1.5,
                            }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
                                <strong style={{ color: 'var(--text-strong)', fontSize: 12 }}>
                                  {esSaludo && '👋 '}{e.destinatario_nombre || e.destinatario_email}
                                </strong>
                                <span style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                                  {new Date(e.enviado_at).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' })}
                                </span>
                              </div>
                              <div style={{ color: 'var(--text-muted)', fontSize: 11, marginTop: 2 }}>
                                {e.destinatario_email}
                                {esSaludo
                                  ? ' · Saludo introductorio (sin link)'
                                  : ` · ${(e.materiales || []).length} materiales` +
                                    (e.abierto_at ? ` · 👁 abierto · ⬇ ${totalDescargas} descargas` : ' · ⏳ sin abrir aún')
                                }
                              </div>
                              {/* Saludos NO tienen link al portal — solo los envíos de materiales reales */}
                              {!esSaludo && (
                                <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                                  <a
                                    href={portalUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{
                                      fontSize: 10.5, fontWeight: 600, color: 'var(--vera-orange)',
                                      textDecoration: 'none',
                                      border: '0.5px solid var(--vera-orange)',
                                      padding: '3px 8px', borderRadius: 4,
                                    }}
                                  >🔗 Portal</a>
                                  <a
                                    href={dpaUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{
                                      fontSize: 10.5, fontWeight: 600, color: 'var(--text-soft)',
                                      textDecoration: 'none',
                                      border: '0.5px solid var(--border-soft)',
                                      padding: '3px 8px', borderRadius: 4,
                                    }}
                                  >📜 DPA</a>
                                  <button
                                    type="button"
                                    onClick={() => navigator.clipboard?.writeText(portalUrl)}
                                    style={{
                                      fontSize: 10.5, fontWeight: 600, color: 'var(--text-soft)',
                                      background: 'transparent',
                                      border: '0.5px solid var(--border-soft)',
                                      padding: '3px 8px', borderRadius: 4,
                                      cursor: 'pointer', fontFamily: 'inherit',
                                    }}
                                  >📋 Copiar link</button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Planillas operativas del cliente (Sprint 15.9 — flujo PPT) */}
              {isSuperadmin && (
                <DocumentosClienteSection
                  inmId={inmId}
                  documentos={documentos.filter(d => [
                    'planilla_proyectos','planilla_propietarios','planilla_personal_roles',
                    'planilla_viviendas','planilla_ejecutivos', // legados
                    'otro',
                  ].includes(d.tipo))}
                  onCambio={cargar}
                  modo="planillas"
                  documentosImportados={documentosImportados}
                  onImportar={(d) => setImportarDoc(d)}
                />
              )}

              {/* Documentos técnicos del proyecto (planos, EETT, etc.) */}
              {isSuperadmin && (
                <DocumentosClienteSection
                  inmId={inmId}
                  documentos={documentos.filter(d => [
                    'tecnico_planos_viviendas','tecnico_planos_condominio',
                    'tecnico_plan_emergencia','tecnico_eett','tecnico_red_gas',
                    'tecnico_sala_bombas','tecnico_otros',
                  ].includes(d.tipo))}
                  onCambio={cargar}
                  modo="tecnicos"
                />
              )}

              {/* Documentos contractuales (DPA + contratos firmados) */}
              {isSuperadmin && (
                <DocumentosClienteSection
                  inmId={inmId}
                  documentos={documentos.filter(d => ['dpa_firmado','contrato_firmado'].includes(d.tipo))}
                  onCambio={cargar}
                  modo="contractuales"
                />
              )}

              {/* Equipo del cliente con magic links (Sprint 15.28) */}
              {stats?.ejecList?.length > 0 && (
                <EquipoSection ejecutivos={stats.ejecList} onCambioEmail={cargar} />
              )}
            </>
          )}
        </div>
      </aside>

      {/* Modal de envío de materiales (solo superadmin) */}
      {materialesModal && inm && (
        <SuperadminMaterialesEnvioModal
          inm={inm}
          onClose={() => setMaterialesModal(false)}
          onEnviado={() => {/* TODO: futuro — historial de envíos en el drawer */}}
        />
      )}

      {/* Modal del saludo introductorio (Sprint 15.4) */}
      {saludoModal && inm && (
        <SuperadminSaludoModal
          inm={inm}
          onClose={() => setSaludoModal(false)}
          onEnviado={() => { setSaludoModal(false); cargar(); }}
        />
      )}

      {/* Modal de importación de planilla (Sprint 15.10) */}
      {importarDoc && (
        <ImportarPlanillaModal
          documento={importarDoc}
          inmobiliariaId={inmId}
          onClose={() => setImportarDoc(null)}
          onImportado={() => { cargar(); }}
        />
      )}
    </>
  );
}

/* ── Sub-components ──────────────────────────────────────────────────────── */

function InfoRow({ label, value, email }) {
  if (!value) return null;
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {email
          ? <a href={`mailto:${value}`} className="drawer-link">{value}</a>
          : value}
      </dd>
    </>
  );
}

function DrawerKpi({ icon, label, value, accent, term, info }) {
  const cls = accent ? ` ${accent}` : '';
  return (
    <div className={`drawer-kpi${cls}`}>
      <span className="drawer-kpi-icon">{icon}</span>
      <span className="drawer-kpi-value">{value}</span>
      <span className="drawer-kpi-label">
        {label}
        {(term || info) && <InfoTip term={term} text={info} />}
      </span>
    </div>
  );
}

function DrawerSkeleton() {
  return (
    <div className="drawer-skeleton">
      {[80, 60, 90, 50, 70].map((w, i) => (
        <div key={i} className="drawer-skel-line" style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}

/* ── Documentos del cliente (Sprint 15.7) ────────────────────────────────── */

const TIPO_ICONOS_DOC = {
  planilla_proyectos: '🏗️',
  planilla_propietarios: '👥',
  planilla_personal_roles: '👤',
  planilla_viviendas: '🏠',     // legado
  planilla_ejecutivos: '👤',    // legado
  tecnico_planos_viviendas: '📐',
  tecnico_planos_condominio: '🗺️',
  tecnico_plan_emergencia: '🚨',
  tecnico_eett: '📋',
  tecnico_red_gas: '🔥',
  tecnico_sala_bombas: '⚙️',
  tecnico_otros: '📎',
  dpa_firmado: '📜',
  contrato_firmado: '📄',
  otro: '📎',
};
const TIPO_NOMBRES_DOC = {
  planilla_proyectos: 'Planilla proyectos',
  planilla_propietarios: 'Planilla propietarios',
  planilla_personal_roles: 'Planilla personal-roles',
  planilla_viviendas: 'Planilla viviendas',
  planilla_ejecutivos: 'Planilla ejecutivos',
  tecnico_planos_viviendas: 'Planos viviendas',
  tecnico_planos_condominio: 'Planos condominio',
  tecnico_plan_emergencia: 'Plan de emergencia',
  tecnico_eett: 'EETT',
  tecnico_red_gas: 'Red de gas',
  tecnico_sala_bombas: 'Sala de bombas',
  tecnico_otros: 'Otro técnico',
  dpa_firmado: 'DPA firmado',
  contrato_firmado: 'Contrato firmado',
  otro: 'Otro',
};

function estadoDoc(d) {
  if (d.rechazado_at) return 'rechazado';
  if (d.verificado_vera_at && d.verificado_cliente_at) return 'aprobado';
  if (d.verificado_vera_at) return 'verificado_vera';
  if (d.verificado_cliente_at) return 'verificado_cliente';
  return 'pendiente';
}

function DocumentosClienteSection({ inmId, documentos, onCambio, modo = 'planillas', documentosImportados, onImportar }) {
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);
  // Modal de rechazo: obliga ingresar motivo. Si rechazoTarget !== null se
  // muestra el modal sobre el documento con ese id.
  const [rechazoTarget, setRechazoTarget] = useState(null); // { id, nombre_archivo }
  const [rechazoMotivo, setRechazoMotivo] = useState('');
  const [rechazoEnviando, setRechazoEnviando] = useState(false);

  // Modal de preview: si previewDoc !== null se muestra preview inline del
  // documento via URL firmada (sin descarga). Sprint 15.28.
  const [previewDoc, setPreviewDoc] = useState(null); // { url, nombre, mime, tamano }
  const [previewLoading, setPreviewLoading] = useState(false);

  async function llamarAdmin(action, payload) {
    const { data: { session } } = await supabase.auth.getSession();
    const resp = await fetch('/api/admin/users', {
      method: 'POST',
      headers: {
        'Content-Type':  'application/json',
        'Authorization': `Bearer ${session?.access_token ?? ''}`,
      },
      body: JSON.stringify({ action, ...payload }),
    });
    const result = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(result?.error || `Error ${resp.status}`);
    return result;
  }

  const totalDocs = documentos.length;
  const aprobados = documentos.filter(d => estadoDoc(d) === 'aprobado').length;

  const config = modo === 'contractuales'
    ? {
        titulo: 'Documentos contractuales',
        descripcion: 'DPA y contratos firmados por el cliente (firma electrónica o escaneada).',
        emptyText: 'Todavía no hay documentos firmados.',
      }
    : modo === 'tecnicos'
    ? {
        titulo: 'Documentos técnicos del proyecto',
        descripcion: 'Planos, EETT, plan de emergencia, red de gas, sala de bombas y otros documentos técnicos.',
        emptyText: 'Todavía no se han subido documentos técnicos.',
      }
    : {
        titulo: 'Planillas operativas',
        descripcion: 'Planillas CSV/Excel de proyectos, propietarios, personal-roles y otros archivos.',
        emptyText: 'Todavía no se han subido planillas.',
      };

  async function descargar(documento_id) {
    setError(null); // limpia errores arrastrados de acciones anteriores
    setBusyId(documento_id);
    try {
      const r = await llamarAdmin('doc-signed-url', { documento_id });
      window.open(r.url, '_blank', 'noopener');
    } catch (e) {
      setError('No se pudo abrir: ' + e.message);
    } finally { setBusyId(null); }
  }

  async function abrirPreview(doc) {
    setError(null);
    setPreviewLoading(true);
    setPreviewDoc({ url: null, nombre: doc.nombre_archivo, mime: doc.mime_type, tamano: doc.tamano_bytes });
    try {
      const r = await llamarAdmin('doc-signed-url', { documento_id: doc.id });
      setPreviewDoc({ url: r.url, nombre: doc.nombre_archivo, mime: doc.mime_type, tamano: doc.tamano_bytes });
    } catch (e) {
      setError('No se pudo abrir vista previa: ' + e.message);
      setPreviewDoc(null);
    } finally {
      setPreviewLoading(false);
    }
  }

  async function verificarPorVera(documento_id) {
    setBusyId(documento_id); setError(null);
    try {
      await llamarAdmin('doc-verificar', { documento_id });
      onCambio?.();
    } catch (e) {
      setError(e.message);
    } finally { setBusyId(null); }
  }

  function abrirRechazo(doc) {
    setRechazoTarget({ id: doc.id, nombre_archivo: doc.nombre_archivo });
    setRechazoMotivo('');
    setError(null);
  }

  async function confirmarRechazo() {
    if (!rechazoTarget) return;
    const motivo = rechazoMotivo.trim();
    if (motivo.length < 5) {
      setError('El motivo es obligatorio (mínimo 5 caracteres).');
      return;
    }
    setRechazoEnviando(true);
    setError(null);
    try {
      await llamarAdmin('doc-rechazar', { documento_id: rechazoTarget.id, motivo });
      setRechazoTarget(null);
      setRechazoMotivo('');
      onCambio?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setRechazoEnviando(false);
    }
  }

  return (
    <section className="drawer-section drawer-nav-section">
      <h3 className="drawer-section-title">
        {config.titulo}
        {totalDocs > 0 && (
          <span className="drawer-section-count">{aprobados}/{totalDocs} aprobados</span>
        )}
      </h3>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 10px', lineHeight: 1.5 }}>
        {config.descripcion} La aprobación final requiere verificación de ambas partes.
      </p>

      {error && (
        <div className="adm-error" style={{ margin: '0 0 10px', fontSize: 12 }}>⚠ {error}</div>
      )}

      {totalDocs === 0 ? (
        <div style={{
          background: 'var(--bg-muted)', borderRadius: 6, padding: '12px',
          fontSize: 12, color: 'var(--text-muted)', textAlign: 'center',
        }}>
          {config.emptyText}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {documentos.map(d => {
            const est = estadoDoc(d);
            const fecha = new Date(d.subido_at).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' });
            const kb = d.tamano_bytes
              ? (d.tamano_bytes < 1024*1024
                  ? Math.round(d.tamano_bytes/1024)+' KB'
                  : (d.tamano_bytes/1024/1024).toFixed(1)+' MB')
              : '';
            return (
              <div key={d.id} style={{
                background: 'var(--bg-muted)', borderRadius: 6, padding: '8px 10px',
                fontSize: 11.5, lineHeight: 1.5,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 16 }}>{TIPO_ICONOS_DOC[d.tipo] || '📎'}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: 'var(--text-strong)', fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {d.nombre_archivo}
                    </div>
                    <div style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                      {TIPO_NOMBRES_DOC[d.tipo] || d.tipo} · {fecha} · {kb} · {d.subido_por === 'cliente' ? 'por cliente' : 'por Vera'}
                    </div>
                  </div>
                  <EstadoBadge estado={est} />
                </div>

                {d.rechazado_at && d.motivo_rechazo && (
                  <div style={{
                    marginTop: 6, padding: '6px 8px',
                    background: 'rgba(239,68,68,0.10)', color: '#b91c1c',
                    borderRadius: 4, fontSize: 11,
                  }}>
                    <strong>Motivo:</strong> {d.motivo_rechazo}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => abrirPreview(d)}
                    style={{
                      fontSize: 10.5, fontWeight: 600, color: 'var(--text-soft)',
                      background: 'transparent',
                      border: '0.5px solid var(--border-soft)',
                      padding: '3px 8px', borderRadius: 4,
                      cursor: 'pointer', fontFamily: 'inherit',
                    }}
                  >👁 Ver</button>
                  <button
                    type="button"
                    onClick={() => descargar(d.id)}
                    disabled={busyId === d.id}
                    style={{
                      fontSize: 10.5, fontWeight: 600, color: 'var(--text-soft)',
                      background: 'transparent',
                      border: '0.5px solid var(--border-soft)',
                      padding: '3px 8px', borderRadius: 4,
                      cursor: busyId === d.id ? 'wait' : 'pointer',
                      fontFamily: 'inherit',
                      opacity: busyId === d.id ? 0.55 : 1,
                    }}
                  >📥 {busyId === d.id ? 'Abriendo…' : 'Descargar'}</button>
                  {!d.verificado_vera_at && !d.rechazado_at && (
                    <button
                      type="button"
                      onClick={() => verificarPorVera(d.id)}
                      disabled={busyId === d.id}
                      style={{
                        fontSize: 10.5, fontWeight: 700, color: '#fff',
                        background: 'var(--vera-orange)', border: 0,
                        padding: '3px 8px', borderRadius: 4,
                        cursor: 'pointer', fontFamily: 'inherit',
                      }}
                    >✓ Verificar</button>
                  )}
                  {!d.rechazado_at && (
                    <button
                      type="button"
                      onClick={() => abrirRechazo(d)}
                      disabled={busyId === d.id}
                      style={{
                        fontSize: 10.5, fontWeight: 600, color: '#b91c1c',
                        background: 'transparent',
                        border: '0.5px solid rgba(239,68,68,0.35)',
                        padding: '3px 8px', borderRadius: 4,
                        cursor: 'pointer', fontFamily: 'inherit',
                      }}
                    >✗ Rechazar</button>
                  )}
                  {/* Sprint 15.10: importar al sistema. Solo planillas
                      operativas aprobadas que aún no se hayan importado. */}
                  {modo === 'planillas' && est === 'aprobado' && onImportar &&
                   ['planilla_proyectos','planilla_propietarios','planilla_personal_roles'].includes(d.tipo) && (
                    documentosImportados?.has(d.id) ? (
                      <span style={{
                        fontSize: 10.5, fontWeight: 700, color: '#16a34a',
                        background: 'rgba(22,163,74,0.12)',
                        padding: '3px 8px', borderRadius: 4,
                      }}>📥 Importado</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onImportar(d)}
                        style={{
                          fontSize: 10.5, fontWeight: 700, color: '#fff',
                          background: '#16a34a', border: 0,
                          padding: '3px 10px', borderRadius: 4,
                          cursor: 'pointer', fontFamily: 'inherit',
                        }}
                      >📥 Importar al sistema</button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {rechazoTarget && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed', inset: 0, zIndex: 1000,
            background: 'rgba(15,23,42,0.55)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 16,
          }}
          onClick={(e) => { if (e.target === e.currentTarget && !rechazoEnviando) setRechazoTarget(null); }}
        >
          <div style={{
            background: 'var(--bg-card, #fff)', borderRadius: 10,
            maxWidth: 460, width: '100%', padding: 20,
            boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
            fontFamily: 'inherit',
          }}>
            <h3 style={{ margin: '0 0 6px', fontSize: 15, fontWeight: 700, color: 'var(--text-strong)' }}>
              Rechazar documento
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
              El cliente recibirá un email con el motivo y un enlace al portal para corregir
              <strong> «{rechazoTarget.nombre_archivo}»</strong>.
            </p>
            <label htmlFor="motivo-rechazo" style={{
              display: 'block', fontSize: 11.5, fontWeight: 600,
              color: 'var(--text-strong)', marginBottom: 4,
            }}>
              Motivo del rechazo <span style={{ color: '#dc2626' }}>*</span>
            </label>
            <textarea
              id="motivo-rechazo"
              autoFocus
              value={rechazoMotivo}
              onChange={(e) => setRechazoMotivo(e.target.value)}
              disabled={rechazoEnviando}
              placeholder="Ej: La planilla viene sin columna RUT. Por favor completa ese campo y sube la versión corregida."
              rows={4}
              style={{
                width: '100%', boxSizing: 'border-box',
                fontFamily: 'inherit', fontSize: 12.5, lineHeight: 1.5,
                padding: 10, borderRadius: 6,
                border: '1px solid var(--border-soft)',
                resize: 'vertical', minHeight: 90,
              }}
            />
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>
              {rechazoMotivo.trim().length < 5
                ? `Faltan ${5 - rechazoMotivo.trim().length} caracteres (mínimo 5).`
                : `${rechazoMotivo.trim().length} caracteres`}
            </div>

            {error && (
              <div className="adm-error" style={{ marginTop: 10, fontSize: 12 }}>⚠ {error}</div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button
                type="button"
                onClick={() => { setRechazoTarget(null); setRechazoMotivo(''); }}
                disabled={rechazoEnviando}
                style={{
                  fontSize: 12, fontWeight: 600,
                  background: 'transparent', color: 'var(--text-soft)',
                  border: '0.5px solid var(--border-soft)',
                  padding: '6px 14px', borderRadius: 6,
                  cursor: rechazoEnviando ? 'wait' : 'pointer',
                  fontFamily: 'inherit',
                }}
              >Cancelar</button>
              <button
                type="button"
                onClick={confirmarRechazo}
                disabled={rechazoEnviando || rechazoMotivo.trim().length < 5}
                style={{
                  fontSize: 12, fontWeight: 700, color: '#fff',
                  background: '#dc2626', border: 0,
                  padding: '6px 14px', borderRadius: 6,
                  cursor: (rechazoEnviando || rechazoMotivo.trim().length < 5) ? 'not-allowed' : 'pointer',
                  fontFamily: 'inherit',
                  opacity: rechazoMotivo.trim().length < 5 ? 0.55 : 1,
                }}
              >{rechazoEnviando ? 'Enviando…' : 'Rechazar y notificar al cliente'}</button>
            </div>
          </div>
        </div>
      )}

      {previewDoc && (
        <PreviewModal
          doc={previewDoc}
          loading={previewLoading}
          onClose={() => setPreviewDoc(null)}
        />
      )}
    </section>
  );
}

// ── Modal de preview de documentos del cliente ────────────────────────────
// Sprint 15.28: vista previa inline sin descarga. Soporta PDF (iframe),
// imágenes (img), CSV (tabla), texto plano (pre). Si el mime es otro,
// fallback a botón de descarga directa.
function PreviewModal({ doc, loading, onClose }) {
  const [csvData, setCsvData] = useState(null);
  const [textData, setTextData] = useState(null);
  const [loadingContent, setLoadingContent] = useState(false);

  const nombre = doc.nombre || '';
  const mime = (doc.mime || '').toLowerCase();
  const esPdf = mime === 'application/pdf' || nombre.toLowerCase().endsWith('.pdf');
  const esImg = mime.startsWith('image/');
  const esCsv = mime === 'text/csv' || mime === 'application/csv' || nombre.toLowerCase().endsWith('.csv');
  const esTxt = mime.startsWith('text/') && !esCsv;

  useEffect(() => {
    if (!doc.url) return;
    if (esCsv || esTxt) {
      setLoadingContent(true);
      fetch(doc.url)
        .then(r => r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`)))
        .then(txt => {
          if (esCsv) {
            // Parser CSV minimal — primeras 50 filas
            const lineas = txt.split(/\r?\n/).filter(l => l.trim()).slice(0, 51);
            const filas = lineas.map(l => {
              const out = [];
              let actual = '', enQuote = false;
              for (let i = 0; i < l.length; i++) {
                const c = l[i];
                if (enQuote) {
                  if (c === '"' && l[i+1] === '"') { actual += '"'; i++; }
                  else if (c === '"') enQuote = false;
                  else actual += c;
                } else {
                  if (c === '"') enQuote = true;
                  else if (c === ',') { out.push(actual); actual = ''; }
                  else actual += c;
                }
              }
              out.push(actual);
              return out;
            });
            setCsvData({ headers: filas[0] || [], filas: filas.slice(1) });
          } else {
            setTextData(txt.slice(0, 50000));
          }
        })
        .catch(_ => {})
        .finally(() => setLoadingContent(false));
    }
  }, [doc.url, esCsv, esTxt]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        background: 'rgba(15,23,42,0.65)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 16,
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{
        background: '#fff', color: '#1a1814', borderRadius: 10,
        maxWidth: 980, width: '100%', maxHeight: '92vh',
        display: 'flex', flexDirection: 'column',
        boxShadow: '0 20px 60px rgba(0,0,0,0.30)',
        fontFamily: 'inherit',
      }}>
        <header style={{
          padding: '14px 18px',
          borderBottom: '1px solid rgba(26,24,20,0.10)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 12,
          background: '#fff',
        }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, color: '#1a1814', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              👁 {nombre}
            </div>
            <div style={{ fontSize: 11, color: '#6b6560' }}>
              Vista previa · enlace temporal (5 min) · {doc.tamano ? (doc.tamano < 1024*1024 ? Math.round(doc.tamano/1024)+' KB' : (doc.tamano/1024/1024).toFixed(1)+' MB') : ''}
            </div>
          </div>
          {doc.url && (
            <a
              href={doc.url}
              target="_blank"
              rel="noopener noreferrer"
              download={nombre}
              style={{
                fontSize: 12, fontWeight: 700, color: '#fff',
                background: '#FF6428',
                padding: '6px 12px', borderRadius: 6,
                textDecoration: 'none',
              }}
            >📥 Descargar</a>
          )}
          <button
            type="button"
            onClick={onClose}
            style={{
              fontSize: 18, fontWeight: 600, lineHeight: 1,
              background: 'transparent', border: 0,
              color: '#6b6560', cursor: 'pointer',
              padding: '4px 10px',
            }}
          >✕</button>
        </header>

        <div style={{ flex: 1, overflow: 'auto', padding: 16, background: '#fafaf7' }}>
          {(loading || !doc.url) && (
            <div style={{ textAlign: 'center', padding: 40, color: '#6b6560', fontSize: 13 }}>
              Cargando vista previa…
            </div>
          )}
          {doc.url && esPdf && (
            <iframe
              src={doc.url}
              title={nombre}
              style={{ width: '100%', height: '70vh', border: 0, borderRadius: 6, background: '#fff' }}
            />
          )}
          {doc.url && esImg && (
            <div style={{ textAlign: 'center' }}>
              <img
                src={doc.url}
                alt={nombre}
                style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: 6, background: '#fff' }}
              />
            </div>
          )}
          {doc.url && esCsv && (
            loadingContent ? (
              <div style={{ textAlign: 'center', padding: 40, color: '#6b6560', fontSize: 13 }}>
                Parseando CSV…
              </div>
            ) : csvData && csvData.filas.length > 0 ? (
              <div style={{ background: '#fff', borderRadius: 6, padding: 8, overflow: 'auto' }}>
                <div style={{ fontSize: 11.5, color: '#6b6560', marginBottom: 6 }}>
                  {csvData.filas.length} filas de datos {csvData.filas.length === 50 ? '(mostrando primeras 50)' : ''}
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5, color: '#1a1814' }}>
                  <thead>
                    <tr>
                      {csvData.headers.map((h, i) => (
                        <th key={i} style={{
                          background: '#f5ede0',
                          padding: '6px 8px', textAlign: 'left',
                          fontSize: 10.5, fontWeight: 700,
                          borderBottom: '1px solid rgba(26,24,20,0.10)',
                          textTransform: 'uppercase',
                          color: '#1a1814',
                          whiteSpace: 'nowrap',
                        }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {csvData.filas.map((f, ri) => (
                      <tr key={ri} style={{ background: ri % 2 === 0 ? '#fff' : '#fafaf7' }}>
                        {f.map((c, ci) => (
                          <td key={ci} style={{
                            padding: '6px 8px',
                            borderBottom: '0.5px solid rgba(26,24,20,0.06)',
                            color: '#1a1814',
                            verticalAlign: 'top',
                            whiteSpace: 'nowrap',
                          }}>{c}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: 40, color: '#6b6560', fontSize: 13 }}>
                No se pudo parsear el CSV.
              </div>
            )
          )}
          {doc.url && esTxt && (
            loadingContent ? (
              <div style={{ textAlign: 'center', padding: 40, color: '#6b6560' }}>Cargando…</div>
            ) : (
              <pre style={{
                background: '#fff', borderRadius: 6, padding: 12,
                fontSize: 12, lineHeight: 1.5, overflow: 'auto',
                whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                color: '#1a1814',
              }}>{textData}</pre>
            )
          )}
          {doc.url && !esPdf && !esImg && !esCsv && !esTxt && (
            <div style={{ textAlign: 'center', padding: 40, color: '#6b6560', fontSize: 13 }}>
              No hay vista previa disponible para este tipo de archivo ({mime || 'desconocido'}).
              Usa el botón Descargar arriba para abrirlo en una nueva pestaña.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function EstadoBadge({ estado }) {
  const map = {
    pendiente:          { txt: '⏳ Pendiente',   bg: 'rgba(217,119,6,0.12)', fg: '#92400e' },
    verificado_vera:    { txt: '🔵 Vera ok',     bg: 'rgba(59,130,246,0.12)', fg: '#1d4ed8' },
    verificado_cliente: { txt: '🟣 Cliente ok',  bg: 'rgba(99,102,241,0.12)', fg: '#4338ca' },
    aprobado:           { txt: '✓ Aprobado',     bg: 'rgba(22,163,74,0.12)',  fg: '#16a34a' },
    rechazado:          { txt: '✗ Rechazado',    bg: 'rgba(239,68,68,0.12)',  fg: '#b91c1c' },
  };
  const m = map[estado] || map.pendiente;
  return (
    <span style={{
      fontSize: 10, padding: '3px 8px', borderRadius: 100,
      background: m.bg, color: m.fg, fontWeight: 700,
      whiteSpace: 'nowrap',
    }}>{m.txt}</span>
  );
}

// ── EquipoSection — lista de ejecutivos del cliente con botón Enviar magic link
// Sprint 15.28: el botón "Ir al módulo → Ejecutivos" del drawer no funcionaba
// para el superadmin (App.js redirige /admin → /superadmin por rol exclusivo).
// Solución: traer la acción de mandar magic link aquí, dentro del drawer.
function EquipoSection({ ejecutivos, onCambioEmail }) {
  const [enviando, setEnviando] = useState(null); // id del ejec en envío
  const [resultado, setResultado] = useState({}); // { ejecId: { ok, msg, magic_link } }
  const [editandoEmail, setEditandoEmail] = useState(null); // id del ejec editándose

  async function cambiarEmail(ej) {
    const nuevo = window.prompt(
      `Cambiar email de ${ej.nombre}\n\n` +
      `Email actual: ${ej.email}\n\n` +
      `Esto va a actualizar tanto el registro del ejecutivo como su cuenta de login. ` +
      `Útil para corregir typos o revertir cambios temporales (ej: tests de magic link).\n\n` +
      `Nuevo email:`,
      ej.email
    );
    if (!nuevo || nuevo === ej.email) return;
    setEditandoEmail(ej.id);
    setResultado(prev => ({ ...prev, [ej.id]: null }));
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const resp = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({ action: 'change-ejecutivo-email', user_id: ej.id, new_email: nuevo }),
      });
      const r = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(r?.error || `Error ${resp.status}`);
      setResultado(prev => ({
        ...prev,
        [ej.id]: { ok: true, msg: `Email cambiado de ${r.old_email} a ${r.new_email}` },
      }));
      // Refrescar la lista de ejecutivos del drawer
      if (onCambioEmail) await onCambioEmail();
    } catch (e) {
      setResultado(prev => ({
        ...prev,
        [ej.id]: { ok: false, msg: e.message },
      }));
    } finally {
      setEditandoEmail(null);
    }
  }

  async function enviarMagicLink(ej) {
    setEnviando(ej.id);
    setResultado(prev => ({ ...prev, [ej.id]: null }));
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const resp = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({ action: 'send-magic-link', user_id: ej.id }),
      });
      const result = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(result?.error || `Error ${resp.status}`);
      setResultado(prev => ({
        ...prev,
        [ej.id]: { ok: true, msg: 'Enlace enviado por email', magic_link: result.magic_link },
      }));
    } catch (e) {
      setResultado(prev => ({
        ...prev,
        [ej.id]: { ok: false, msg: e.message },
      }));
    } finally {
      setEnviando(null);
    }
  }

  const ROL_BADGE = {
    admin:      { bg: 'rgba(255,100,40,0.15)',  fg: '#c2410c', txt: 'Admin' },
    supervisor: { bg: 'rgba(59,130,246,0.15)',  fg: '#1d4ed8', txt: 'Supervisor' },
    gerencia:   { bg: 'rgba(99,102,241,0.15)',  fg: '#4338ca', txt: 'Gerencia' },
    maestro:    { bg: 'rgba(34,197,94,0.15)',   fg: '#15803d', txt: 'Maestro' },
    ejecutivo:  { bg: 'rgba(115,115,115,0.15)', fg: '#525252', txt: 'Ejecutivo' },
    superadmin: { bg: 'rgba(217,119,6,0.15)',   fg: '#92400e', txt: 'Superadmin' },
  };

  return (
    <section className="drawer-section drawer-nav-section">
      <h3 className="drawer-section-title">
        👤 Equipo del cliente
        <span className="drawer-section-count">{ejecutivos.length} ejecutivos</span>
      </h3>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 10px', lineHeight: 1.5 }}>
        Mandá un magic link a cada uno para que entre por primera vez a su panel. Vida útil del link: 60 minutos.
        Si el email no llega, copiá el enlace que aparece después de enviar y mandalo por WhatsApp.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {ejecutivos.map(ej => {
          const rb = ROL_BADGE[ej.rol] || ROL_BADGE.ejecutivo;
          const res = resultado[ej.id];
          return (
            <div key={ej.id} style={{
              background: 'var(--bg-muted)', borderRadius: 6, padding: '8px 10px',
              fontSize: 11.5, lineHeight: 1.5,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: 'var(--text-strong)', fontSize: 12 }}>
                    {ej.nombre}
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 10.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span>{ej.email || '(sin email)'}</span>
                    <button
                      type="button"
                      onClick={() => cambiarEmail(ej)}
                      disabled={editandoEmail === ej.id}
                      title="Cambiar email del ejecutivo"
                      style={{
                        fontSize: 11, lineHeight: 1, padding: '1px 4px',
                        background: 'transparent', border: 0,
                        cursor: editandoEmail === ej.id ? 'wait' : 'pointer',
                        opacity: editandoEmail === ej.id ? 0.5 : 0.65,
                      }}
                    >✏️</button>
                  </div>
                </div>
                <span style={{
                  fontSize: 10, padding: '3px 8px', borderRadius: 100,
                  background: rb.bg, color: rb.fg, fontWeight: 700,
                  whiteSpace: 'nowrap',
                }}>{rb.txt}</span>
                <button
                  type="button"
                  onClick={() => enviarMagicLink(ej)}
                  disabled={enviando === ej.id || !ej.email}
                  style={{
                    fontSize: 10.5, fontWeight: 700, color: '#fff',
                    background: 'var(--vera-orange, #FF6428)',
                    border: 0, padding: '4px 10px', borderRadius: 4,
                    cursor: enviando === ej.id || !ej.email ? 'not-allowed' : 'pointer',
                    fontFamily: 'inherit',
                    opacity: enviando === ej.id || !ej.email ? 0.55 : 1,
                  }}
                  title={ej.email ? 'Mandar magic link por email' : 'Ejecutivo sin email — no se puede invitar'}
                >
                  {enviando === ej.id ? 'Enviando…' : '📧 Magic link'}
                </button>
              </div>

              {res && (
                <div style={{
                  marginTop: 6, padding: '6px 8px', borderRadius: 4, fontSize: 11,
                  background: res.ok ? 'rgba(34,197,94,0.10)' : 'rgba(239,68,68,0.10)',
                  color: res.ok ? '#15803d' : '#b91c1c',
                }}>
                  {res.ok ? '✓ ' : '⚠ '}{res.msg}
                  {res.ok && res.magic_link && (
                    <div style={{ marginTop: 4, display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        type="text"
                        readOnly
                        value={res.magic_link}
                        onClick={(e) => e.target.select()}
                        style={{
                          flex: 1, fontSize: 10, padding: '3px 6px',
                          border: '0.5px solid rgba(34,197,94,0.30)', borderRadius: 3,
                          background: '#fff', color: '#1a1814',
                          fontFamily: 'monospace',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(res.magic_link)}
                        style={{
                          fontSize: 10, fontWeight: 700, color: '#15803d',
                          background: '#fff', border: '0.5px solid rgba(34,197,94,0.40)',
                          padding: '3px 8px', borderRadius: 3,
                          cursor: 'pointer', fontFamily: 'inherit',
                        }}
                      >Copiar</button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
