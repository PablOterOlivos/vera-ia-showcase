// api/cliente/accion.js — Vercel Serverless Function
//
// Endpoint unificado para las acciones interactivas del cliente. Consolidado
// para no exceder el límite de 12 funciones del plan Hobby.
//
// POST /api/cliente/accion
// Headers: Authorization: Bearer <sessionToken JWT>
// Body: { tipo, ...payload }
//
// Tipos soportados:
//   - recepcion             → caso_id, aprobada, obs           (Sprint 7)
//   - firma                 → caso_id, firma_data              (Sprint 7)
//   - evaluacion            → caso_id, eval_*_nota, eval_*_obs (Sprint 7)
//   - completar_onboarding  → (sin payload)                    (Sprint 8)
//   - completar_mantencion  → recordatorio_id                  (Sprint 8)

const { autenticar, autorizarCaso, readBody } = require('../_lib/cliente-auth');
const { limpiarRut, validarRut } = require('../_lib/rut');
const { sendNotif } = require('../_lib/notif-send');

function fmtCLP(n) {
  return `$${Math.round(Number(n) || 0).toLocaleString('es-CL')} CLP`;
}

const MAX_FIRMA_BYTES = 200_000;
// Foto antes/después de mantención: hasta 1.5MB en base64 cada una
// (~1.1MB raw post-compresión client-side a 1280x720 JPEG 75%). Total post
// con 2 fotos cabe holgado en el límite de 4.5MB de body de Vercel Hobby.
const MAX_FOTO_BYTES = 1_500_000;

function validarNota(n) {
  return Number.isInteger(n) && n >= 1 && n <= 5;
}

async function handleRecepcion(auth, body, res) {
  const { aprobada, obs } = body;
  if (typeof aprobada !== 'boolean') {
    return res.status(400).json({ error: '`aprobada` debe ser boolean' });
  }
  if (!aprobada && !String(obs || '').trim()) {
    return res.status(400).json({ error: 'Las observaciones son obligatorias para rechazar la entrega' });
  }
  if (auth.caso.estado !== 'Entrega pendiente') {
    return res.status(409).json({
      error: `El caso está en estado "${auth.caso.estado}", no se puede registrar recepción ahora.`,
    });
  }
  if (auth.caso.recepcion_aprobada !== null && auth.caso.recepcion_aprobada !== undefined) {
    return res.status(409).json({ error: 'Ya registraste la recepción de este caso.' });
  }

  const ahora = new Date().toISOString();
  const update = aprobada
    ? {
        recepcion_aprobada: true,
        recepcion_fecha:    ahora,
        recepcion_obs:      null,
        estado:             'Resuelta',
        fecha_cierre:       ahora,
      }
    : {
        recepcion_aprobada: false,
        recepcion_fecha:    ahora,
        recepcion_obs:      String(obs || '').trim(),
      };

  const { error } = await auth.adminClient
    .from('casos_postventa')
    .update(update)
    .eq('id', auth.caso.id);
  if (error) {
    console.error('[cliente/accion recepcion] update failed:', error);
    return res.status(500).json({ error: 'No se pudo guardar la recepción', detail: error.message });
  }
  return res.status(200).json({ ok: true, payload: update });
}

async function handleFirma(auth, body, res) {
  const { firma_data } = body;
  if (typeof firma_data !== 'string' || !firma_data.startsWith('data:image/')) {
    return res.status(400).json({ error: 'firma_data inválida (debe ser data URL de imagen)' });
  }
  if (firma_data.length > MAX_FIRMA_BYTES) {
    return res.status(413).json({ error: 'La firma es demasiado grande' });
  }
  if (auth.caso.firma_propietario === true) {
    return res.status(409).json({ error: 'Este caso ya fue firmado.' });
  }
  if (auth.caso.estado !== 'Resuelta') {
    return res.status(409).json({
      error: `El caso está en estado "${auth.caso.estado}", no se puede firmar todavía.`,
    });
  }

  const hoy = new Date().toISOString().slice(0, 10);
  const update = {
    firma_propietario: true,
    firma_data,
    estado:            'Cerrada',
    fecha_cierre:      hoy,
  };

  const { error } = await auth.adminClient
    .from('casos_postventa')
    .update(update)
    .eq('id', auth.caso.id);
  if (error) {
    console.error('[cliente/accion firma] update failed:', error);
    return res.status(500).json({ error: 'No se pudo guardar la firma', detail: error.message });
  }
  return res.status(200).json({ ok: true, payload: update });
}

async function handleEvaluacion(auth, body, res) {
  const { eval_maestro_nota, eval_maestro_obs, eval_supervisor_nota, eval_supervisor_obs } = body;
  if (!validarNota(eval_maestro_nota)) {
    return res.status(400).json({ error: 'eval_maestro_nota debe ser entero 1..5' });
  }
  if (!validarNota(eval_supervisor_nota)) {
    return res.status(400).json({ error: 'eval_supervisor_nota debe ser entero 1..5' });
  }
  if (auth.caso.estado !== 'Cerrada') {
    return res.status(409).json({
      error: `El caso debe estar cerrado para evaluar (actual: "${auth.caso.estado}").`,
    });
  }
  if (auth.caso.eval_maestro_nota != null || auth.caso.eval_supervisor_nota != null) {
    return res.status(409).json({ error: 'Ya evaluaste este caso.' });
  }

  const update = {
    eval_maestro_nota,
    eval_maestro_obs:     String(eval_maestro_obs    || '').trim() || null,
    eval_supervisor_nota,
    eval_supervisor_obs:  String(eval_supervisor_obs || '').trim() || null,
    eval_fecha:           new Date().toISOString(),
  };

  const { error } = await auth.adminClient
    .from('casos_postventa')
    .update(update)
    .eq('id', auth.caso.id);
  if (error) {
    console.error('[cliente/accion evaluacion] update failed:', error);
    return res.status(500).json({ error: 'No se pudo guardar la evaluación', detail: error.message });
  }
  return res.status(200).json({ ok: true, payload: update });
}

// ── Sprint 8: onboarding + mantenciones ────────────────────────────────────

async function handleCompletarOnboarding(auth, res) {
  const ahora = new Date().toISOString();
  const { error } = await auth.adminClient
    .from('clientes')
    .update({ onboarded_at: ahora })
    .eq('id', auth.clienteId)
    .is('onboarded_at', null); // idempotente: solo el primer cierre cuenta

  if (error) {
    console.error('[cliente/accion completar_onboarding] update failed:', error);
    return res.status(500).json({ error: 'No se pudo marcar onboarding', detail: error.message });
  }
  return res.status(200).json({ ok: true, payload: { onboarded_at: ahora } });
}

