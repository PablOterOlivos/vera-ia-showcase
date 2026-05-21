// src/lib/pushNotifCliente.js
// Versión del helper de Web Push para el panel cliente. Diferencia
// principal con `pushNotif.js`: el cliente NO usa Supabase Auth, tiene
// JWT custom, así que la suscripción se persiste vía endpoint
// /api/cliente/casos.js (POST action='guardar_push_sub').

const VAPID_PUBLIC_KEY = process.env.REACT_APP_VAPID_PUBLIC_KEY || '';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function pushSoportadoCliente() {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

export async function getEstadoActualCliente() {
  if (!pushSoportadoCliente()) return { soportado: false };
  const permiso = Notification.permission;
  let suscrito = false;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    suscrito = !!sub;
  } catch (_) {}
  return { soportado: true, permiso, suscrito };
}

export async function solicitarPermisoCliente(token) {
  if (!pushSoportadoCliente()) throw new Error('Tu navegador no soporta notificaciones push');
  if (!VAPID_PUBLIC_KEY)        throw new Error('VAPID_PUBLIC_KEY no configurada');
  if (!token)                   throw new Error('Sesión inválida');

  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') {
    throw new Error(permiso === 'denied'
      ? 'Las notificaciones están bloqueadas. Habilitalas en la configuración del navegador.'
      : 'Permiso no otorgado.');
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }
  const json = sub.toJSON();

  const r = await fetch('/api/cliente/casos', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action:  'guardar_push_sub',
      endpoint:   sub.endpoint,
      p256dh_key: json.keys?.p256dh,
      auth_key:   json.keys?.auth,
      user_agent: navigator.userAgent.slice(0, 200),
    }),
  });
  if (!r.ok) {
    const data = await r.json().catch(() => ({}));
    throw new Error(data.error || `HTTP ${r.status}`);
  }
  return { ok: true };
}

export async function desuscribirCliente(token) {
  if (!pushSoportadoCliente()) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      // Marcar inactiva server-side
      try {
        await fetch('/api/cliente/casos', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'desactivar_push_sub', endpoint: sub.endpoint }),
        });
      } catch (_) {}
      await sub.unsubscribe();
    }
  } catch (e) {
    console.warn('[pushNotifCliente]', e?.message);
  }
}
