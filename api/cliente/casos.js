// api/cliente/casos.js — Vercel Serverless Function
//
// Endpoint multi-modo del panel cliente. Consolidado para no exceder el
// límite de 12 funciones del plan Hobby.
//
// GET /api/cliente/casos                    → lista todos los casos del cliente
//                                              (incluye `cliente.onboarded_at`)
// GET /api/cliente/casos?id=<uuid>          → detalle completo del caso
// GET /api/cliente/casos?view=mantenciones  → mantenciones de la vivienda del
//                                              cliente: pendientes, próximas
//                                              y recordatorios para scoring
// GET /api/cliente/casos?view=documentos    → planos, EETT y garantías que
//                                              corresponden a la vivienda y
//                                              proyecto del cliente (Sprint 13.2)
// GET /api/cliente/casos?validar_qr=<uuid>  → valida que el token QR (que el
//                                              maestro le mostró al cliente)
//                                              corresponde a una OT activa de
//                                              SU vivienda. Devuelve datos del
//                                              maestro asignado.
//
// Headers: Authorization: Bearer <sessionToken JWT>

const { autenticar, autorizarCaso } = require('../_lib/cliente-auth');
const { evaluarMantencion }         = require('../_lib/evaluar-mantencion');
const { logTokens }                 = require('../_lib/log-tokens');

