import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { formatRUT, rutEsValido } from '../../lib/rut';
import { capitalizarNombre } from '../../lib/nombre';
import InfoTip from '../shared/InfoTip';
import './SuperadminOnboarding.css';

// Wizard de onboarding de nueva inmobiliaria. Sprint 13.13 / C1.A.
// Pasos 1, 2, 3 + 6 (resumen). Pasos 4 (CSV propietarios) y 5 (supervisor)
// se suman en C1.B.
//
// Estrategia: cada paso commitea a BD inmediatamente. Si falla un paso
// posterior, los anteriores quedan creados — mejor que rollback total
// porque permite retomar manualmente sin perder lo hecho.

const RX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// formatRUT y rutEsValido viven en src/lib/rut.js (compartidos con
// AdminPropietarios, ClienteLogin, etc.). El RUT se auto-formatea con
// separadores de miles a medida que el usuario tipea.

// Validación teléfono: extrae solo dígitos y exige al menos 8.
// Ejs válidos: '+56 9 1234 5678', '912345678', '+56221234567'.
function telSoloDigitos(s) { return (s || '').replace(/\D/g, ''); }
function telEsValido(s) {
  return telSoloDigitos(s).length >= 8;
}

// Rebrand C1.B: el wizard ahora soporta tanto inmobiliarias como
// constructoras (mismos campos, pero el copy decía "inmobiliaria"
// por todos lados). Cambiamos el labeling visible a "cliente"
// genérico. La tabla en BD sigue llamándose `inmobiliarias` por
// compatibilidad — solo el copy es agnóstico al rubro.
// Además el wizard solo crea UN admin por cliente (el dueño de la
// cuenta), así que dejamos "Admin" sin el "Primer" que insinuaba
// que después vendrían más.
// Nota: en el sprint anterior los pasos 3 (Primer proyecto) y 4 (Propietarios
// CSV) eran independientes. Ahora se unificaron en "Proyectos" — el user
// puede crear proyectos a mano y/o subir el CSV completo con viviendas
// + propietarios desde el mismo paso. Esto reduce la fricción y refleja
// mejor el flujo real: cargar el proyecto completo es una sola acción
// conceptual aunque toque 2 tablas.
// Sprint 15.28: simplificación del wizard.
// Antes tenía 5 pasos (Cliente / Admin / Proyectos / Supervisores / Resumen)
// pero pasos 2-4 quedaron redundantes con el flujo del portal del cliente
// (Sprint 15.5-15.7) donde el cliente sube sus datos legales, firma 4
// acuerdos, sube planillas (proyectos/propietarios/personal-roles) que el
// superadmin importa después desde el drawer.
// Acá solo necesitamos crear la cuenta mínima + enviar materiales con token.
// El admin sale del CSV de personal-roles, los proyectos de plantilla_proyectos,
// los supervisores también del CSV.
const PASOS = [
  { id: 1, titulo: 'Cliente',         obligatorio: true, desc: 'Datos mínimos + plan' },
  { id: 2, titulo: 'Resumen y envío', obligatorio: true, desc: 'Crear cuenta y enviar materiales con token' },
];

// PLANES y ESTADOS_CUENTA tienen que matchear EXACTO los CHECK constraints
// de la tabla inmobiliarias (sino el INSERT explota con violación de check):
//   plan          = ANY (ARRAY['Starter', 'Pro', 'Enterprise'])
//   estado_cuenta = ANY (ARRAY['Activa', 'Trial', 'Suspendida', 'Churned'])
// Bugfix B3.5: el wizard tenía 'Trial' en PLANES (es valor de estado) y
// 'Premium' (no existe en BD) → INSERT fallaba con
// "violates check constraint inmobiliarias_plan_check".
const PLANES         = ['Starter', 'Pro', 'Enterprise'];
const ESTADOS_CUENTA = ['Trial', 'Activa', 'Suspendida', 'Churned'];

// Sprint 15.28: removidas ESPECIALIDADES y parseCSV — solo se usaban en los
// pasos 2-4 del wizard que se eliminaron (admin/proyectos/supervisores ahora
// se importan del CSV del cliente desde el drawer del piloto).

