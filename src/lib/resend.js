// lib/resend.js
// Cliente que llama a /api/send-reminder (serverless). La API key vive en el
// servidor — nunca en el bundle del browser.
//
// En dev local sin `vercel dev`, la API route no existe; las funciones loguean
// y resuelven en false para no romper el flujo.

const ENDPOINT = '/api/send-reminder';

async function postReminder(payload) {
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.warn('[resend] fallo envío', res.status, detail);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[resend] error de red', err);
    return false;
  }
}

/**
 * Recordatorio mensual de mantención preventiva.
 * Campos alineados con el esquema real de `mantencion_tipos`
 * (nombre, categoria, mes).
 */
export async function enviarRecordatorioMantencion({
  email,
  nombre,
  nombreMantencion,
  categoria,
  mes,
}) {
  if (!email || !nombre || !nombreMantencion) {
    console.warn('[resend] faltan campos obligatorios para recordatorio');
    return false;
  }
  return postReminder({
    tipo: 'recordatorio_mantencion',
    email,
    nombre,
    nombreMantencion,
    categoria,
    mes,
  });
}

/**
 * Confirmación al propietario cuando se crea una solicitud/caso.
 */
export async function enviarConfirmacionSolicitud({
  email,
  nombre,
  casoId,
  descripcion,
}) {
  if (!email || !nombre) {
    console.warn('[resend] faltan campos obligatorios para confirmación');
    return false;
  }
  return postReminder({
    tipo: 'confirmacion_solicitud',
    email,
    nombre,
    casoId,
    descripcion,
  });
}

/**
 * Notifica al supervisor que se le asignó un nuevo caso.
 */
export async function enviarNotificacionSupervisor({
  email, nombre, casoId, propietario, direccion, partida,
  descripcion, fechaVisita, prioridad,
}) {
  if (!email || !nombre || !propietario) {
    console.warn('[resend] faltan campos obligatorios para notificación supervisor');
    return false;
  }
  return postReminder({
    tipo: 'notificacion_supervisor',
    email, nombre, casoId, propietario, direccion, partida,
    descripcion, fechaVisita, prioridad,
  });
}

// Compat: mantener export anterior para no romper imports legados.
export async function enviarRecordatorio({ email, nombre, partida, accion, fecha }) {
  return enviarRecordatorioMantencion({
    email,
    nombre,
    nombreMantencion: partida,
    categoria: accion,
    mes: null,
  });
}