module.exports = async function handler(req, res) {
  // POST: acciones de escritura (marcar notif leída, etc.)
  if (req.method === 'POST') {
    return handlePost(req, res);
  }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const id = req.query?.id;
  const view = req.query?.view;
  const validarQr = req.query?.validar_qr;

  // ── Modo "view=notif_prefs": preferencias de notificación del cliente
  // Devuelve la columna clientes.notif_prefs (JSONB). Si es NULL, retorna
  // un objeto vacío y la UI asume que todos los canales están activos.
  if (view === 'notif_prefs') {
    const auth = autenticar(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    const { data, error } = await auth.adminClient
      .from('clientes')
      .select('notif_prefs')
      .eq('id', auth.clienteId)
      .maybeSingle();
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true, prefs: data?.notif_prefs || {} });
  }

  // ── Modo "view=notif": bandeja de notificaciones in-app (Sprint notif cliente)
  if (view === 'notif') {
    const auth = autenticar(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    const limit = Math.min(parseInt(req.query?.limit || '50', 10) || 50, 200);
    const { data, error } = await auth.adminClient
      .from('notif_cliente')
      .select('id, tipo_key, titulo, mensaje, link, caso_id, leida, leida_at, created_at')
      .eq('cliente_id', auth.clienteId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) return res.status(500).json({ error: error.message });
    const noLeidas = (data || []).filter(n => !n.leida).length;
    return res.status(200).json({ ok: true, items: data || [], no_leidas: noLeidas });
  }

  // ── Modo "view=tecnicos": documentos técnicos del proyecto ─────────
  // (Sprint 15.11) Devuelve los planos, EETT, plan de emergencia y demás
  // documentos `tecnico_*` que la inmobiliaria del propietario subió y
  // que están aprobados (verificados por Vera y por el cliente). El
  // propietario los necesita para mantenimiento, garantía y reclamaciones.
  if (view === 'tecnicos') {
    const auth = autenticar(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    // 1) Resolver inmobiliaria_id del cliente
    const { data: cli, error: errCli } = await auth.adminClient
      .from('clientes')
      .select('inmobiliaria_id')
      .eq('id', auth.clienteId)
      .maybeSingle();
    if (errCli)      return res.status(500).json({ error: errCli.message });
    if (!cli?.inmobiliaria_id) return res.status(200).json({ ok: true, items: [] });

    // 2) Documentos técnicos aprobados de esa inmobiliaria
    const TIPOS_TECNICOS = [
      'tecnico_planos_viviendas','tecnico_planos_condominio',
      'tecnico_plan_emergencia','tecnico_eett','tecnico_red_gas',
      'tecnico_sala_bombas','tecnico_otros',
    ];
    const { data: docs, error: errDocs } = await auth.adminClient
      .from('documentos_cliente')
      .select('id, tipo, nombre_archivo, tamano_bytes, mime_type, subido_at, verificado_vera_at, verificado_cliente_at')
      .eq('inmobiliaria_id', cli.inmobiliaria_id)
      .in('tipo', TIPOS_TECNICOS)
      .not('verificado_vera_at', 'is', null) // mínimo Vera lo aprobó
      .order('tipo')
      .order('subido_at', { ascending: false });
    if (errDocs) return res.status(500).json({ error: errDocs.message });
    return res.status(200).json({ ok: true, items: docs || [] });
  }

  // ── Modo "view=tecnico_url": signed URL temporal para descargar
  // un documento técnico. Validamos que el doc pertenece a la inmobiliaria
  // del propietario antes de firmar la URL.
  if (view === 'tecnico_url' && req.query?.doc_id) {
    const auth = autenticar(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    const docId = String(req.query.doc_id);
    if (!/^[0-9a-f-]{36}$/i.test(docId)) {
      return res.status(400).json({ error: 'doc_id inválido' });
    }

    // Resolver inmobiliaria del cliente
    const { data: cli } = await auth.adminClient
      .from('clientes').select('inmobiliaria_id').eq('id', auth.clienteId).maybeSingle();
    if (!cli?.inmobiliaria_id) return res.status(403).json({ error: 'Sin inmobiliaria asociada' });

    // Verificar que el doc es técnico y pertenece a la misma inmobiliaria
    const { data: doc } = await auth.adminClient
      .from('documentos_cliente')
      .select('storage_path, tipo, inmobiliaria_id, verificado_vera_at')
      .eq('id', docId)
      .maybeSingle();
    if (!doc || doc.inmobiliaria_id !== cli.inmobiliaria_id) {
      return res.status(403).json({ error: 'No tienes acceso a este documento' });
    }
    if (!doc.tipo?.startsWith('tecnico_')) {
      return res.status(403).json({ error: 'Documento no disponible' });
    }
    if (!doc.verificado_vera_at) {
      return res.status(403).json({ error: 'Documento aún no verificado' });
    }

    // Firmar URL temporal (5 min)
    const { data: signed, error: errSign } = await auth.adminClient
      .storage.from('cliente-documentos')
      .createSignedUrl(doc.storage_path, 300);
    if (errSign) return res.status(500).json({ error: errSign.message });

    return res.status(200).json({ ok: true, url: signed.signedUrl });
  }

  // ── Modo validar QR ──────────────────────────────────────────────────
  // El cliente escaneó el QR que le mostró el maestro. Resolvemos el token
  // contra casos_postventa, verificamos que el caso pertenece al cliente
  // autenticado y que el estado corresponde a una visita activa.
  if (validarQr) {
    const auth = autenticar(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    const tokenStr = String(validarQr).trim();
    if (!/^[0-9a-f-]{36}$/i.test(tokenStr)) {
      return res.status(400).json({ ok: false, motivo: 'token_invalido', mensaje: 'Código no válido' });
    }

    const { data: caso, error } = await auth.adminClient
      .from('casos_postventa')
      .select(`
        id, folio, estado, descripcion_problema, recinto_afectado,
        ot_numero, ot_fecha, fecha_visita_tecnica, cliente_id,
        vivienda:viviendas(codigo_vivienda, proyecto_edificio, direccion),
        trabajador:trabajadores(nombre, especialidad, telefono, foto_url, empresa, rut),
        supervisor:ejecutivos!supervisor_id(nombre)
      `)
      .eq('validation_token', tokenStr)
      .maybeSingle();

    if (error) {
      console.error('[cliente/casos validar_qr] DB:', error);
      return res.status(500).json({ ok: false, motivo: 'error_db', mensaje: 'Error verificando código' });
    }
    if (!caso) {
      return res.status(404).json({ ok: false, motivo: 'no_existe', mensaje: 'Este código no es válido' });
    }
    if (caso.cliente_id !== auth.clienteId) {
      console.warn('[cliente/casos validar_qr] cruce ajeno:', { token: tokenStr, clienteId: auth.clienteId });
      return res.status(403).json({ ok: false, motivo: 'no_coincide', mensaje: 'Este código no corresponde a tu vivienda' });
    }
    // Estados donde el maestro puede estar en visita y mostrar el QR.
    // Cuando el caso pasa a Resuelta/Cerrada el QR queda invalidado solo.
    const ESTADOS_VALIDOS = ['OT emitida', 'En ejecución'];
    if (!ESTADOS_VALIDOS.includes(caso.estado)) {
      return res.status(409).json({
        ok: false, motivo: 'estado_invalido',
        mensaje: `Este caso está en estado "${caso.estado}". El código solo es válido durante la visita del maestro.`,
      });
    }
    if (!caso.trabajador) {
      return res.status(409).json({
        ok: false, motivo: 'sin_maestro',
        mensaje: 'Este caso aún no tiene maestro asignado.',
      });
    }

    return res.status(200).json({
      ok: true,
      caso: {
        id: caso.id,
        folio: caso.folio,
        estado: caso.estado,
        ot_numero: caso.ot_numero,
        ot_fecha: caso.ot_fecha,
        descripcion_problema: caso.descripcion_problema,
        recinto_afectado: caso.recinto_afectado,
        fecha_visita_tecnica: caso.fecha_visita_tecnica,
      },
      vivienda: caso.vivienda || null,
      maestro: {
        nombre:       caso.trabajador.nombre,
        especialidad: caso.trabajador.especialidad,
        telefono:     caso.trabajador.telefono,
        foto_url:     caso.trabajador.foto_url,
        empresa:      caso.trabajador.empresa,
        rut:          caso.trabajador.rut,
      },
      supervisor: caso.supervisor ? { nombre: caso.supervisor.nombre } : null,
    });
  }

  // ── Modo detalle ─────────────────────────────────────────────────────
  if (id) {
    const auth = await autorizarCaso(req, id);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    const { data: caso, error } = await auth.adminClient
      .from('casos_postventa')
      .select(`
        id, folio, estado, partida, descripcion_problema,
        created_at, fecha_visita_tecnica, fecha_entrega, fecha_cierre,
        ot_numero, ot_fecha,
        procedimiento_nombre, procedimiento_materiales, procedimiento_plazo_dias,
        qc_aprobado, qc_fecha,
        recepcion_aprobada, recepcion_fecha, recepcion_obs,
        firma_propietario, firma_data,
        eval_maestro_nota, eval_maestro_obs,
        eval_supervisor_nota, eval_supervisor_obs, eval_fecha,
        especialista_asignado,
        vivienda:viviendas(codigo_vivienda, proyecto_edificio, direccion),
        supervisor:ejecutivos!supervisor_id(nombre),
        trabajador:trabajadores(nombre),
        propietario:propietarios(nombre_completo)
      `)
      .eq('id', id)
      .maybeSingle();

    if (error) {
      console.error('[cliente/casos detalle] DB error:', error);
      return res.status(500).json({
        error: 'Error consultando caso',
        detail: error.message,
        hint: error.hint,
        code: error.code,
      });
    }
    return res.status(200).json({ caso });
  }

  // ── Modo mantenciones ────────────────────────────────────────────────
  if (view === 'mantenciones') {
    const auth = autenticar(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    const { data: cliente, error: cliErr } = await auth.adminClient
      .from('clientes')
      .select('vivienda_id, vivienda:viviendas(codigo_vivienda, proyecto_edificio, direccion)')
      .eq('id', auth.clienteId)
      .maybeSingle();
    if (cliErr || !cliente) {
      return res.status(500).json({ error: 'Error consultando cliente' });
    }
    if (!cliente.vivienda_id) {
      return res.status(200).json({
        vivienda: null,
        pendientes: [],
        proximas: [],
        hechas: [],
        recordatorios_score: [],
      });
    }

    const { data: recs, error: recErr } = await auth.adminClient
      .from('recordatorios')
      .select(`
        id, completado, fecha_programada, completado_en,
        foto_antes_url, foto_despues_url, maestro_nombre, maestro_rut,
        evaluacion_ia, evaluacion_ia_obs, evaluacion_ia_at,
        mantencion_tipo:mantencion_tipos(id, nombre, descripcion, mes, categoria),
        propietario:propietarios!inner(id, vivienda_id)
      `)
      .eq('propietario.vivienda_id', cliente.vivienda_id)
      .order('fecha_programada', { ascending: true });

    if (recErr) {
      console.error('[cliente/casos mantenciones] DB error:', recErr);
      return res.status(500).json({
        error: 'Error consultando mantenciones',
        detail: recErr.message,
      });
    }

    const hoyIso = new Date().toISOString().slice(0, 10);
    const all = recs ?? [];
    const pendientes = all.filter(
      r => r.completado !== true && r.fecha_programada && r.fecha_programada <= hoyIso
    );
    const proximas = all
      .filter(r => r.completado !== true && r.fecha_programada && r.fecha_programada > hoyIso)
      .slice(0, 8);
    // Hechas: completadas, ordenadas por completado_en desc (las más recientes
    // primero). Solo trae las top 10 para no inflar el payload.
    const hechas = all
      .filter(r => r.completado === true)
      .sort((a, b) => {
        const ax = a.completado_en || '';
        const bx = b.completado_en || '';
        return ax < bx ? 1 : ax > bx ? -1 : 0;
      })
      .slice(0, 10);
    // Para scoring: solo recordatorios con fecha vencida o de hoy (igual que
    // calcularScores en src/lib/scoring.js — convención CCHC).
    const recordatorios_score = all
      .filter(r => r.fecha_programada && r.fecha_programada <= hoyIso)
      .map(r => ({
        completado: r.completado,
        fecha_programada: r.fecha_programada,
        mantencion_tipo: { categoria: r.mantencion_tipo?.categoria || null },
      }));

    return res.status(200).json({
      vivienda: cliente.vivienda || null,
      pendientes,
      proximas,
      hechas,
      recordatorios_score,
    });
  }

  // ── Modo documentos (Sprint 13.2) ────────────────────────────────────
  // Devuelve los planos / EETT / garantías de la vivienda del cliente +
  // los del proyecto que aplican a todas las viviendas (vivienda_id IS NULL
  // y proyecto_edificio = el del cliente).
  // ── Sprint 14 Bloque D: cotizaciones del cliente ──
  // Devuelve solicitudes_cotizacion del cliente (en estados activos:
  // abierta, con_propuestas, adjudicada) + sus propuestas con info del
  // proveedor para que la UI las pueda comparar y adjudicar.
  if (view === 'cotizaciones') {
    const auth = autenticar(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    const { data: sols, error: errS } = await auth.adminClient
      .from('solicitudes_cotizacion')
      .select(`
        id, estado, descripcion, ciudad, created_at,
        adjudicada_at, proveedor_adjudicado, mantencion_tipo_id,
        mantencion_tipo:mantencion_tipos(nombre, categoria)
      `)
      .eq('cliente_id', auth.clienteId)
      .in('estado', ['abierta', 'con_propuestas', 'adjudicada'])
      .order('created_at', { ascending: false });
    if (errS) {
      return res.status(500).json({ error: 'Error cargando cotizaciones', detail: errS.message });
    }

    const sIds = (sols || []).map(s => s.id);
    let propuestasMap = {};
    if (sIds.length > 0) {
      const { data: props } = await auth.adminClient
        .from('propuestas_cotizacion')
        .select(`
          id, solicitud_id, proveedor_id, monto_clp, plazo_dias, detalle,
          garantia_meses, estado, created_at,
          proveedor:proveedores(id, nombre, ciudad, rating, trabajos_count)
        `)
        .in('solicitud_id', sIds);
      (props || []).forEach(p => {
        if (!propuestasMap[p.solicitud_id]) propuestasMap[p.solicitud_id] = [];
        propuestasMap[p.solicitud_id].push(p);
      });
    }

    return res.status(200).json({
      solicitudes:    sols || [],
      propuestas_por_solicitud: propuestasMap,
    });
  }

  if (view === 'documentos') {
    const auth = autenticar(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    const { data: cliente, error: cliErr } = await auth.adminClient
      .from('clientes')
      .select('inmobiliaria_id, vivienda_id, vivienda:viviendas(codigo_vivienda, proyecto_edificio, direccion)')
      .eq('id', auth.clienteId)
      .maybeSingle();
    if (cliErr || !cliente) {
      return res.status(500).json({ error: 'Error consultando cliente' });
    }
    if (!cliente.vivienda_id) {
      return res.status(200).json({ vivienda: null, documentos: [] });
    }

    const proyectoEdificio = cliente.vivienda?.proyecto_edificio || null;

    // Filtro: SIEMPRE de la inmobiliaria del cliente, y o bien específico de
    // su vivienda, o genérico del proyecto (vivienda_id null + proyecto match).
    let q = auth.adminClient
      .from('planos')
      .select('id, categoria, tipo, subtipo_cchc, nombre, descripcion, version, fecha_entrega, storage_path, tamano_bytes, num_paginas, created_at, vivienda_id, proyecto_edificio')
      .eq('inmobiliaria_id', cliente.inmobiliaria_id);

    // PostgREST: combinamos con `or()` para "específico de vivienda OR genérico del proyecto"
    if (proyectoEdificio) {
      q = q.or(`vivienda_id.eq.${cliente.vivienda_id},and(vivienda_id.is.null,proyecto_edificio.eq.${proyectoEdificio})`);
    } else {
      q = q.eq('vivienda_id', cliente.vivienda_id);
    }
    const { data: docs, error: docErr } = await q.order('categoria').order('nombre');
    if (docErr) {
      console.error('[cliente/casos documentos] DB error:', docErr);
      return res.status(500).json({ error: 'Error consultando documentos', detail: docErr.message });
    }

    return res.status(200).json({
      vivienda: cliente.vivienda || null,
      documentos: (docs || []).map(d => ({
        ...d,
        ambito: d.vivienda_id ? 'vivienda' : 'proyecto',
      })),
    });
  }

  // ── Modo lista de casos ──────────────────────────────────────────────
  const auth = autenticar(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

  const { data: cliente } = await auth.adminClient
    .from('clientes')
    .select('onboarded_at, vivienda_id')
    .eq('id', auth.clienteId)
    .maybeSingle();

  // Pendientes de mantención: los necesita el panel para mostrar el badge
  // de la card "Mis mantenciones · X pendientes".
  let mantencionesPendientesCount = 0;
  // Próxima mantención (para la card del dashboard del home). Trae el
  // recordatorio futuro más cercano con su tipo, para mostrar nombre + fecha.
  let proximaMantencion = null;
  // Datos de garantía LGUC + entrega de la vivienda (widget "Tus garantías").
  let viviendaInfo = null;
  if (cliente?.vivienda_id) {
    const hoyIso = new Date().toISOString().slice(0, 10);
    const { count } = await auth.adminClient
      .from('recordatorios')
      .select('id, propietario:propietarios!inner(vivienda_id)', { count: 'exact', head: true })
      .eq('propietario.vivienda_id', cliente.vivienda_id)
      .eq('completado', false)
      .lte('fecha_programada', hoyIso);
    mantencionesPendientesCount = count ?? 0;

    // La próxima futura: 1 sola, ordenada por fecha asc, con su tipo.
    const { data: prox } = await auth.adminClient
      .from('recordatorios')
      .select(`
        id, fecha_programada,
        mantencion_tipo:mantencion_tipos(nombre),
        propietario:propietarios!inner(vivienda_id)
      `)
      .eq('propietario.vivienda_id', cliente.vivienda_id)
      .eq('completado', false)
      .gt('fecha_programada', hoyIso)
      .order('fecha_programada', { ascending: true })
      .limit(1);
    if (prox && prox.length > 0) {
      const r = prox[0];
      proximaMantencion = {
        id: r.id,
        fecha_programada: r.fecha_programada,
        nombre: r.mantencion_tipo?.nombre || 'Mantención',
      };
    }

    // Fechas de garantía LGUC + datos de la vivienda (best-effort, no bloquea).
    const { data: viv } = await auth.adminClient
      .from('viviendas')
      .select('codigo_vivienda, proyecto_edificio, direccion, fecha_entrega, vence_garantia_estructura, vence_garantia_terminaciones, vence_garantia_instalaciones')
      .eq('id', cliente.vivienda_id)
      .maybeSingle();
    if (viv) viviendaInfo = viv;
  }

  const { data: casos, error: casosError } = await auth.adminClient
    .from('casos_postventa')
    .select(`
      id, folio, estado, partida, descripcion_problema,
      created_at, fecha_visita_tecnica, fecha_entrega, fecha_cierre,
      ot_numero, ot_fecha,
      procedimiento_nombre, procedimiento_plazo_dias,
      qc_aprobado, recepcion_aprobada, firma_propietario,
      vivienda:viviendas(codigo_vivienda, proyecto_edificio, direccion),
      supervisor:ejecutivos!supervisor_id(nombre)
    `)
    .eq('cliente_id', auth.clienteId)
    .order('created_at', { ascending: false });

  if (casosError) {
    console.error('[cliente/casos lista] DB error:', casosError);
    return res.status(500).json({
      error: 'Error consultando casos',
      detail: casosError.message,
      hint: casosError.hint,
      code: casosError.code,
    });
  }

  const conAccion = (casos ?? []).map(c => ({
    ...c,
    accion_requerida:
      c.estado === 'Entrega pendiente' ||
      (c.estado === 'Resuelta' && !c.firma_propietario),
  }));

  return res.status(200).json({
    casos: conAccion,
    cliente_id: auth.clienteId,
    cliente: {
      onboarded_at: cliente?.onboarded_at || null,
    },
    mantenciones: {
      pendientes_count: mantencionesPendientesCount,
      tiene_vivienda: !!cliente?.vivienda_id,
      proxima: proximaMantencion,
    },
    vivienda_info: viviendaInfo,
  });
};

// ── POST handler: acciones de escritura ────────────────────────────────
async function handlePost(req, res) {
  const auth = autenticar(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

  const body = typeof req.body === 'string'
    ? (() => { try { return JSON.parse(req.body); } catch (_) { return {}; } })()
    : (req.body || {});
  const action = body.action;

  if (action === 'marcar_notif_leida') {
    if (!body.id) return res.status(400).json({ error: 'id obligatorio' });
    const { error } = await auth.adminClient
      .from('notif_cliente')
      .update({ leida: true, leida_at: new Date().toISOString() })
      .eq('id', body.id)
      .eq('cliente_id', auth.clienteId); // doble check tenant
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true });
  }

  if (action === 'marcar_todas_leidas') {
    const { error } = await auth.adminClient
      .from('notif_cliente')
      .update({ leida: true, leida_at: new Date().toISOString() })
      .eq('cliente_id', auth.clienteId)
      .eq('leida', false);
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true });
  }

  // ── Web Push subscriptions del cliente (PWA notif) ───────────────────
  if (action === 'guardar_push_sub') {
    const { endpoint, p256dh_key, auth_key, user_agent } = body;
    if (!endpoint || !p256dh_key || !auth_key) {
      return res.status(400).json({ error: 'endpoint, p256dh_key y auth_key obligatorios' });
    }
    const { error } = await auth.adminClient
      .from('push_subscriptions')
      .upsert({
        cliente_id: auth.clienteId,
        user_id:    null,
        endpoint,
        p256dh_key,
        auth_key,
        user_agent: (user_agent || '').slice(0, 200),
        activo:     true,
        ultima_usada: new Date().toISOString(),
      }, { onConflict: 'endpoint' });
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true });
  }

  if (action === 'desactivar_push_sub') {
    if (!body.endpoint) return res.status(400).json({ error: 'endpoint obligatorio' });
    await auth.adminClient
      .from('push_subscriptions')
      .update({ activo: false })
      .eq('endpoint', body.endpoint)
      .eq('cliente_id', auth.clienteId);
    return res.status(200).json({ ok: true });
  }

  // ── Actualizar preferencias de notificación del cliente ──────────────
  // Body: { action: 'actualizar_notif_prefs', prefs: { '<tipo_key>':
  //   { email: bool, push: bool, inapp: bool } } }
  // El cliente envía el mapa COMPLETO. Si manda { } se borra todo opt-out
  // (vuelve al default opt-in).
  if (action === 'actualizar_notif_prefs') {
    const prefs = body.prefs;
    if (prefs !== null && (typeof prefs !== 'object' || Array.isArray(prefs))) {
      return res.status(400).json({ error: 'prefs debe ser objeto u null' });
    }
    // Validar shape: cada valor debe ser un objeto con flags booleanos.
    if (prefs && Object.keys(prefs).length > 0) {
      for (const [tipo, cfg] of Object.entries(prefs)) {
        if (!/^[a-z_][a-z0-9_]*$/.test(tipo)) {
          return res.status(400).json({ error: `tipo_key inválido: ${tipo}` });
        }
        if (!cfg || typeof cfg !== 'object') {
          return res.status(400).json({ error: `prefs[${tipo}] debe ser objeto` });
        }
        for (const canal of ['email', 'push', 'inapp']) {
          if (cfg[canal] !== undefined && typeof cfg[canal] !== 'boolean') {
            return res.status(400).json({ error: `prefs[${tipo}].${canal} debe ser boolean` });
          }
        }
      }
    }
    const valor = prefs && Object.keys(prefs).length > 0 ? prefs : null;
    const { error } = await auth.adminClient
      .from('clientes')
      .update({ notif_prefs: valor })
      .eq('id', auth.clienteId);
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true, prefs: valor || {} });
  }

  // ── Vera revisa fotos de mantención ──────────────────────────────────
  // Llama a Claude vision con las fotos antes/después y guarda el
  // veredicto en `recordatorios.evaluacion_ia`.
  if (action === 'evaluar_mantencion') {
    const { recordatorio_id } = body;
    if (!recordatorio_id) return res.status(400).json({ error: 'recordatorio_id obligatorio' });

    // Cargar el recordatorio + verificar que pertenece al propietario
    // del cliente autenticado (cliente.vivienda_id ↔ propietario.vivienda_id).
    const { data: rec, error: errRec } = await auth.adminClient
      .from('recordatorios')
      .select(`
        id, foto_antes_url, foto_despues_url, completado, evaluacion_ia,
        propietario:propietarios!propietario_id(id, vivienda_id),
        mantencion:mantencion_tipos(id, nombre, descripcion)
      `)
      .eq('id', recordatorio_id)
      .maybeSingle();
    if (errRec) return res.status(500).json({ error: errRec.message });
    if (!rec)   return res.status(404).json({ error: 'Recordatorio no encontrado' });

    // Cruzar vivienda con la del cliente (la auth.clienteId ya está validada).
    const { data: cli } = await auth.adminClient
      .from('clientes').select('vivienda_id').eq('id', auth.clienteId).maybeSingle();
    if (!cli || cli.vivienda_id !== rec.propietario?.vivienda_id) {
      return res.status(403).json({ error: 'Esta mantención no corresponde a tu vivienda' });
    }

    if (!rec.foto_antes_url || !rec.foto_despues_url) {
      return res.status(400).json({ error: 'Faltan fotos antes y/o después' });
    }

    let evaluacion;
    try {
      evaluacion = await evaluarMantencion({
        fotoAntesUrl:        rec.foto_antes_url,
        fotoDespuesUrl:      rec.foto_despues_url,
        mantencionNombre:    rec.mantencion?.nombre || 'Mantención',
        mantencionDescripcion: rec.mantencion?.descripcion,
      });
    } catch (e) {
      return res.status(502).json({ error: 'Vera no pudo evaluar las fotos', detail: e.message });
    }

    const { error: errUpd } = await auth.adminClient
      .from('recordatorios')
      .update({
        evaluacion_ia:        evaluacion.veredicto,
        evaluacion_ia_obs:    evaluacion.comentario,
        evaluacion_ia_at:     new Date().toISOString(),
        evaluacion_ia_modelo: evaluacion.modelo,
        // Si Vera aprueba o tolera con observaciones, marcamos completado.
        // Si rechaza, queda pendiente para que el propietario rehaga.
        completado:           evaluacion.veredicto !== 'rechazada' ? true : false,
        completado_en:        evaluacion.veredicto !== 'rechazada' ? new Date().toISOString() : null,
      })
      .eq('id', recordatorio_id);
    if (errUpd) return res.status(500).json({ error: errUpd.message });

    // Log de consumo de tokens (best-effort).
    try {
      await logTokens(auth.adminClient, {
        inmobiliaria_id: null, // recordatorios son del cliente, sin inm directa
        endpoint:        'cliente:evaluar_mantencion',
        modelo:          evaluacion.modelo,
        input_tokens:    evaluacion.tokens.input,
        output_tokens:   evaluacion.tokens.output,
      });
    } catch (_) {}

    return res.status(200).json({
      ok: true,
      veredicto:  evaluacion.veredicto,
      comentario: evaluacion.comentario,
    });
  }

  return res.status(400).json({ error: 'action desconocida' });
}
