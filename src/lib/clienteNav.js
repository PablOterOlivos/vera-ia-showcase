// src/lib/clienteNav.js
// SPA navigation para los paneles del cliente: pushState + popstate
// para que el router del App.js reaccione sin recargar la página.
// Reusable desde ClientePanel, ClienteNotifCampana, ClienteCaso, etc.

export function navegarCliente(path) {
  if (typeof window === 'undefined' || !path) return;
  if (path === window.location.pathname) return;
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
