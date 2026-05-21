// ──────────────────────────────────────────────────────────────────────────
// Dashboard del piloto — Sprint 15.8
//
// Vista única para el superadmin que muestra cada cliente en modalidad
// piloto con:
//   1) Checklist de onboarding (datos legales, admin, planillas, firmas)
//   2) KPIs operacionales (viviendas, propietarios, casos, SLA)
//   3) Actividad reciente (últimas acciones del cliente)
//
// Útil para ver de un vistazo qué le falta a cada piloto para arrancar
// y vender el progreso a futuros clientes.
// ──────────────────────────────────────────────────────────────────────────
import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { runQuery } from '../../lib/supabaseQuery';
import { ESTADOS_CERRADOS } from '../../lib/casos';
import './SuperadminPilotoDashboard.css';

const SLA_DIAS = 2;

export default function SuperadminPilotoDashboard() {
  const [pilotos, setPilotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      // 1) Inmobiliarias en piloto. Definimos "piloto" como:
      //    - contrato_tipo = 'piloto', o
      //    - contrato_fecha_inicio definida y hoy ≤ fecha_fin
      const hoy = new Date().toISOString().slice(0, 10);
      const inms = await runQuery('piloto-inms', supabase
        .from('inmobiliarias')
        .select('id, nombre_empresa, rut, ciudad, contrato_tipo, contrato_fecha_inicio, contrato_fecha_fin, datos_completados_at, contrato_modelo_comercial, created_at')
        .or(`contrato_tipo.eq.piloto,and(contrato_fecha_inicio.lte.${hoy},contrato_fecha_fin.gte.${hoy})`)
        .order('contrato_fecha_inicio', { ascending: true, nullsFirst: false })
      );

      if (!inms || inms.length === 0) {
        setPilotos([]); setLoading(false); return;
      }

      const inmIds = inms.map(i => i.id);

      // 2) Para todos en paralelo: ejecutivos, documentos, firmas, viviendas
      const [ejecs, docs, firmas, vivs, propsAll] = await Promise.all([
        runQuery('piloto-ejecs', supabase
          .from('ejecutivos')
          .select('id, inmobiliaria_id, rol, nombre, activo')
          .in('inmobiliaria_id', inmIds)
          .eq('activo', true)
        ),
        runQuery('piloto-docs', supabase
          .from('documentos_cliente')
          .select('id, inmobiliaria_id, tipo, verificado_vera_at, verificado_cliente_at, rechazado_at, subido_at')
          .in('inmobiliaria_id', inmIds)
        ),
        runQuery('piloto-firmas', supabase
          .from('firmas_electronicas')
          .select('id, inmobiliaria_id, tipo_documento, metodo_firma, firmado_at')
          .in('inmobiliaria_id', inmIds)
        ),
        runQuery('piloto-vivs', supabase
          .from('viviendas')
          .select('id, inmobiliaria_id')
          .in('inmobiliaria_id', inmIds)
        ),
        runQuery('piloto-props', supabase
          .from('propietarios')
          .select('id, vivienda_id')
        ),
      ]);

      // Cross-reference propietarios y casos con viviendas
      const vivToInm = {};
      (vivs || []).forEach(v => { vivToInm[v.id] = v.inmobiliaria_id; });
      const propsPorInm = {};
      (propsAll || []).forEach(p => {
        const inm = vivToInm[p.vivienda_id];
        if (inm) propsPorInm[inm] = (propsPorInm[inm] || 0) + 1;
      });

      // Casos viven en casos_postventa y se enlazan a inmobiliaria via vivienda_id
      const allVivIds = Object.keys(vivToInm);
      let casos = [];
      if (allVivIds.length > 0) {
        casos = await runQuery('piloto-casos', supabase
          .from('casos_postventa')
          .select(`
            id, folio, vivienda_id, propietario_id, supervisor_id,
            estado, prioridad, especialidad, partida,
            descripcion_problema, sla_fecha_limite,
            created_at, fecha_cierre, fecha_visita_tecnica,
            ot_numero, qc_aprobado, recepcion_aprobada,
            propietario:propietarios(nombre_completo),
            vivienda:viviendas(codigo_vivienda),
            supervisor:ejecutivos!supervisor_id(nombre)
          `)
          .in('vivienda_id', allVivIds)
          .order('created_at', { ascending: false })
        ) || [];
      }
      casos = casos.map(c => ({ ...c, inmobiliaria_id: vivToInm[c.vivienda_id] }));

      // 3) Construir el objeto por inmobiliaria
      const datos = inms.map(inm => calcularPiloto(inm, {
        ejecs:  (ejecs  || []).filter(e => e.inmobiliaria_id === inm.id),
        docs:   (docs   || []).filter(d => d.inmobiliaria_id === inm.id),
        firmas: (firmas || []).filter(f => f.inmobiliaria_id === inm.id),
        vivs:   (vivs   || []).filter(v => v.inmobiliaria_id === inm.id),
        nProps: propsPorInm[inm.id] || 0,
        casos:  (casos  || []).filter(c => c.inmobiliaria_id === inm.id),
      }));

      setPilotos(datos);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  if (loading) {
    return <div className="pd-loading">Cargando datos del piloto…</div>;
  }
  if (error) {
    return (
      <div className="pd-error">
        ⚠ {error}
        <button type="button" onClick={cargar}>Reintentar</button>
      </div>
    );
  }
  if (pilotos.length === 0) {
    return (
      <div className="pd-empty">
        <div className="pd-empty-icon">📊</div>
        <h2>Sin clientes en piloto</h2>
        <p>Cuando crees un cliente con contrato_tipo = "piloto" o con fechas vigentes, aparecerá aquí.</p>
      </div>
    );
  }

  return (
    <div className="pd-root">
      <header className="pd-header">
        <h2>Clientes en piloto</h2>
        <span className="pd-header-count">{pilotos.length}</span>
      </header>
      <p className="pd-subtitle">
        Estado de onboarding y métricas operacionales en vivo. Refresca al
        actualizar (ningún dato cacheado).
      </p>

      <div className="pd-grid">
        {pilotos.map(p => <PilotoCard key={p.inm.id} piloto={p} />)}
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Cálculo del estado de un piloto
// ──────────────────────────────────────────────────────────────────────────
function calcularPiloto(inm, raw) {
  const adminOk = raw.ejecs.some(e => e.rol === 'admin');

  function planillaAprobada(tipos) {
    return raw.docs.some(d =>
      tipos.includes(d.tipo) && d.verificado_vera_at && d.verificado_cliente_at);
  }
  function planillaSubida(tipos) {
    return raw.docs.some(d => tipos.includes(d.tipo));
  }
  // Aceptamos tanto los tipos nuevos (Sprint 15.9+) como los legados.
  // Nota: "planilla_proyectos" ya no es hito separado desde Sprint 15.15 —
  // los proyectos se identifican por codigo_proyecto dentro de la planilla
  // de propietarios.
  const planillaProp = planillaSubida(['planilla_propietarios','planilla_viviendas']);
  const planillaRol  = planillaSubida(['planilla_personal_roles','planilla_ejecutivos']);
  const tecnicosTipos = ['tecnico_planos_viviendas','tecnico_planos_condominio','tecnico_plan_emergencia','tecnico_eett','tecnico_red_gas','tecnico_sala_bombas','tecnico_otros'];
  const tecnicosSubidos = raw.docs.filter(d => tecnicosTipos.includes(d.tipo)).length;

  const dpaFirmado      = raw.firmas.some(f => f.tipo_documento === 'dpa');
  const contratoFirmado = raw.firmas.some(f =>
    f.tipo_documento === 'contrato_piloto' || f.tipo_documento === 'contrato_servicio');

  // Sprint 15.26: el flujo PPT v2 (Sprint 15.15) consolidó "viviendas + propietarios"
  // en una sola plantilla y eliminó "planilla de proyectos" del onboarding del
  // cliente (los proyectos se identifican por codigo_proyecto dentro de la planilla
  // de propietarios). El hito "Admin de la inmobiliaria" pasa a ser sub-info: se
  // cumple automáticamente cuando se importa la planilla personal-roles.
  const hitos = [
    { id: 'datos',     label: 'Datos legales completados', ok: !!inm.datos_completados_at },
    { id: 'plan_prop', label: 'Planilla viviendas + propietarios', ok: planillaProp,
      sub: planillaAprobada(['planilla_propietarios','planilla_viviendas']) ? 'verificada' : null },
    { id: 'plan_rol',  label: 'Planilla equipo de postventa', ok: planillaRol,
      sub: planillaAprobada(['planilla_personal_roles','planilla_ejecutivos'])
        ? (adminOk ? 'verificada · admin activo' : 'verificada · pendiente importar admin')
        : null },
    { id: 'tecnicos',  label: 'Documentos técnicos del proyecto', ok: tecnicosSubidos > 0,
      sub: tecnicosSubidos > 0 ? `${tecnicosSubidos} subidos` : null },
    { id: 'dpa',       label: 'DPA aceptado',              ok: dpaFirmado },
    { id: 'contrato',  label: 'Contrato piloto firmado',   ok: contratoFirmado },
  ];
  const hitosOk = hitos.filter(h => h.ok).length;
  const score   = Math.round((hitosOk / hitos.length) * 100);

  // KPIs operacionales
  const totalVivs    = raw.vivs.length;
  const nPropietarios = raw.nProps;
  const cobertura    = totalVivs ? Math.round((nPropietarios / totalVivs) * 100) : null;
  const casosAbiertos = raw.casos.filter(c => !ESTADOS_CERRADOS.includes(c.estado)).length;
  const casosCriticos = raw.casos.filter(c => c.prioridad === 'Crítica' && !ESTADOS_CERRADOS.includes(c.estado)).length;
  const casosCerrados = raw.casos.filter(c => ESTADOS_CERRADOS.includes(c.estado));
  let slaOk = null;
  if (casosCerrados.length > 0) {
    const cumplen = casosCerrados.filter(c => {
      if (!c.created_at || !c.fecha_cierre) return false;
      const dias = (new Date(c.fecha_cierre) - new Date(c.created_at)) / 1000 / 3600 / 24;
      return dias <= SLA_DIAS;
    }).length;
    slaOk = Math.round((cumplen / casosCerrados.length) * 100);
  }

  // Días desde inicio del piloto
  let diasOperando = null;
  if (inm.contrato_fecha_inicio) {
    const inicio = new Date(inm.contrato_fecha_inicio);
    const hoy = new Date();
    if (hoy >= inicio) {
      diasOperando = Math.floor((hoy - inicio) / 1000 / 3600 / 24);
    }
  }

  // Actividad reciente: últimos eventos cronológicos
  const eventos = [];
  if (inm.datos_completados_at) {
    eventos.push({ at: inm.datos_completados_at, txt: 'Cliente completó sus datos legales', icon: '📝' });
  }
  raw.docs.forEach(d => {
    eventos.push({ at: d.subido_at, txt: `Subió ${labelTipoDoc(d.tipo)}`, icon: tipoEsPlanilla(d.tipo) ? '📤' : '📜' });
    if (d.verificado_vera_at) {
      eventos.push({ at: d.verificado_vera_at, txt: `Vera verificó ${labelTipoDoc(d.tipo)}`, icon: '✅' });
    }
    if (d.rechazado_at) {
      eventos.push({ at: d.rechazado_at, txt: `Vera rechazó ${labelTipoDoc(d.tipo)}`, icon: '⚠️' });
    }
  });
  raw.firmas.forEach(f => {
    eventos.push({ at: f.firmado_at, txt: `Firmó ${labelTipoFirma(f.tipo_documento)} (${labelMetodo(f.metodo_firma)})`, icon: '✍️' });
  });
  eventos.sort((a, b) => new Date(b.at) - new Date(a.at));

  // Casos activos (no cerrados), ordenados por created_at descendente.
  // Sprint 15.29: necesario para que el superadmin tenga visibilidad
  // directa de los casos del piloto sin tener que loguear como admin/sup.
  const casosActivos = raw.casos
    .filter(c => !ESTADOS_CERRADOS.includes(c.estado))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  return {
    inm,
    hitos, hitosOk, score,
    kpis: { totalVivs, nPropietarios, cobertura, casosAbiertos, casosCriticos, slaOk, diasOperando },
    eventos: eventos.slice(0, 8),
    casosActivos,
  };
}

function labelTipoDoc(tipo) {
  const map = {
    planilla_proyectos:        'planilla proyectos',
    planilla_propietarios:     'planilla propietarios',
    planilla_personal_roles:   'planilla personal-roles',
    planilla_viviendas:        'planilla viviendas',
    planilla_ejecutivos:       'planilla ejecutivos',
    tecnico_planos_viviendas:  'planos viviendas',
    tecnico_planos_condominio: 'planos condominio',
    tecnico_plan_emergencia:   'plan de emergencia',
    tecnico_eett:              'EETT',
    tecnico_red_gas:           'red de gas',
    tecnico_sala_bombas:       'sala de bombas',
    tecnico_otros:             'documento técnico',
    dpa_firmado:               'DPA firmado',
    contrato_firmado:          'contrato firmado',
    otro:                      'otro documento',
  };
  return map[tipo] || tipo;
}
function tipoEsPlanilla(tipo) {
  return tipo && (tipo.startsWith('planilla_') || tipo.startsWith('tecnico_') || tipo === 'otro');
}
function labelTipoFirma(tipo) {
  const map = { dpa: 'DPA', contrato_piloto: 'contrato piloto', contrato_servicio: 'contrato de servicio' };
  return map[tipo] || tipo;
}
function labelMetodo(m) {
  const map = {
    aceptacion_checkbox:    'aceptación',
    firma_electronica:      'firma electrónica',
    firma_manual_escaneada: 'manual escaneada',
  };
  return map[m] || m;
}

// ──────────────────────────────────────────────────────────────────────────
// Card visual de un piloto
// ──────────────────────────────────────────────────────────────────────────
function PilotoCard({ piloto }) {
  const { inm, hitos, hitosOk, score, kpis, eventos, casosActivos } = piloto;

  function abrirDrawer() {
    window.dispatchEvent(new CustomEvent('vera-open-inm', { detail: { inmId: inm.id } }));
  }

  return (
    <article className="pd-card">
      <header className="pd-card-head">
        <div className="pd-card-head-info">
          <h3>
            <button type="button" className="pd-card-link" onClick={abrirDrawer}>
              {inm.nombre_empresa}
            </button>
          </h3>
          <div className="pd-card-meta">
            {inm.ciudad && <span>{inm.ciudad}</span>}
            {inm.contrato_fecha_inicio && (
              <span>
                {fechaCorta(inm.contrato_fecha_inicio)}
                {inm.contrato_fecha_fin && ' → ' + fechaCorta(inm.contrato_fecha_fin)}
              </span>
            )}
            {inm.contrato_modelo_comercial && (
              <span className="pd-card-pill">{inm.contrato_modelo_comercial}</span>
            )}
          </div>
        </div>
        <div className={`pd-card-score score-${tierFromScore(score)}`}>
          <div className="pd-card-score-value">{score}%</div>
          <div className="pd-card-score-label">{hitosOk}/{hitos.length} hitos</div>
        </div>
      </header>

      <div className="pd-card-body">
        <div className="pd-section">
          <h4>Checklist de onboarding</h4>
          <ul className="pd-checklist">
            {hitos.map(h => (
              <li key={h.id} className={h.ok ? 'ok' : 'pending'}>
                <span className="pd-check-icon">{h.ok ? '✓' : '⏳'}</span>
                <span className="pd-check-label">{h.label}</span>
                {h.sub && <span className="pd-check-sub">· {h.sub}</span>}
              </li>
            ))}
          </ul>
        </div>

        <div className="pd-section">
          <h4>Métricas operacionales</h4>
          <div className="pd-kpis">
            <Kpi icon="🏠" label="Viviendas"    value={kpis.totalVivs} />
            <Kpi icon="👥" label="Propietarios" value={kpis.nPropietarios} />
            {kpis.cobertura !== null && (
              <Kpi icon="📊" label="Cobertura" value={`${kpis.cobertura}%`}
                   tono={kpis.cobertura >= 80 ? 'ok' : kpis.cobertura >= 50 ? 'warn' : 'critico'} />
            )}
            <Kpi icon="📋" label="Casos abiertos" value={kpis.casosAbiertos}
                 tono={kpis.casosAbiertos > 0 ? 'warn' : 'ok'} />
            {kpis.casosCriticos > 0 && (
              <Kpi icon="🔴" label="Críticos" value={kpis.casosCriticos} tono="critico" />
            )}
            {kpis.slaOk !== null && (
              <Kpi icon="⏱" label="SLA" value={`${kpis.slaOk}%`}
                   tono={kpis.slaOk >= 80 ? 'ok' : kpis.slaOk >= 50 ? 'warn' : 'critico'} />
            )}
            {kpis.diasOperando !== null && (
              <Kpi icon="📆" label="Días operando" value={kpis.diasOperando} />
            )}
          </div>
        </div>

        {(casosActivos?.length > 0) && (
          <div className="pd-section">
            <h4>Casos del cliente · activos ({casosActivos.length})</h4>
            <ul className="pd-casos">
              {casosActivos.map(c => <CasoRow key={c.id} caso={c} />)}
            </ul>
          </div>
        )}

        {eventos.length > 0 && (
          <div className="pd-section">
            <h4>Actividad reciente</h4>
            <ul className="pd-eventos">
              {eventos.map((e, i) => (
                <li key={i}>
                  <span className="pd-evento-icon">{e.icon}</span>
                  <span className="pd-evento-txt">{e.txt}</span>
                  <span className="pd-evento-fecha">{fechaRelativa(e.at)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </article>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Fila de caso activo del piloto (sprint 15.29).
// Click → toggle expansión inline con descripción + asignación + SLA.
// El superadmin no puede navegar a /admin/<id-caso> (canonicalización de
// rutas por rol), así que mostramos el detalle inline acá mismo.
// ──────────────────────────────────────────────────────────────────────────
function CasoRow({ caso }) {
  const [abierto, setAbierto] = useState(false);

  const slaInfo = (() => {
    if (!caso.sla_fecha_limite) return null;
    const limite = new Date(caso.sla_fecha_limite + 'T00:00:00');
    const hoy = new Date();
    const diasRest = Math.ceil((limite - hoy) / 86400000);
    if (diasRest < 0)  return { txt: `Vencido hace ${-diasRest}d`, tono: 'critico' };
    if (diasRest <= 2) return { txt: `Vence en ${diasRest}d`, tono: 'warn' };
    return { txt: `Vence en ${diasRest}d`, tono: 'ok' };
  })();

  const prioridadTono = caso.prioridad === 'Crítica' ? 'critico'
    : caso.prioridad === 'Alta' ? 'warn'
    : caso.prioridad === 'Baja' ? 'muted' : 'ok';

  const diasDesdeAlta = caso.created_at
    ? Math.floor((Date.now() - new Date(caso.created_at).getTime()) / 86400000)
    : null;

  return (
    <li className={`pd-caso${abierto ? ' abierto' : ''}`}>
      <button type="button" className="pd-caso-row" onClick={() => setAbierto(v => !v)}>
        <span className="pd-caso-folio">{caso.folio || '—'}</span>
        <span className="pd-caso-estado">{caso.estado}</span>
        <span className={`pd-caso-prio tono-${prioridadTono}`}>{caso.prioridad}</span>
        <span className="pd-caso-propietario">
          {caso.propietario?.nombre_completo || '—'}
          {caso.vivienda?.codigo_vivienda && (
            <span className="pd-caso-vivienda"> · {caso.vivienda.codigo_vivienda}</span>
          )}
        </span>
        {slaInfo && <span className={`pd-caso-sla tono-${slaInfo.tono}`}>{slaInfo.txt}</span>}
        <span className="pd-caso-toggle">{abierto ? '▲' : '▼'}</span>
      </button>
      {abierto && (
        <div className="pd-caso-detalle">
          {caso.descripcion_problema && (
            <p className="pd-caso-desc">{caso.descripcion_problema}</p>
          )}
          <dl className="pd-caso-meta">
            {caso.especialidad && (
              <><dt>Especialidad</dt><dd>{caso.especialidad}{caso.partida ? ` · ${caso.partida}` : ''}</dd></>
            )}
            {caso.supervisor?.nombre && (
              <><dt>Supervisor</dt><dd>{caso.supervisor.nombre}</dd></>
            )}
            {caso.ot_numero && (
              <><dt>OT</dt><dd>{caso.ot_numero}</dd></>
            )}
            {caso.fecha_visita_tecnica && (
              <><dt>Visita técnica</dt><dd>{fechaCorta(caso.fecha_visita_tecnica)}</dd></>
            )}
            {caso.created_at && (
              <><dt>Reportado</dt><dd>{fechaCorta(caso.created_at)} · {diasDesdeAlta}d atrás</dd></>
            )}
          </dl>
        </div>
      )}
    </li>
  );
}

function Kpi({ icon, label, value, tono }) {
  return (
    <div className={`pd-kpi${tono ? ' tono-' + tono : ''}`}>
      <span className="pd-kpi-icon">{icon}</span>
      <span className="pd-kpi-value">{value}</span>
      <span className="pd-kpi-label">{label}</span>
    </div>
  );
}

function tierFromScore(score) {
  if (score >= 85) return 'ok';
  if (score >= 50) return 'warn';
  return 'critico';
}

function fechaCorta(iso) {
  return new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
}
function fechaRelativa(iso) {
  const ahora = new Date();
  const t = new Date(iso);
  const diffMs = ahora - t;
  const horas = Math.floor(diffMs / 1000 / 3600);
  if (horas < 1) return 'hace minutos';
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  if (dias < 30) return `hace ${dias} día${dias === 1 ? '' : 's'}`;
  return t.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' });
}