const FORM_VACIO = {
  inmobiliaria: {
    nombre_empresa: '',
    rut_empresa:    '',
    email_contacto: '',
    telefono:       '',
    direccion:      '',
    ciudad:         '',
    comuna:         '',
    region:         '',
    sitio_web:      '',
    // Datos legales (Sprint 15.1) — necesarios para generar DPA y contrato
    rep_legal_nombre:  '',
    rep_legal_rut:     '',
    rep_legal_cargo:   '',
    rep_legal_email:   '',
    contacto_privacidad_email: '',
    // Datos del contrato/piloto (Sprint 15.1)
    contrato_tipo:               'piloto',  // 'piloto' | 'produccion' | 'pago_por_uso'
    contrato_fecha_inicio:       '',
    contrato_fecha_fin:          '',
    contrato_modelo_comercial:   'gratuito', // 'gratuito' | 'usd_por_unidad' | 'setup_y_mensual' | 'fee_marketplace'
    contrato_monto_clp:          '',
    contrato_monto_unidad_clp:   '',
    contrato_observaciones:      '',
    // Default sensato para nueva cuenta: plan Starter (más bajo) en estado
    // Trial (período de prueba). El superadmin puede subirlo después.
    plan:           'Starter',
    estado_cuenta:  'Trial',
  },
  // Sprint 15.28: removidos FORM_VACIO.admin/proyecto/supervisor — esos
  // formularios vivían en los pasos 2-4 ya eliminados. Lo que necesitamos
  // para el piloto sale del CSV del cliente que se importa desde el drawer.
};