// Decodifica un data URL (data:image/jpeg;base64,xxxxx) a Buffer + content-type.
// Devuelve null si el formato es inválido. Aplica el MAX_FOTO_BYTES sobre el
// data URL ANTES de decodificar (es lo que viaja por la red).
function decodificarDataUrlImagen(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return null;
  if (dataUrl.length > MAX_FOTO_BYTES) return null;
  const m = dataUrl.match(/^data:(image\/(jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  try {
    const buffer = Buffer.from(m[3], 'base64');
    return { contentType: m[1], buffer, ext: m[2] === 'jpg' ? 'jpeg' : m[2] };
  } catch { return null; }
}

async function subirFotoStorage(auth, recordatorioId, slot, dataUrl) {
  const decoded = decodificarDataUrlImagen(dataUrl);
  if (!decoded) return { error: `${slot} inválida (formato o tamaño)` };

  const path = `${recordatorioId}/${slot}.${decoded.ext}`;
  const { error: upErr } = await auth.adminClient.storage
    .from('recordatorios-respaldos')
    .upload(path, decoded.buffer, {
      contentType: decoded.contentType,
      upsert: true,
    });
  if (upErr) {
    console.error(`[storage upload ${slot}]`, upErr);
    return { error: `No se pudo subir ${slot}: ${upErr.message}` };
  }
  const { data: pub } = auth.adminClient.storage
    .from('recordatorios-respaldos')
    .getPublicUrl(path);
  return { url: pub?.publicUrl || null };
}

async function handleCompletarMantencion(auth, body, res) {
  const { recordatorio_id, foto_antes, foto_despues, maestro_nombre, maestro_rut } = body;

  if (!recordatorio_id || typeof recordatorio_id !== 'string') {
    return res.status(400).json({ error: 'recordatorio_id requerido' });
  }
  if (typeof foto_antes !== 'string' || !foto_antes.startsWith('data:image/')) {
    return res.status(400).json({ error: 'foto_antes inválida' });
  }
  if (typeof foto_despues !== 'string' || !foto_despues.startsWith('data:image/')) {
    return res.status(400).json({ error: 'foto_despues inválida' });
  }
  if (foto_antes.length > MAX_FOTO_BYTES || foto_despues.length > MAX_FOTO_BYTES) {
    return res.status(413).json({ error: 'Las fotos son demasiado grandes — comprime a menos calidad y reintenta.' });
  }
  const nombreLimpio = String(maestro_nombre || '').trim();
  if (nombreLimpio.length < 2 || nombreLimpio.length > 120) {
    return res.status(400).json({ error: 'Nombre del maestro requerido (2 a 120 caracteres)' });
  }
  if (!validarRut(maestro_rut)) {
    return res.status(400).json({ error: 'RUT del maestro inválido' });
  }
  const rutLimpio = limpiarRut(maestro_rut);

  // Verificación crítica: el recordatorio debe pertenecer a un propietario
  // de la misma vivienda que el cliente. Sin este chequeo, un cliente podría
  // marcar mantenciones de cualquier vivienda solo cambiando el id en el body.
  const { data: cliente, error: cliErr } = await auth.adminClient
    .from('clientes')
    .select('vivienda_id')
    .eq('id', auth.clienteId)
    .maybeSingle();
  if (cliErr || !cliente) {
    return res.status(500).json({ error: 'Error consultando cliente' });
  }
  if (!cliente.vivienda_id) {
    return res.status(409).json({ error: 'Tu cuenta no tiene una vivienda asociada' });
  }

  const { data: rec, error: recErr } = await auth.adminClient
    .from('recordatorios')
    .select('id, completado, propietario:propietarios!inner(vivienda_id)')
    .eq('id', recordatorio_id)
    .maybeSingle();
  if (recErr) {
    console.error('[cliente/accion completar_mantencion] lookup failed:', recErr);
    return res.status(500).json({ error: 'Error consultando recordatorio' });
  }
  if (!rec) return res.status(404).json({ error: 'Recordatorio no encontrado' });
  if (rec.propietario?.vivienda_id !== cliente.vivienda_id) {
    console.warn('[cliente/accion] mantenc ajena:', { recordatorio_id, clienteId: auth.clienteId });
    return res.status(403).json({ error: 'No tienes acceso a esta mantención' });
  }
  if (rec.completado === true) {
    return res.status(409).json({ error: 'Esta mantención ya fue marcada como hecha' });
  }

  // Subo las fotos a Storage. Si alguna falla, no marco la mantención —
  // mejor dejar todo en estado pendiente que tener una fila marcada como
  // completada sin respaldos.
  const subAntes = await subirFotoStorage(auth, recordatorio_id, 'antes', foto_antes);
  if (subAntes.error) return res.status(500).json({ error: subAntes.error });
  const subDespues = await subirFotoStorage(auth, recordatorio_id, 'despues', foto_despues);
  if (subDespues.error) return res.status(500).json({ error: subDespues.error });

  const ahora = new Date().toISOString();
  const update = {
    completado:       true,
    completado_en:    ahora,
    foto_antes_url:   subAntes.url,
    foto_despues_url: subDespues.url,
    maestro_nombre:   nombreLimpio,
    maestro_rut:      rutLimpio,
  };
  const { error: updErr } = await auth.adminClient
    .from('recordatorios')
    .update(update)
    .eq('id', recordatorio_id);
  if (updErr) {
    console.error('[cliente/accion completar_mantencion] update failed:', updErr);
    return res.status(500).json({ error: 'No se pudo marcar la mantención', detail: updErr.message });
  }
  return res.status(200).json({ ok: true, payload: { recordatorio_id, ...update } });
}

// ── Sprint 11: el cliente crea un caso desde el chat de Vera ───────────────

// Sets de valores válidos según los CHECK constraints de casos_postventa.
const ESTADOS_VALIDOS = new Set([
  'Abierta', 'Asignada', 'Visita programada', 'En diagnóstico',
  'Cotización pendiente', 'Cotización rechazada', 'OT emitida',
  'En ejecución', 'QC pendiente', 'QC rechazado', 'Entrega pendiente',
  'Resuelta', 'Cerrada', 'No aplica en terreno', 'Rechazada',
]);
const PRIORIDADES = new Set(['Crítica', 'Alta', 'Media', 'Baja']);
const IMPACTOS    = new Set(['Riesgo seguridad', 'Afecta uso del espacio', 'Solo estético', 'Por determinar']);
const ESPECIALIDADES = new Set(['Terminaciones', 'Instalaciones', 'Estructural']);
const ALCANCES       = new Set(['Terminación', 'Instalación', 'Estructura']);
const TIEMPOS        = new Set(['Desde la entrega', 'Menos de 1 mes', '1 a 6 meses', '6 meses a 1 año', 'Más de 1 año']);
const RESULTADOS_IA  = new Set(['Aplica', 'No aplica', 'Requiere evaluación']);

function pick(value, set) {
  return value && set.has(value) ? value : null;
}

async function handleCrearCaso(auth, body, res) {
  // Inputs (vienen del flujo de Vera). Algunos opcionales según el camino
  // del árbol que tomó el cliente.
  const {
    descripcion,
    recinto_afectado,
    elemento_afectado,
    tiempo_aparicion,
    partida,
    tipo_falla,
    especialidad,
    alcance_responsabilidad,
    plazo_legal_anos,
    resultado_ia,
    impacto_funcional,
    prioridad,
    sla_fecha_limite,
    fecha_visita_tecnica,
    especialista_asignado,
    estado,
    foto,
  } = body;

  const descLimpia = String(descripcion || '').trim();
  if (descLimpia.length < 10 || descLimpia.length > 2000) {
    return res.status(400).json({ error: 'Describí el problema con un poco más de detalle (10 a 2000 caracteres).' });
  }
  if (foto && (typeof foto !== 'string' || !foto.startsWith('data:image/'))) {
    return res.status(400).json({ error: 'Foto inválida (debe ser data URL de imagen)' });
  }
  if (foto && foto.length > MAX_FOTO_BYTES) {
    return res.status(413).json({ error: 'La foto es demasiado grande — comprimila más.' });
  }

  // Datos del cliente: vivienda_id es indispensable. Sin vivienda no podemos
  // ligar el caso a un proyecto/inmobiliaria.
  const { data: cliente, error: cliErr } = await auth.adminClient
    .from('clientes')
    .select('id, nombre_completo, vivienda_id, inmobiliaria_id')
    .eq('id', auth.clienteId)
    .maybeSingle();
  if (cliErr || !cliente) {
    return res.status(500).json({ error: 'Error consultando cliente' });
  }
  if (!cliente.vivienda_id) {
    return res.status(409).json({ error: 'Tu cuenta no tiene una vivienda asociada — pídele a tu inmobiliaria que la registre.' });
  }

  // propietario_id: buscamos cualquier propietario con misma vivienda
  const { data: prop } = await auth.adminClient
    .from('propietarios')
    .select('id')
    .eq('vivienda_id', cliente.vivienda_id)
    .limit(1)
    .maybeSingle();

  // Construimos el INSERT solo con valores que pasan los CHECKs. Los que
  // no son válidos los dejamos NULL (la columna lo permite) o usamos
  // defaults sensatos.
  const estadoFinal = pick(estado, ESTADOS_VALIDOS) || 'Abierta';
  const prioridadFinal = pick(prioridad, PRIORIDADES) || 'Media';
  const impactoFinal = pick(impacto_funcional, IMPACTOS) || 'Por determinar';

  const recintoLimpio = String(recinto_afectado || '').trim().slice(0, 120);
  const elementoLimpio = String(elemento_afectado || '').trim().slice(0, 120);
  const tipoFallaLimpio = String(tipo_falla || '').trim().slice(0, 80);
  const partidaLimpia = String(partida || '').trim().slice(0, 80);
  const especialistaLimpio = String(especialista_asignado || '').trim().slice(0, 120);

  const insertData = {
    estado:                  estadoFinal,
    cliente_id:              cliente.id,
    vivienda_id:             cliente.vivienda_id,
    propietario_id:          prop?.id || null,
    canal_ingreso:           'Chat web',
    descripcion_problema:    descLimpia,
    recinto_afectado:        recintoLimpio || null,
    elemento_afectado:       elementoLimpio || null,
    tiempo_aparicion:        pick(tiempo_aparicion, TIEMPOS),
    partida:                 partidaLimpia || null,
    tipo_falla:              tipoFallaLimpio || null,
    especialidad:            pick(especialidad, ESPECIALIDADES),
    alcance_responsabilidad: pick(alcance_responsabilidad, ALCANCES),
    plazo_legal_anos:        Number.isInteger(plazo_legal_anos) ? plazo_legal_anos : null,
    resultado_ia:            pick(resultado_ia, RESULTADOS_IA),
    prioridad:               prioridadFinal,
    impacto_funcional:       impactoFinal,
    origen_raiz:             'Por determinar',
    especialista_asignado:   especialistaLimpio || null,
    fecha_visita_tecnica:    fecha_visita_tecnica && /^\d{4}-\d{2}-\d{2}$/.test(fecha_visita_tecnica)
                               ? fecha_visita_tecnica : null,
    sla_fecha_limite:        sla_fecha_limite && /^\d{4}-\d{2}-\d{2}$/.test(sla_fecha_limite)
                               ? sla_fecha_limite : null,
  };

  const { data: nuevo, error: insErr } = await auth.adminClient
    .from('casos_postventa')
    .insert(insertData)
    .select('id, folio')
    .maybeSingle();
  if (insErr || !nuevo) {
    console.error('[cliente/accion crear_caso] insert failed:', insErr);
    return res.status(500).json({ error: 'No se pudo crear el caso', detail: insErr?.message });
  }

  // Foto opcional: subir a Storage y guardar la URL en fotos_urls (array text)
  if (foto) {
    const decoded = decodificarDataUrlImagen(foto);
    if (decoded) {
      const path = `${nuevo.id}/0.${decoded.ext}`;
      const { error: upErr } = await auth.adminClient.storage
        .from('casos-fotos')
        .upload(path, decoded.buffer, { contentType: decoded.contentType, upsert: true });
      if (!upErr) {
        const { data: pub } = auth.adminClient.storage
          .from('casos-fotos')
          .getPublicUrl(path);
        if (pub?.publicUrl) {
          await auth.adminClient
            .from('casos_postventa')
            .update({ fotos_urls: [pub.publicUrl] })
            .eq('id', nuevo.id);
        }
      } else {
        // No bloqueamos por foto fallida — el caso ya se creó. Logueamos.
        console.warn('[cliente/accion crear_caso] foto upload failed:', upErr);
      }
    }
  }

  return res.status(200).json({
    ok: true,
    payload: {
      id:     nuevo.id,
      folio:  nuevo.folio,
      estado: estadoFinal,
    },
  });
}

// ── Sprint 13.1: cliente reagenda la visita programada ────────────────────

// Estados en los que el cliente puede reagendar la fecha asociada al caso.
// Cubre la visita del supervisor (Visita programada / Asignada) y la del
// maestro (OT emitida). Una vez en ejecución/QC el cliente no puede mover
// la fecha — eso lo coordina el supervisor con el maestro.
const ESTADOS_REAGENDABLES = new Set(['Visita programada', 'Asignada', 'OT emitida']);

async function handleReagendar(auth, body, res) {
  const { fecha_iso } = body;
  if (typeof fecha_iso !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(fecha_iso)) {
    return res.status(400).json({ error: 'fecha_iso inválida (debe ser ISO 8601)' });
  }
  const nuevaFecha = new Date(fecha_iso);
  if (isNaN(nuevaFecha.getTime())) {
    return res.status(400).json({ error: 'fecha_iso no parseable' });
  }
  // Mínimo 2 días de anticipación, máximo 60 días
  const ahora = new Date();
  const minMs = ahora.getTime() + 2 * 86400000;
  const maxMs = ahora.getTime() + 60 * 86400000;
  if (nuevaFecha.getTime() < minMs) {
    return res.status(400).json({ error: 'La nueva fecha debe ser al menos 2 días después de hoy.' });
  }
  if (nuevaFecha.getTime() > maxMs) {
    return res.status(400).json({ error: 'La nueva fecha no puede ser más allá de 60 días.' });
  }

  if (!ESTADOS_REAGENDABLES.has(auth.caso.estado)) {
    return res.status(409).json({
      error: `No se puede reagendar un caso en estado "${auth.caso.estado}". Solo aplica antes de la visita técnica.`,
    });
  }

  const fechaSoloDia = fecha_iso.slice(0, 10);
  if (auth.caso.fecha_visita_tecnica === fechaSoloDia) {
    return res.status(409).json({ error: 'La nueva fecha es la misma que la actual.' });
  }

  // Update del caso
  const { error: updErr } = await auth.adminClient
    .from('casos_postventa')
    .update({ fecha_visita_tecnica: fechaSoloDia })
    .eq('id', auth.caso.id);
  if (updErr) {
    console.error('[cliente/accion reagendar] update failed:', updErr);
    return res.status(500).json({ error: 'No se pudo guardar la nueva fecha', detail: updErr.message });
  }

  // Notificación al supervisor (best-effort: si falla, igual confirmamos al
  // cliente porque la fecha ya está actualizada en el caso).
  if (auth.caso.supervisor_id) {
    const { data: cli } = await auth.adminClient
      .from('clientes')
      .select('nombre_completo')
      .eq('id', auth.clienteId)
      .maybeSingle();
    const nombreCliente = cli?.nombre_completo || 'El propietario';
    const fechaTxt = nuevaFecha.toLocaleDateString('es-CL', {
      weekday: 'long', day: 'numeric', month: 'long',
    });
    const horaTxt = nuevaFecha.toLocaleTimeString('es-CL', {
      hour: '2-digit', minute: '2-digit', hour12: false,
    });
    const folio = auth.caso.folio || auth.caso.id.slice(0, 6);
    const { error: notifErr } = await auth.adminClient
      .from('notificaciones')
      .insert({
        destinatario_id: auth.caso.supervisor_id,
        tipo:            'visita_reprogramada',
        titulo:          `Visita reprogramada · ${folio}`,
        cuerpo:          `${nombreCliente} reagendó la visita técnica para el ${fechaTxt} a las ${horaTxt}.`,
        link:            `/casos/${auth.caso.id}`,
        caso_id:         auth.caso.id,
      });
    if (notifErr) {
      // Logueamos pero no bloqueamos al cliente
      console.warn('[cliente/accion reagendar] notif insert failed:', notifErr.message);
    }
  }

  return res.status(200).json({
    ok: true,
    payload: { caso_id: auth.caso.id, fecha_visita_tecnica: fechaSoloDia },
  });
}

// ── Sprint 14 / Bloque B: solicitar cotización a proveedores ─────────────
// El cliente abre una solicitud para que proveedores certificados de su
// ciudad coticen una mantención específica. La solicitud se inserta en
// `solicitudes_cotizacion` y notificaremos a los proveedores matcheados
// (mismo categoría + mismo ciudad) por email cuando esté el portal proveedor.
//
// Por ahora solo creamos la solicitud y devolvemos cuántos proveedores
// matchearon, para que el cliente sepa expectativa de respuesta.
async function handleSolicitarCotizacion(auth, body, res) {
  const { recordatorio_id, descripcion, fotos_urls } = body;
  if (!recordatorio_id || typeof recordatorio_id !== 'string') {
    return res.status(400).json({ error: 'Falta recordatorio_id' });
  }
  if (!descripcion || typeof descripcion !== 'string' || descripcion.trim().length < 10) {
    return res.status(400).json({ error: 'La descripción del problema es obligatoria (mínimo 10 caracteres)' });
  }
  if (descripcion.length > 2000) {
    return res.status(400).json({ error: 'Descripción muy larga (máx 2000 caracteres)' });
  }

  // 1. Cargar recordatorio + tipo + vivienda del cliente para validar
  //    ownership y obtener mantencion_tipo_id + ciudad.
  const { data: rec, error: recErr } = await auth.adminClient
    .from('recordatorios')
    .select('id, propietario_id, mantencion_tipo:mantencion_tipos(id, nombre, categoria)')
    .eq('id', recordatorio_id)
    .single();
  if (recErr || !rec) {
    return res.status(404).json({ error: 'Recordatorio no encontrado' });
  }

  // Verificar que el recordatorio pertenezca a la vivienda del cliente
  const { data: prop } = await auth.adminClient
    .from('propietarios').select('vivienda_id').eq('id', rec.propietario_id).single();
  const { data: cli } = await auth.adminClient
    .from('clientes').select('vivienda_id').eq('id', auth.clienteId).single();
  if (!prop || !cli || prop.vivienda_id !== cli.vivienda_id) {
    return res.status(403).json({ error: 'Este recordatorio no es de tu vivienda' });
  }

  // 2. Resolver ciudad de la vivienda (para matching geográfico)
  const { data: viv } = await auth.adminClient
    .from('viviendas').select('ciudad').eq('id', cli.vivienda_id).single();
  const ciudadCliente = (viv?.ciudad || '').trim() || null;

  // 3. Verificar que no haya una solicitud abierta ya para este recordatorio
  const { data: existente } = await auth.adminClient
    .from('solicitudes_cotizacion')
    .select('id, estado')
    .eq('recordatorio_id', recordatorio_id)
    .in('estado', ['abierta', 'con_propuestas'])
    .maybeSingle();
  if (existente) {
    return res.status(409).json({
      error: 'Ya tienes una solicitud abierta para esta mantención',
      solicitud_id: existente.id,
    });
  }

  // 4. Crear la solicitud
  const fotos = Array.isArray(fotos_urls) ? fotos_urls.slice(0, 5) : [];
  const { data: nueva, error: insErr } = await auth.adminClient
    .from('solicitudes_cotizacion')
    .insert({
      cliente_id:        auth.clienteId,
      recordatorio_id:   recordatorio_id,
      mantencion_tipo_id: rec.mantencion_tipo?.id || null,
      descripcion:       descripcion.trim(),
      fotos_urls:        fotos,
      ciudad:            ciudadCliente,
      estado:            'abierta',
    })
    .select('id')
    .single();
  if (insErr) {
    console.error('[cliente/accion solicitar_cotizacion]', insErr);
    return res.status(500).json({ error: 'No se pudo crear la solicitud', detail: insErr.message });
  }

  // 5. Contar proveedores que van a recibir la solicitud (matching por
  //    ciudad + especialidad + certificado=true + activo=true). Si la
  //    categoría no matchea ninguno, igual queda creada — el cliente verá
  //    que llegaron 0 propuestas y puede actuar (cancelar o reformular).
  let matchProveedores = 0;
  if (rec.mantencion_tipo?.categoria) {
    const { data: matches } = await auth.adminClient
      .from('proveedor_especialidades')
      .select('proveedor_id, proveedores!inner(certificado, activo, ciudad)')
      .eq('categoria', rec.mantencion_tipo.categoria)
      .eq('proveedores.certificado', true)
      .eq('proveedores.activo', true);
    if (Array.isArray(matches)) {
      matchProveedores = ciudadCliente
        ? matches.filter(m => (m.proveedores?.ciudad || '').toLowerCase() === ciudadCliente.toLowerCase()).length
        : matches.length;
    }
  }

  return res.status(201).json({
    ok: true,
    solicitud_id:        nueva.id,
    proveedores_match:   matchProveedores,
    mantencion_categoria: rec.mantencion_tipo?.categoria || null,
  });
}

// ── Sprint 14 / Bloque D: cliente adjudica una propuesta ─────────────────
// El cliente elige una propuesta de la lista de cotizaciones y la adjudica.
// El trigger BD `on_adjudicacion_solicitud` se encarga de:
//   - Cambiar estado de la solicitud a 'adjudicada'
//   - Marcar propuesta ganadora como 'adjudicada' y las demás como 'rechazada'
// Acá solo validamos ownership y disparamos el UPDATE.
async function handleAdjudicarPropuesta(auth, body, res) {
  const { solicitud_id, propuesta_id } = body;
  if (!solicitud_id || typeof solicitud_id !== 'string') {
    return res.status(400).json({ error: 'Falta solicitud_id' });
  }
  if (!propuesta_id || typeof propuesta_id !== 'string') {
    return res.status(400).json({ error: 'Falta propuesta_id' });
  }

  // 1. Validar que la solicitud sea del cliente y esté abierta/con_propuestas
  const { data: sol, error: errS } = await auth.adminClient
    .from('solicitudes_cotizacion')
    .select('id, cliente_id, estado, proveedor_adjudicado')
    .eq('id', solicitud_id)
    .single();
  if (errS || !sol) {
    return res.status(404).json({ error: 'Solicitud no encontrada' });
  }
  if (sol.cliente_id !== auth.clienteId) {
    return res.status(403).json({ error: 'Esta solicitud no es tuya' });
  }
  if (sol.estado === 'adjudicada') {
    return res.status(409).json({ error: 'Esta solicitud ya está adjudicada' });
  }
  if (sol.estado !== 'con_propuestas' && sol.estado !== 'abierta') {
    return res.status(409).json({ error: `No se puede adjudicar en estado "${sol.estado}"` });
  }

  // 2. Validar que la propuesta sea de esa solicitud y esté enviada
  const { data: prop, error: errP } = await auth.adminClient
    .from('propuestas_cotizacion')
    .select('id, proveedor_id, estado, solicitud_id')
    .eq('id', propuesta_id)
    .single();
  if (errP || !prop) {
    return res.status(404).json({ error: 'Propuesta no encontrada' });
  }
  if (prop.solicitud_id !== solicitud_id) {
    return res.status(400).json({ error: 'La propuesta no pertenece a esa solicitud' });
  }
  if (prop.estado !== 'enviada') {
    return res.status(409).json({ error: `Esta propuesta está en estado "${prop.estado}", no se puede adjudicar` });
  }

  // 3. Disparar adjudicación. El trigger BD se encarga del resto:
  //    estado='adjudicada', adjudicada_at=NOW(), propuestas updated.
  const { error: updErr } = await auth.adminClient
    .from('solicitudes_cotizacion')
    .update({ proveedor_adjudicado: prop.proveedor_id })
    .eq('id', solicitud_id);
  if (updErr) {
    console.error('[cliente/accion adjudicar_propuesta]', updErr);
    return res.status(500).json({ error: 'No se pudo adjudicar', detail: updErr.message });
  }

  // 4. Notificar al proveedor ganador (best-effort: no bloquea la adjudicación)
  //    Sprint 14.6: email con detalle de la solicitud + datos de contacto del
  //    cliente para que el proveedor pueda coordinar el trabajo.
  try {
    // Cargar todos los datos de una vez para armar el email
    const [{ data: proveedor }, { data: solDetalle }, { data: propDetalle }, { data: cliente }] = await Promise.all([
      auth.adminClient
        .from('proveedores')
        .select('nombre, email')
        .eq('id', prop.proveedor_id)
        .maybeSingle(),
      auth.adminClient
        .from('solicitudes_cotizacion')
        .select('inmobiliaria_id, mantencion_tipo:mantencion_tipos(nombre)')
        .eq('id', solicitud_id)
        .maybeSingle(),
      auth.adminClient
        .from('propuestas_cotizacion')
        .select('monto_clp, plazo_dias')
        .eq('id', propuesta_id)
        .maybeSingle(),
      auth.adminClient
        .from('clientes')
        .select('nombre_completo, email, telefono, vivienda:viviendas(direccion)')
        .eq('id', auth.clienteId)
        .maybeSingle(),
    ]);

    if (proveedor?.email && solDetalle?.inmobiliaria_id) {
      await sendNotif(auth.adminClient, {
        inmobiliaria_id:    solDetalle.inmobiliaria_id,
        tipo_key:           'propuesta_adjudicada_proveedor',
        destinatario_email: proveedor.email,
        vars: {
          nombre_proveedor: proveedor.nombre || '',
          mantencion:       solDetalle.mantencion_tipo?.nombre || 'mantención',
          monto:            fmtCLP(propDetalle?.monto_clp || 0),
          plazo_dias:       propDetalle?.plazo_dias || '—',
          nombre_cliente:   cliente?.nombre_completo || '',
          email_cliente:    cliente?.email || '—',
          telefono_cliente: cliente?.telefono || '—',
          direccion:        cliente?.vivienda?.direccion || '—',
        },
      });
    }
  } catch (e) {
    // Best-effort: si falla la notificación, no rompemos la adjudicación.
    console.warn('[adjudicar_propuesta] sendNotif error (non-fatal):', e?.message);
  }

  return res.status(200).json({
    ok: true,
    solicitud_id,
    propuesta_id,
    proveedor_adjudicado: prop.proveedor_id,
  });
}

// ── Sprint 14 / Bloque F: cliente cierra cotización con rating ────────────
// Después de que el proveedor hizo el trabajo, el cliente cierra la
// solicitud y deja una nota 1-5 + comentario opcional. El trigger BD
// `on_solicitud_cerrada` recalcula proveedores.rating + trabajos_count.
async function handleCerrarCotizacion(auth, body, res) {
  const { solicitud_id, rating, comentario } = body;
  if (!solicitud_id || typeof solicitud_id !== 'string') {
    return res.status(400).json({ error: 'Falta solicitud_id' });
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'rating debe ser entero entre 1 y 5' });
  }
  if (comentario !== undefined && comentario !== null && typeof comentario !== 'string') {
    return res.status(400).json({ error: 'comentario debe ser string si se envía' });
  }
  if (typeof comentario === 'string' && comentario.length > 1000) {
    return res.status(400).json({ error: 'comentario muy largo (máx 1000)' });
  }

  // Validar ownership y estado
  const { data: sol, error: errS } = await auth.adminClient
    .from('solicitudes_cotizacion')
    .select('id, cliente_id, estado, proveedor_adjudicado, cerrada_at')
    .eq('id', solicitud_id)
    .single();
  if (errS || !sol) {
    return res.status(404).json({ error: 'Solicitud no encontrada' });
  }
  if (sol.cliente_id !== auth.clienteId) {
    return res.status(403).json({ error: 'Esta solicitud no es tuya' });
  }
  if (sol.estado !== 'adjudicada') {
    return res.status(409).json({ error: 'Solo puedes calificar solicitudes adjudicadas' });
  }
  if (sol.cerrada_at) {
    return res.status(409).json({ error: 'Esta solicitud ya está cerrada' });
  }
  if (!sol.proveedor_adjudicado) {
    return res.status(400).json({ error: 'No hay proveedor adjudicado para calificar' });
  }

  // El trigger BD recalcula proveedores.rating + trabajos_count.
  const { error: updErr } = await auth.adminClient
    .from('solicitudes_cotizacion')
    .update({
      cerrada_at:        new Date().toISOString(),
      rating_cliente:    rating,
      comentario_cliente: comentario?.trim() || null,
    })
    .eq('id', solicitud_id);
  if (updErr) {
    console.error('[cliente/accion cerrar_cotizacion]', updErr);
    return res.status(500).json({ error: 'No se pudo cerrar', detail: updErr.message });
  }

  return res.status(200).json({ ok: true, solicitud_id });
}

// ── Sprint 13.2: cliente descarga un documento de su vivienda/proyecto ────

async function handleDescargarDocumento(auth, body, res) {
  const { documento_id } = body;
  if (typeof documento_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(documento_id)) {
    return res.status(400).json({ error: 'documento_id inválido' });
  }

  const { data: cliente } = await auth.adminClient
    .from('clientes')
    .select('inmobiliaria_id, vivienda_id, vivienda:viviendas(proyecto_edificio)')
    .eq('id', auth.clienteId)
    .maybeSingle();
  if (!cliente?.vivienda_id) {
    return res.status(403).json({ error: 'Tu cuenta no tiene una vivienda asociada' });
  }

  const { data: doc, error } = await auth.adminClient
    .from('planos')
    .select('id, inmobiliaria_id, vivienda_id, proyecto_edificio, storage_path, nombre')
    .eq('id', documento_id)
    .maybeSingle();
  if (error) {
    console.error('[cliente/accion descargar_documento] lookup:', error);
    return res.status(500).json({ error: 'Error consultando documento' });
  }
  if (!doc) return res.status(404).json({ error: 'Documento no encontrado' });

  // Ownership: misma inmobiliaria + (vivienda específica del cliente O genérico del proyecto)
  const proyecto = cliente.vivienda?.proyecto_edificio || null;
  const ownVivienda = doc.vivienda_id === cliente.vivienda_id;
  const ownProyecto = doc.vivienda_id == null && doc.proyecto_edificio === proyecto;
  if (doc.inmobiliaria_id !== cliente.inmobiliaria_id || (!ownVivienda && !ownProyecto)) {
    console.warn('[cliente/accion descargar_documento] doc ajeno:', { documento_id, clienteId: auth.clienteId });
    return res.status(403).json({ error: 'No tienes acceso a este documento' });
  }

  const { data: signed, error: sigErr } = await auth.adminClient.storage
    .from('planos')
    .createSignedUrl(doc.storage_path, 3600);
  if (sigErr || !signed?.signedUrl) {
    console.error('[cliente/accion descargar_documento] signed URL:', sigErr);
    return res.status(500).json({ error: 'No se pudo generar el link de descarga' });
  }

  return res.status(200).json({
    ok: true,
    payload: { url: signed.signedUrl, nombre: doc.nombre },
  });
}

// ── Sprint 14.7 / Art. 20 GDPR: portabilidad de datos ──────────────────────
// El cliente descarga TODA su info en formato JSON. Incluye:
//   - perfil (cliente + vivienda + inmobiliaria)
//   - casos de postventa con eventos y firmas
//   - recordatorios de mantención
//   - solicitudes/propuestas de cotización + ratings dejados
//   - lista de documentos (con metadata; los archivos se descargan aparte
//     vía descargar_documento o desde el portal — no inline en el JSON
//     porque pueden ser MB y exceder el límite del body de Vercel).
//
// Devuelve directamente el JSON (no link a Storage) — el cliente lo guarda
// como archivo desde el browser. Operación rara y sin batching, así que
// no es problema de costo.
async function handleExportarDatos(auth, body, res) {
  const cliente_id = auth.clienteId;

  const [
    { data: cliente },
    { data: casos },
    { data: recordatorios },
    { data: solicitudes },
  ] = await Promise.all([
    auth.adminClient
      .from('clientes')
      .select(`
        id, rut, nombre_completo, telefono, email, fecha_escritura, notas,
        inmobiliaria_id, created_at, onboarded_at, notif_prefs,
        vivienda:viviendas(id, codigo_vivienda, direccion, proyecto_edificio, fecha_entrega),
        inmobiliaria:inmobiliarias(id, nombre_empresa)
      `)
      .eq('id', cliente_id)
      .maybeSingle(),
    auth.adminClient
      .from('casos_postventa')
      .select(`
        id, folio, descripcion_problema, partida, criticidad, estado,
        fecha_reporte, fecha_cierre, recepcion_aprobada, recepcion_fecha,
        recepcion_obs, eval_general_nota, eval_maestro_nota, eval_supervisor_nota,
        cotizacion_costo_clp, cotizacion_fecha
      `)
      .eq('cliente_id', cliente_id)
      .order('fecha_reporte', { ascending: false }),
    auth.adminClient
      .from('recordatorios_mantencion')
      .select(`
        id, fecha_programada, completada_at, completada_obs,
        mantencion_tipo:mantencion_tipos(nombre, categoria, frecuencia_meses)
      `)
      .eq('cliente_id', cliente_id)
      .order('fecha_programada', { ascending: false }),
    auth.adminClient
      .from('solicitudes_cotizacion')
      .select(`
        id, estado, descripcion, created_at, adjudicada_at, cerrada_at,
        rating_cliente, comentario_cliente,
        mantencion_tipo:mantencion_tipos(nombre, categoria),
        propuestas:propuestas_cotizacion(
          id, monto_clp, plazo_dias, garantia_meses, detalle, estado, created_at,
          proveedor:proveedores(nombre, ciudad)
        )
      `)
      .eq('cliente_id', cliente_id)
      .order('created_at', { ascending: false }),
  ]);

  if (!cliente) {
    return res.status(404).json({ error: 'No se encontró tu perfil' });
  }

  // Documentos visibles para esta vivienda — query separada porque depende
  // de campos del cliente recién resueltos (vivienda_id + proyecto_edificio).
  let docsVisibles = [];
  if (cliente.vivienda?.id) {
    const proyecto = cliente.vivienda?.proyecto_edificio || null;
    const orFilter = proyecto
      ? `vivienda_id.eq.${cliente.vivienda.id},and(vivienda_id.is.null,proyecto_edificio.eq.${proyecto})`
      : `vivienda_id.eq.${cliente.vivienda.id}`;
    const { data: docs } = await auth.adminClient
      .from('planos')
      .select('id, nombre, tipo, fecha_subida')
      .eq('inmobiliaria_id', cliente.inmobiliaria_id)
      .or(orFilter);
    docsVisibles = docs || [];
  }

  const exportPayload = {
    metadata: {
      generado_at: new Date().toISOString(),
      version:     '1.0',
      art_gdpr:    'Art. 20 RGPD · Art. 12 Ley 19.628',
      formato:     'JSON estructurado',
      nota:        'Este archivo contiene todos tus datos personales tratados por Vera.ia. Los documentos en sí (planos, garantías) se descargan desde el portal por su ID.',
    },
    perfil:       cliente,
    casos:        casos || [],
    mantenciones: recordatorios || [],
    cotizaciones: solicitudes || [],
    documentos:   docsVisibles,
  };

  return res.status(200).json({
    ok: true,
    payload: exportPayload,
    sugerencia_filename: `vera-mis-datos-${new Date().toISOString().slice(0, 10)}.json`,
  });
}

// ── Sprint 14.7 / Art. 17 GDPR: borrado self-service con período de gracia ─
// Marca `borrado_solicitado_at = NOW()`. La API de auth bloquea login en ese
// estado. Tras 30 días, el cron de recordatorio anonimiza la fila (no DELETE
// porque hay FKs en casos/cotizaciones que la inmobiliaria necesita para
// historial). El cliente puede revertir el borrado contactando soporte
// dentro de los 30 días.
async function handleSolicitarBorrado(auth, body, res) {
  const { motivo, confirmar } = body;
  if (confirmar !== 'ELIMINAR') {
    return res.status(400).json({
      error: 'Para confirmar la eliminación, envía confirmar:"ELIMINAR".',
    });
  }
  if (motivo !== undefined && motivo !== null && typeof motivo !== 'string') {
    return res.status(400).json({ error: 'motivo debe ser string si se envía' });
  }
  if (typeof motivo === 'string' && motivo.length > 500) {
    return res.status(400).json({ error: 'motivo muy largo (máx 500)' });
  }

  // Verificar que no esté ya en proceso o anonimizado
  const { data: actual } = await auth.adminClient
    .from('clientes')
    .select('borrado_solicitado_at, anonimizado_at')
    .eq('id', auth.clienteId)
    .single();
  if (actual?.anonimizado_at) {
    return res.status(409).json({ error: 'Tu cuenta ya fue eliminada permanentemente.' });
  }
  if (actual?.borrado_solicitado_at) {
    return res.status(409).json({ error: 'Ya solicitaste el borrado. Tu cuenta se eliminará a los 30 días.' });
  }

  const ahora = new Date().toISOString();
  const { error: updErr } = await auth.adminClient
    .from('clientes')
    .update({
      borrado_solicitado_at: ahora,
      borrado_motivo:        motivo?.trim() || null,
    })
    .eq('id', auth.clienteId);
  if (updErr) {
    console.error('[cliente/accion solicitar_borrado]', updErr);
    return res.status(500).json({ error: 'No se pudo registrar el borrado', detail: updErr.message });
  }

  // Invalidar todos los magic links pendientes para este cliente
  // (best-effort, no bloquea la operación)
  try {
    await auth.adminClient
      .from('cliente_magic_links')
      .delete()
      .eq('cliente_id', auth.clienteId);
  } catch (_) { /* no-op */ }

  return res.status(200).json({
    ok: true,
    borrado_solicitado_at: ahora,
    purga_estimada_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    mensaje: 'Tu cuenta se eliminará permanentemente en 30 días. Si te arrepientes antes, escríbenos a contacto@ia-vera.com.',
  });
}

// ── Sprint 14.8 / Art. 18 GDPR: limitación del tratamiento ────────────────
// El cliente quiere que sus datos NO sean procesados activamente sin
// borrarlos. Diferencias con Art. 17 (borrado):
//   - Sus datos se mantienen visibles para él (Art. 15 sigue vigente).
//   - Sus datos se mantienen para la inmobiliaria (historial de garantías).
//   - PERO: no recibe notificaciones automáticas (cron mantenciones,
//     emails de marketplace, etc), no aparece en sugerencias del
//     asistente IA, no es target de campañas comerciales internas.
// Es reversible — el cliente puede pedir revertir en cualquier momento.
async function handleLimitarTratamiento(auth, body, res) {
  const { motivo } = body;
  if (motivo !== undefined && motivo !== null && typeof motivo !== 'string') {
    return res.status(400).json({ error: 'motivo debe ser string si se envía' });
  }
  if (typeof motivo === 'string' && motivo.length > 500) {
    return res.status(400).json({ error: 'motivo muy largo (máx 500)' });
  }

  const { data: actual } = await auth.adminClient
    .from('clientes')
    .select('tratamiento_limitado_at, borrado_solicitado_at, anonimizado_at')
    .eq('id', auth.clienteId)
    .single();
  if (actual?.anonimizado_at) {
    return res.status(409).json({ error: 'Tu cuenta está anonimizada.' });
  }
  if (actual?.borrado_solicitado_at) {
    return res.status(409).json({ error: 'Tu cuenta está en proceso de borrado, no se puede limitar.' });
  }
  if (actual?.tratamiento_limitado_at) {
    return res.status(409).json({ error: 'Tu cuenta ya tiene el procesamiento limitado.' });
  }

  const { error: updErr } = await auth.adminClient
    .from('clientes')
    .update({
      tratamiento_limitado_at:     new Date().toISOString(),
      tratamiento_limitado_motivo: motivo?.trim() || null,
    })
    .eq('id', auth.clienteId);
  if (updErr) {
    console.error('[cliente/accion limitar_tratamiento]', updErr);
    return res.status(500).json({ error: 'No se pudo limitar', detail: updErr.message });
  }

  return res.status(200).json({
    ok: true,
    mensaje: 'El procesamiento activo de tus datos quedó pausado. Sigues pudiendo ver tus datos y revertir esto cuando quieras.',
  });
}

async function handleRevertirLimitacion(auth, body, res) {
  const { error: updErr } = await auth.adminClient
    .from('clientes')
    .update({
      tratamiento_limitado_at:     null,
      tratamiento_limitado_motivo: null,
    })
    .eq('id', auth.clienteId);
  if (updErr) {
    console.error('[cliente/accion revertir_limitacion]', updErr);
    return res.status(500).json({ error: 'No se pudo revertir', detail: updErr.message });
  }
  return res.status(200).json({
    ok: true,
    mensaje: 'Reactivamos el procesamiento normal de tus datos.',
  });
}

// ── Router ─────────────────────────────────────────────────────────────────

const TIPOS_CASO = ['recepcion', 'firma', 'evaluacion', 'reagendar'];
const TIPOS_CLIENTE = ['completar_onboarding', 'completar_mantencion', 'crear_caso', 'descargar_documento', 'solicitar_cotizacion', 'adjudicar_propuesta', 'cerrar_cotizacion', 'exportar_datos', 'solicitar_borrado', 'limitar_tratamiento', 'revertir_limitacion'];
const TIPOS_VALIDOS = [...TIPOS_CASO, ...TIPOS_CLIENTE];

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body = readBody(req);
  const { tipo, caso_id } = body;

  if (!TIPOS_VALIDOS.includes(tipo)) {
    return res.status(400).json({ error: `\`tipo\` debe ser uno de: ${TIPOS_VALIDOS.join(', ')}` });
  }

  // Acciones sobre un caso → autorizarCaso (chequea ownership del caso)
  if (TIPOS_CASO.includes(tipo)) {
    const auth = await autorizarCaso(req, caso_id);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    if (tipo === 'recepcion')  return handleRecepcion(auth, body, res);
    if (tipo === 'firma')      return handleFirma(auth, body, res);
    if (tipo === 'evaluacion') return handleEvaluacion(auth, body, res);
    if (tipo === 'reagendar')  return handleReagendar(auth, body, res);
  }

  // Acciones a nivel cliente → solo autenticar (chequeo de ownership por handler)
  const auth = autenticar(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
  if (tipo === 'completar_onboarding') return handleCompletarOnboarding(auth, res);
  if (tipo === 'completar_mantencion') return handleCompletarMantencion(auth, body, res);
  if (tipo === 'crear_caso')           return handleCrearCaso(auth, body, res);
  if (tipo === 'descargar_documento')  return handleDescargarDocumento(auth, body, res);
  if (tipo === 'solicitar_cotizacion') return handleSolicitarCotizacion(auth, body, res);
  if (tipo === 'adjudicar_propuesta')  return handleAdjudicarPropuesta(auth, body, res);
  if (tipo === 'cerrar_cotizacion')    return handleCerrarCotizacion(auth, body, res);
  if (tipo === 'exportar_datos')       return handleExportarDatos(auth, body, res);
  if (tipo === 'solicitar_borrado')    return handleSolicitarBorrado(auth, body, res);
  if (tipo === 'limitar_tratamiento')  return handleLimitarTratamiento(auth, body, res);
  if (tipo === 'revertir_limitacion')  return handleRevertirLimitacion(auth, body, res);
};

// completar_mantencion sube 2 fotos en base64 (cap 1.5MB c/u) + nombre + RUT.
// Subimos el límite del body parser desde el default 1MB para que entre.
module.exports.config = {
  api: {
    bodyParser: {
      sizeLimit: '4mb',
    },
  },
};
