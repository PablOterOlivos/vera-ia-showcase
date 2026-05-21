// Vera.ia · Service Worker minimal
// Estrategia: cache-first para assets estáticos, network-first para HTML/API.
// Versionado por hash en el nombre del cache para invalidar al deploy.

// IMPORTANTE: bumpear esto en cada deploy con cambios de assets para invalidar cache.
// v14 (21 may 2026) — admin dashboard caía al fallback `solicitudes`
// porque pedía columna `titulo` que no existe en `casos_postventa`.
// Query corregido para usar `descripcion_problema` y normalizar en JS.
const CACHE_VERSION = 'vera-v14-admin-dashboard-cp-titulo';
const STATIC_CACHE  = `${CACHE_VERSION}-static`;

// Assets que se precachean al instalar
const PRECACHE_URLS = [
  '/app',
  '/manifest.json',
  '/vera.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

// ── Install: precache ───────────────────────────────────────────────
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

// ── Activate: limpiar caches viejos ─────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => !k.startsWith(CACHE_VERSION))
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// ── Fetch: estrategias por tipo ─────────────────────────────────────
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Solo manejar mismo origen (evitar interferir con Supabase/Anthropic API)
  if (url.origin !== self.location.origin) return;

  // No cachear POST/PUT/DELETE — solo GET
  if (request.method !== 'GET') return;

  // No cachear API endpoints (siempre van a red)
  if (url.pathname.startsWith('/api/')) return;

  // Estrategia para HTML (navigation): network-first con fallback a cache
  if (request.mode === 'navigate' || request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Guardar copia en cache si OK
          if (response.ok) {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('/app')))
    );
    return;
  }

  // Sprint 15.28 — Estrategia network-first para JS/CSS.
  // Pre-bug import (v7) era stale-while-revalidate: rápido pero bloqueaba
  // deploys nuevos durante 24h+. Durante diagnóstico (v10) fue network-only:
  // perfecto para debug, lento en uso real. Esta versión (v11) balancea:
  // network-first con timeout corto (1.5s), fallback a cache si la red lleva
  // más tiempo o falla. Así un deploy nuevo siempre llega en el primer fetch
  // exitoso, pero si la conexión es lenta cae al cache sin romper la UX.
  if (request.destination === 'script' || request.destination === 'style') {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await Promise.race([
            fetch(request),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error('timeout')), 1500)
            ),
          ]);
          if (networkResponse.ok) {
            const cache = await caches.open(STATIC_CACHE);
            cache.put(request, networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        } catch (_) {
          const cached = await caches.match(request);
          if (cached) return cached;
          // Último recurso: red completa sin timeout
          return fetch(request);
        }
      })()
    );
    return;
  }

  if (
    request.destination === 'image' ||
    request.destination === 'font' ||
    url.pathname.startsWith('/static/media/')
  ) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const networkFetch = fetch(request).then((response) => {
            if (response.ok) cache.put(request, response.clone());
            return response;
          }).catch(() => cached);
          return cached || networkFetch;
        })
      )
    );
  }
});

// ── Push notifications (Web Push) ───────────────────────────────────────
// El servidor envía un payload JSON: { title, body, url, tag }.
// Mostramos la notif y al click navegamos a `url` (típicamente /admin/casos/...).
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; }
  catch (_) { data = { title: 'Vera.ia', body: event.data?.text() || '' }; }

  const title = data.title || 'Vera.ia';
  const options = {
    body:  data.body || '',
    icon:  '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag:   data.tag || 'vera-notif',
    data:  { url: data.url || '/' },
    requireInteraction: data.critico === true, // si es crítico, no se cierra solo
    vibrate: data.critico === true ? [200, 100, 200, 100, 200] : [100, 50, 100],
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      // Si ya hay una ventana abierta de la app, focuseála y navegá.
      for (const w of wins) {
        if (w.url.includes(self.location.origin)) {
          w.focus();
          if ('navigate' in w) return w.navigate(targetUrl).catch(() => {});
        }
      }
      // Si no hay ventana abierta, abre una nueva.
      return self.clients.openWindow(targetUrl);
    })
  );
});