export default function SuperadminOnboarding({ onSalir, continuarInmobiliariaId }) {
  const [paso,  setPaso]  = useState(1);
  const [form,  setForm]  = useState(FORM_VACIO);
  // Sprint 15.28: resultado simplificado al wizard de 2 pasos. Solo guarda
  // el id de la inmobiliaria + ack del envío de materiales. Lo demás
  // (admin/proyectos/supervisores) se crea desde el drawer del cliente.
  const [resultado, setResultado] = useState({
    inmobiliaria_id:        null,
    materiales_enviado_at:  null,
    materiales_portal_url:  null,
  });
  const [saving, setSaving] = useState(false);
  const [err,    setErr]    = useState(null);
  // Flash de confirmación cuando el user usa 'Guardar' (sin avanzar): un
  // mensaje breve que aparece y desaparece solo. Le da feedback de que el
  // commit a BD fue exitoso pese a no cambiar de paso.
  const [savedFlash, setSavedFlash] = useState(null);
  function flashGuardado(msg = '✓ Guardado') {
    setSavedFlash(msg);
    setTimeout(() => setSavedFlash(null), 2400);
  }

  // Sprint 15.28: removidos csvText/csvParse/csvFileName/tabPaso3 — eran del
  // paso 3 (Proyectos + carga masiva CSV) que se eliminó. El cliente ahora
  // sube las planillas desde su portal y el superadmin las importa desde
  // el drawer (ImportarPlanillaModal).

  function reset() {
    setPaso(1);
    setForm(FORM_VACIO);
    setResultado({
      inmobiliaria_id: null, admin_id: null,
      admin_invite_sent: false, admin_magic_link: null, admin_invite_until: null,
      proyecto_id: null,
      viviendas_creadas: 0, propietarios_creados: 0,
      supervisor_id: null,
      supervisor_invite_sent: false, supervisor_magic_link: null, supervisor_invite_until: null,
      supervisores: [],
    });
    setErr(null);
    setCsvText(''); setCsvParse(null); setCsvFileName('');
  }

  // ── Modo "continuar onboarding" ─────────────────────────────────────
  // Si recibimos un continuarInmobiliariaId, cargamos esa inmob y detectamos
  // qué pasos ya están completados (admin, proyecto, propietarios, supervisor)
  // para arrancar al usuario en el primer paso pendiente. Si todo está, va
  // directo al resumen.
  const [cargandoContinuar, setCargandoContinuar] = useState(!!continuarInmobiliariaId);
  useEffect(() => {
    if (!continuarInmobiliariaId) return;
    let cancelado = false;
    (async () => {
      setCargandoContinuar(true); setErr(null);
      try {
        // 1. Cargar la inmobiliaria + sus relaciones para decidir el paso.
        // Traemos TODOS los proyectos de la inmob (no solo el primero) para
        // poder mostrarlos en la lista del paso 3 cuando se retoma.
        const [inmRes, ejecRes, proyRes] = await Promise.all([
          supabase.from('inmobiliarias').select('*').eq('id', continuarInmobiliariaId).single(),
          // Traemos también nombre/email/especialidad para precargar la lista
          // de supervisores existentes en el paso 4.
          supabase.from('ejecutivos').select('id, rol, nombre, email, especialidad')
            .eq('inmobiliaria_id', continuarInmobiliariaId),
          supabase.from('proyectos').select('id, nombre, comuna, region')
            .eq('inmobiliaria_id', continuarInmobiliariaId).order('created_at', { ascending: true }),
        ]);
        if (cancelado) return;
        if (inmRes.error) throw inmRes.error;
        const inm        = inmRes.data;
        const ejec       = ejecRes.data || [];
        const proyectos  = proyRes.data || [];
        const supervisoresExistentes = ejec
          .filter(e => e.rol === 'supervisor')
          .map(e => ({
            id:           e.id,
            nombre:       e.nombre || '',
            email:        e.email  || '',
            especialidad: e.especialidad || 'General',
            invite_sent:  false,    // ya existían antes — no hay link nuevo que mostrar
            magic_link:   null,
            invite_until: null,
            preexistente: true,     // marcador: NO se creó en este wizard
          }));
        // Tomamos el primer admin como "el admin" (solo hay uno por cliente).
        const adminExistente = ejec.find(e => e.rol === 'admin') || null;
        const tieneAdmin      = !!adminExistente;
        const tieneSupervisor = supervisoresExistentes.length > 0;
        const tieneProyecto   = proyectos.length > 0;

        let tienePropietarios = false;
        if (tieneProyecto) {
          const { count } = await supabase.from('viviendas').select('id', { count: 'exact', head: true })
            .eq('inmobiliaria_id', continuarInmobiliariaId);
          tienePropietarios = (count || 0) > 0;
        }

        // 2. Precargar el form con los datos de la inmob (para que aparezcan
        //    en el resumen y por si el user vuelve atrás). El form de proyecto
        //    queda vacío (listo para crear uno más); los ya creados viven en
        //    resultado.proyectos.
        setForm(f => ({
          ...f,
          inmobiliaria: {
            nombre_empresa: inm.nombre_empresa || '',
            rut_empresa:    inm.rut_empresa    || '',
            email_contacto: inm.email_contacto || '',
            telefono:       inm.telefono       || '',
            direccion:      inm.direccion      || '',
            ciudad:         inm.ciudad         || '',
            comuna:         inm.comuna         || '',
            region:         inm.region         || '',
            sitio_web:      inm.sitio_web      || '',
            rep_legal_nombre: inm.rep_legal_nombre || '',
            rep_legal_rut:    inm.rep_legal_rut    || '',
            rep_legal_cargo:  inm.rep_legal_cargo  || '',
            rep_legal_email:  inm.rep_legal_email  || '',
            contacto_privacidad_email: inm.contacto_privacidad_email || '',
            contrato_tipo:               inm.contrato_tipo               || 'piloto',
            contrato_fecha_inicio:       inm.contrato_fecha_inicio       || '',
            contrato_fecha_fin:          inm.contrato_fecha_fin          || '',
            contrato_modelo_comercial:   inm.contrato_modelo_comercial   || 'gratuito',
            contrato_monto_clp:          inm.contrato_monto_clp          || '',
            contrato_monto_unidad_clp:   inm.contrato_monto_unidad_clp   || '',
            contrato_observaciones:      inm.contrato_observaciones      || '',
            plan:           inm.plan           || 'Starter',
            estado_cuenta:  inm.estado_cuenta  || 'Trial',
          },
          // Precargamos también el admin existente para que aparezca en el
          // resumen aunque el user no pase por el paso 2.
          admin: adminExistente
            ? { nombre: adminExistente.nombre || '', email: adminExistente.email || '' }
            : f.admin,
          // Proyecto form vacío — los ya creados se ven en resultado.proyectos
          proyecto: { nombre: '', comuna: '', region: '', fecha_recepcion_municipal: '' },
        }));
        setResultado(r => ({
          ...r,
          inmobiliaria_id: inm.id,
          // Si el admin ya existía, marcamos el id pero NO el invite_sent
          // (no se acaba de mandar; quedó del onboarding original).
          admin_id:        adminExistente?.id || r.admin_id,
          admin_preexistente: !!adminExistente && !r.admin_invite_sent && !r.admin_magic_link,
          proyectos:       proyectos,
          // El proyecto "actual" para CSV: si hay solo 1, ese; si hay varios,
          // el último (el user puede cambiarlo desde el dropdown del paso 3).
          proyecto_id:     proyectos[proyectos.length - 1]?.id || null,
          supervisores:    supervisoresExistentes,
          supervisor_id:   supervisoresExistentes[supervisoresExistentes.length - 1]?.id || null,
        }));

        // 3. Decidir el primer paso pendiente. Pasos:
        //   1: Cliente · 2: Admin · 3: Proyectos (incluye CSV) · 4: Supervisor · 5: Resumen
        // Sin proyecto o sin viviendas → paso 3 (mismo paso, distinta sub-acción).
        let pasoInicial = 5;  // todo listo → resumen
        if (!tieneAdmin)                          pasoInicial = 2;
        else if (!tieneProyecto || !tienePropietarios) pasoInicial = 3;
        else if (!tieneSupervisor)                pasoInicial = 4;
        if (cancelado) return;
        setPaso(pasoInicial);
      } catch (e) {
        if (!cancelado) setErr(`No se pudo cargar la inmobiliaria para continuar: ${e.message}`);
      } finally {
        if (!cancelado) setCargandoContinuar(false);
      }
    })();
    return () => { cancelado = true; };
  }, [continuarInmobiliariaId]);

  // ── PASO 1: crear cliente (inmobiliaria o constructora) ───────────
  // El flag `soloGuardar` significa "guardar y quedarse en el paso" (no
  // avanzar al siguiente). Útil cuando el superadmin quiere persistir el
  // progreso parcial antes de seguir editando. Para salir del wizard, el
  // user navega desde la sidebar (los datos ya están guardados en BD).
  async function crearInmobiliaria({ soloGuardar = false } = {}) {
    setSaving(true); setErr(null);
    try {
      const i = form.inmobiliaria;
      // Sprint 15.28: validación mínima alineada al copy "solo nombre tentativo
      // + email del contacto". El resto (RUT, dirección, datos legales) los
      // completa el cliente desde su portal con su token. Si el superadmin
      // los carga acá igual, mejor — pero no son bloqueantes.
      if (!i.nombre_empresa.trim()) throw new Error('El nombre de la empresa es obligatorio');
      if (!i.email_contacto.trim()) throw new Error('El email de contacto es obligatorio');
      if (!RX_EMAIL.test(i.email_contacto.trim())) throw new Error('El email de contacto no parece válido');
      // Validaciones blandas: si pasan datos, deben ser válidos. Pero pueden venir vacíos.
      if (i.rut_empresa?.trim() && !rutEsValido(i.rut_empresa)) {
        throw new Error('El RUT no parece válido (formato esperado: 12.345.678-9 o 76.123.456-K)');
      }
      if (i.telefono?.trim() && !telEsValido(i.telefono)) {
        throw new Error('El teléfono debe tener al menos 8 dígitos (ej: +56 9 1234 5678)');
      }

      // Datos legales y contrato (Sprint 15.1) — opcionales en el wizard
      // pero necesarios para que el portal de materiales y el DPA del cliente
      // se rellenen automáticamente.
      const insertPayload = {
        nombre_empresa: i.nombre_empresa.trim(),
        rut_empresa:    i.rut_empresa?.trim() || null,
        email_contacto: i.email_contacto.trim().toLowerCase(),
        telefono:       i.telefono?.trim() || null,
        direccion:      i.direccion?.trim() || null,
        ciudad:         i.ciudad?.trim() || null,
        plan:           i.plan,
        estado_cuenta:  i.estado_cuenta,
        activo:         true,
        // Legales / contrato (todos opcionales, la BD los acepta como NULL)
        comuna:         i.comuna?.trim() || null,
        region:         i.region?.trim() || null,
        sitio_web:      i.sitio_web?.trim() || null,
        rep_legal_nombre: i.rep_legal_nombre?.trim() || null,
        rep_legal_rut:    i.rep_legal_rut?.trim() || null,
        rep_legal_cargo:  i.rep_legal_cargo?.trim() || null,
        rep_legal_email:  i.rep_legal_email?.trim().toLowerCase() || null,
        contacto_privacidad_email: i.contacto_privacidad_email?.trim().toLowerCase() || null,
        contrato_tipo:               i.contrato_tipo || null,
        contrato_fecha_inicio:       i.contrato_fecha_inicio || null,
        contrato_fecha_fin:          i.contrato_fecha_fin || null,
        contrato_modelo_comercial:   i.contrato_modelo_comercial || null,
        contrato_monto_clp:          i.contrato_monto_clp ? Number(i.contrato_monto_clp) : null,
        contrato_monto_unidad_clp:   i.contrato_monto_unidad_clp ? Number(i.contrato_monto_unidad_clp) : null,
        contrato_observaciones:      i.contrato_observaciones?.trim() || null,
      };
      const { data, error } = await supabase
        .from('inmobiliarias')
        .insert(insertPayload)
        .select('id')
        .single();
      if (error) throw error;

      setResultado(r => ({ ...r, inmobiliaria_id: data.id }));
      if (soloGuardar) { flashGuardado(); return; }
      setPaso(2);
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }


  // Sprint 15.28: resumen simplificado al wizard de 2 pasos. Solo lleva los
  // datos de la inmobiliaria (paso 1) + el link al portal del cliente para
  // que el superadmin pueda forwardearlo. El admin / proyectos / supervisores
  // se importan después desde el drawer del piloto cuando el cliente sube
  // sus planillas.
  function copiarResumen() {
    const i = form.inmobiliaria;
    const portalUrl = resultado?.materiales_portal_url || 'https://ia-vera.com';
    const lineas = [
      `🏢 Cliente: ${i.nombre_empresa}`,
      `   RUT empresa:   ${i.rut_empresa || '(pendiente — completa el cliente desde el portal)'}`,
      `   Email contacto: ${i.email_contacto}`,
      `   Plan: ${i.plan} · Estado: ${i.estado_cuenta}`,
      ``,
      `📨 Materiales enviados al cliente:`,
      `   Portal: ${portalUrl}`,
      ``,
      `Próximos pasos:`,
      `   1. El cliente completa datos legales + firma 4 acuerdos desde el portal`,
      `   2. El cliente sube planillas (proyectos / propietarios / personal-roles)`,
      `   3. Tú revisas e importas desde /superadmin → drawer del cliente`,
      `   4. Mandás magic links al equipo desde el drawer (sección "Equipo del cliente")`,
    ];
    navigator.clipboard.writeText(lineas.join('\n'));
  }

  // mailto: de respaldo si Resend está caído. El cuerpo lleva el link al
  // portal del cliente para que el contacto pueda arrancar el onboarding.
  function mailtoBienvenida() {
    const i = form.inmobiliaria;
    const portalUrl = resultado?.materiales_portal_url || 'https://ia-vera.com';
    const subject = `Bienvenido a Vera · ${i.nombre_empresa}`;
    const cuerpo = [
      `Hola,`,
      ``,
      `Creamos la cuenta de Vera para ${i.nombre_empresa}.`,
      ``,
      `Entra al portal del cliente y completa los datos en los próximos 60 días:`,
      ``,
      portalUrl,
      ``,
      `Desde ahí podrás cargar tus datos legales, firmar los acuerdos del piloto y subir las planillas iniciales (proyectos, propietarios, equipo).`,
      ``,
      `Cualquier duda, responde este email.`,
      ``,
      `— El equipo de Vera`,
    ].join('\n');
    return `mailto:${encodeURIComponent(i.email_contacto)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(cuerpo)}`;
  }

  // ── Render ─────────────────────────────────────────────────────────
  // Loading state mientras detectamos qué pasos completar (modo continuar).
  if (cargandoContinuar) {
    return (
      <div className="ob-root">
        <div className="ob-card" style={{ textAlign: 'center', padding: 40 }}>
          <div style={{ fontSize: 24, marginBottom: 8 }}>⏳</div>
          <div style={{ fontSize: 14, color: 'var(--text-soft, #5f5e5a)' }}>
            Cargando datos del cliente para continuar onboarding…
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ob-root">
      {/* Indicador de progreso prominente */}
      <div className="ob-progreso">
        {continuarInmobiliariaId
          ? <>📌 Continuando onboarding · Paso <strong>{paso}</strong> de {PASOS.length} · {PASOS.find(p => p.id === paso)?.titulo}</>
          : <>Paso <strong>{paso}</strong> de {PASOS.length} · {PASOS.find(p => p.id === paso)?.titulo}</>}
      </div>

      {/* Stepper */}
      <div className="ob-stepper">
        {PASOS.map(p => (
          <div
            key={p.id}
            className={`ob-step${paso === p.id ? ' active' : ''}${paso > p.id ? ' done' : ''}`}
          >
            <div className="ob-step-num">{paso > p.id ? '✓' : p.id}</div>
            <div className="ob-step-info">
              <div className="ob-step-titulo">{p.titulo}</div>
              <div className="ob-step-desc">{p.desc}</div>
            </div>
          </div>
        ))}
      </div>

      {err && <div className="ob-error">⚠ {err}</div>}

      {/* Flash temporal de '✓ Guardado' después de un soloGuardar exitoso */}
      {savedFlash && (
        <div
          style={{
            background: 'rgba(34, 197, 94, 0.12)',
            border: '0.5px solid rgba(34, 197, 94, 0.4)',
            color: 'var(--sev-ok)',
            padding: '8px 14px',
            borderRadius: 8,
            margin: '12px 0',
            fontSize: 13,
            fontWeight: 500,
            transition: 'opacity 0.4s ease',
          }}
          role="status"
        >
          {savedFlash}
        </div>
      )}

      {/* PASO 1 — Cliente (inmobiliaria o constructora) */}
      {paso === 1 && (
        <div className="ob-card">
          <h2 className="ob-titulo">🏢 Datos del cliente</h2>
          <p className="ob-sub">
            Información que verá el cliente al loguearse y que aparece en sus comunicaciones.
          </p>
          <div style={{
            background: 'var(--vera-orange-100, rgba(255,100,40,0.10))',
            border: '0.5px solid var(--vera-orange)',
            padding: '10px 14px', borderRadius: 8, margin: '10px 0 16px',
            fontSize: 12.5, lineHeight: 1.55, color: 'var(--text-soft)',
          }}>
            <strong style={{ color: 'var(--vera-orange)' }}>💡 Nuevo flujo (Sprint 15.6):</strong> solo
            necesitas <strong>nombre tentativo + email del contacto</strong>. Los <strong>datos legales,
            representante y contrato</strong> los completa el cliente desde el formulario al que accede
            cuando le envíes los materiales. No los llenes aquí salvo que ya los tengas confirmados.
          </div>
          <div className="ob-grid">
            <Field label="Nombre empresa *" value={form.inmobiliaria.nombre_empresa}
              onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, nombre_empresa: capitalizarNombre(v) } }))}
              placeholder="Inmobiliaria o Constructora XYZ S.A." autoFocus
            />
            <Field label="RUT empresa *" value={form.inmobiliaria.rut_empresa}
              onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, rut_empresa: formatRUT(v) } }))}
              placeholder="76.123.456-7"
              hint="Escribe los dígitos — los puntos y el guión se agregan solos."
            />
            <Field label="Email de contacto *" type="email" value={form.inmobiliaria.email_contacto}
              onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, email_contacto: v } }))}
              placeholder="contacto@empresa.cl"
            />
            <Field label="Teléfono *" type="tel" value={form.inmobiliaria.telefono}
              onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, telefono: v } }))}
              placeholder="+56 2 1234 5678"
              hint="Mínimo 8 dígitos"
            />
            <Field label="Dirección *" value={form.inmobiliaria.direccion}
              onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, direccion: v } }))}
              placeholder="Av. Apoquindo 1234"
            />
            <Field label="Ciudad *" value={form.inmobiliaria.ciudad}
              onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, ciudad: v } }))}
              placeholder="Santiago"
            />
            <Select label="Plan *" value={form.inmobiliaria.plan} options={PLANES}
              onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, plan: v } }))}
            />
            <Select
              label={<>Estado de cuenta * <InfoTip term="trial" extra="Activa = pagando. Suspendida = pausada por mora. Churned = cliente que se fue." /></>}
              value={form.inmobiliaria.estado_cuenta}
              options={ESTADOS_CUENTA}
              onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, estado_cuenta: v } }))}
            />
          </div>

          {/* ── Datos legales (Sprint 15.1, opcional desde Sprint 15.6) ── */}
          <details className="ob-section" style={{ marginTop: 22 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 700, color: 'var(--text-strong)', fontSize: 14 }}>
              📜 Datos legales y representante <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>· opcional · normalmente lo completa el cliente</span>
            </summary>
            <p className="ob-sub" style={{ marginTop: 10 }}>
              <strong>Recomendado dejarlos en blanco.</strong> El cliente los completa él mismo desde el
              formulario que le llega con los materiales. Solo llénalos aquí si ya los tienes confirmados
              y quieres ahorrarle ese paso.
            </p>
            <div className="ob-grid">
              <Field label="Comuna" value={form.inmobiliaria.comuna}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, comuna: v } }))}
                placeholder="Las Condes"
              />
              <Field label="Región" value={form.inmobiliaria.region}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, region: v } }))}
                placeholder="Región Metropolitana"
              />
              <Field label="Sitio web" value={form.inmobiliaria.sitio_web}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, sitio_web: v } }))}
                placeholder="https://empresa.cl"
              />
              <Field label="Email contacto privacidad" type="email" value={form.inmobiliaria.contacto_privacidad_email}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, contacto_privacidad_email: v } }))}
                placeholder="privacidad@empresa.cl"
                hint="Para el DPA y notificaciones de brechas. Si no, usamos el email de contacto."
              />
              <Field label="Nombre representante legal" value={form.inmobiliaria.rep_legal_nombre}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, rep_legal_nombre: capitalizarNombre(v) } }))}
                placeholder="Juan Pérez González"
              />
              <Field label="RUT representante legal" value={form.inmobiliaria.rep_legal_rut}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, rep_legal_rut: formatRUT(v) } }))}
                placeholder="12.345.678-9"
              />
              <Field label="Cargo del representante" value={form.inmobiliaria.rep_legal_cargo}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, rep_legal_cargo: v } }))}
                placeholder="Gerente General"
              />
              <Field label="Email del representante" type="email" value={form.inmobiliaria.rep_legal_email}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, rep_legal_email: v } }))}
                placeholder="gerente@empresa.cl"
              />
            </div>
          </details>

          {/* ── Datos del contrato/piloto (Sprint 15.1) ── */}
          <details className="ob-section" style={{ marginTop: 16 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 700, color: 'var(--text-strong)', fontSize: 14 }}>
              📄 Datos del contrato o piloto <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>· tipo de cuenta, modelo comercial, fechas · tu decisión</span>
            </summary>
            <p className="ob-sub" style={{ marginTop: 10 }}>
              Estos datos los defines <strong>tú como superadmin</strong> según el acuerdo
              comercial con el cliente — no se los pedimos a él. Si es un piloto, marca "Piloto" + fecha de inicio.
            </p>
            <div className="ob-grid">
              <Select label="Tipo de cuenta"
                value={form.inmobiliaria.contrato_tipo}
                options={[
                  { value: 'piloto', label: 'Piloto · Período de prueba con scope acotado' },
                  { value: 'produccion', label: 'Producción · Cuenta normal' },
                  { value: 'pago_por_uso', label: 'Pago por uso · Sin contrato fijo' },
                ]}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, contrato_tipo: v } }))}
              />
              <Select label="Modelo comercial"
                value={form.inmobiliaria.contrato_modelo_comercial}
                options={[
                  { value: 'gratuito', label: 'Gratuito · Sin facturación' },
                  { value: 'usd_por_unidad', label: 'USD por unidad/mes' },
                  { value: 'setup_y_mensual', label: 'Setup fee + mensualidad' },
                  { value: 'fee_marketplace', label: 'Solo fee del marketplace' },
                ]}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, contrato_modelo_comercial: v } }))}
              />
              <Field label="Fecha inicio" type="date"
                value={form.inmobiliaria.contrato_fecha_inicio}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, contrato_fecha_inicio: v } }))}
              />
              <Field label="Fecha fin (opcional)" type="date"
                value={form.inmobiliaria.contrato_fecha_fin}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, contrato_fecha_fin: v } }))}
                hint="Para pilotos con duración limitada"
              />
              <Field label="Monto base CLP (opcional)" type="number"
                value={form.inmobiliaria.contrato_monto_clp}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, contrato_monto_clp: v } }))}
                placeholder="0"
                hint="Setup fee o monto fijo mensual"
              />
              <Field label="Monto por unidad CLP (opcional)" type="number"
                value={form.inmobiliaria.contrato_monto_unidad_clp}
                onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, contrato_monto_unidad_clp: v } }))}
                placeholder="0"
                hint="Si el modelo es por unidad/vivienda"
              />
            </div>
            <Field label="Observaciones del contrato (opcional)"
              value={form.inmobiliaria.contrato_observaciones}
              onChange={v => setForm(f => ({ ...f, inmobiliaria: { ...f.inmobiliaria, contrato_observaciones: v } }))}
              placeholder="Cláusulas especiales, exclusividad, scope acotado del piloto, etc."
              multiline
            />
          </details>

          <div className="ob-actions">
            {onSalir && (
              <button
                type="button"
                className="ob-btn-secondary"
                onClick={() => crearInmobiliaria({ soloGuardar: true })}
                disabled={
                  saving
                  || !form.inmobiliaria.nombre_empresa.trim()
                  || !rutEsValido(form.inmobiliaria.rut_empresa)
                  || !RX_EMAIL.test(form.inmobiliaria.email_contacto.trim())
                  || !telEsValido(form.inmobiliaria.telefono)
                  || !form.inmobiliaria.direccion.trim()
                  || !form.inmobiliaria.ciudad.trim()
                }
                title="Guarda los datos del cliente. Te quedas en este paso — puedes seguir al siguiente cuando quieras."
              >
                💾 Guardar
              </button>
            )}
            <button
              type="button"
              className="ob-btn-primary"
              onClick={() => crearInmobiliaria()}
              disabled={
                saving
                || !form.inmobiliaria.nombre_empresa.trim()
                || !rutEsValido(form.inmobiliaria.rut_empresa)
                || !RX_EMAIL.test(form.inmobiliaria.email_contacto.trim())
                || !telEsValido(form.inmobiliaria.telefono)
                || !form.inmobiliaria.direccion.trim()
                || !form.inmobiliaria.ciudad.trim()
              }
            >
              {saving ? 'Creando…' : 'Crear cliente · Siguiente →'}
            </button>
          </div>
        </div>
      )}


      {/* PASO 2 — Resumen */}
      {paso === 2 && (
        <div className="ob-card">
          <h2 className="ob-titulo">✅ Listo · Cuenta creada</h2>
          <p className="ob-sub">
            Ahora el cliente debe entrar a su portal para completar datos legales, firmar los 4 acuerdos del piloto
            y subir las planillas iniciales (proyectos, propietarios, equipo).
            Después tú apruebas e importas desde el drawer del cliente.
          </p>

          <div className="ob-resumen">
            <div className="ob-row">
              <span className="ob-key">🏢 Cliente</span>
              <span className="ob-val">{form.inmobiliaria.nombre_empresa}</span>
            </div>
            <div className="ob-row">
              <span className="ob-key">Email contacto</span>
              <span className="ob-val">{form.inmobiliaria.email_contacto}</span>
            </div>
            <div className="ob-row">
              <span className="ob-key">Plan</span>
              <span className="ob-val">{form.inmobiliaria.plan} · {form.inmobiliaria.estado_cuenta}</span>
            </div>
            <hr className="ob-hr" />
            <div className="ob-row">
              <span className="ob-key">📨 Materiales</span>
              <span className="ob-val">
                {resultado?.materiales_enviado_at
                  ? <>✓ Email enviado al cliente con link al portal</>
                  : <>⏳ Pendiente — envialos desde el drawer del cliente</>}
              </span>
            </div>
            <div className="ob-row">
              <span className="ob-key">Próximo paso</span>
              <span className="ob-val">
                <a href="/superadmin" rel="noopener">Ir a Clientes → drawer del nuevo cliente</a>
              </span>
            </div>
          </div>

          <div className="ob-actions">
            <a
              href={mailtoBienvenida()}
              className="ob-btn-secondary"
              style={{ textDecoration: 'none', display: 'inline-block' }}
            >
              📧 Forward email al cliente
            </a>
            <button type="button" className="ob-btn-secondary" onClick={copiarResumen}>📋 Copiar resumen</button>
            <button type="button" className="ob-btn-primary" onClick={reset}>+ Crear otro cliente</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Helpers de UI ────────────────────────────────────────────────────────
function Field({ label, type = 'text', value, onChange, placeholder, hint, autoFocus, multiline }) {
  return (
    <label className="ob-field">
      <span className="ob-field-label">{label}</span>
      {multiline ? (
        <textarea
          value={value || ''}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          rows={3}
          style={{ resize: 'vertical', minHeight: 60, fontFamily: 'inherit', padding: '8px 10px' }}
        />
      ) : (
        <input type={type} value={value || ''} onChange={e => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} />
      )}
      {hint && <span className="ob-field-hint">{hint}</span>}
    </label>
  );
}

function Select({ label, value, options, onChange }) {
  // options puede ser: ['A', 'B'] o [{value: 'a', label: 'Opción A'}, ...]
  const normalizadas = options.map(o => typeof o === 'string' ? { value: o, label: o } : o);
  return (
    <label className="ob-field">
      <span className="ob-field-label">{label}</span>
      <select value={value} onChange={e => onChange(e.target.value)}>
        {normalizadas.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
