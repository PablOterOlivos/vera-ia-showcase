// src/components/cliente/ClienteNotifCampana.jsx
//
// Campana de notificaciones in-app del cliente. Carga vía endpoint
// /api/cliente/casos?view=notif (que valida el JWT custom). Refresca
// cada 60s. Click en una → marcar leída + navegar (si tiene link).
//
// Posicionable como botón con badge en el header del panel cliente.

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { navegarCliente } from '../../lib/clienteNav';
import './ClienteNotifCampana.css';

const REFRESH_MS = 60 * 1000;

function fmtRelative(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const diffMs = Date.now() - d.getTime();
  const m = Math.floor(diffMs / 60000);
  if (m < 1) return 'recién';
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h} h`;
  const dias = Math.floor(h / 24);
  if (dias < 7) return `hace ${dias} d`;
  return d.toLocaleDateString('es-CL', { day: '2-digit', month: 'short' });
}

const ICONO_TIPO = {
  recordatorio_mantencion: '🔔',
  visita_programada:       '📅',
  cotizacion_aprobada:     '✅',
  cotizacion_rechazada:    '❌',
  qc_rechazado:            '🔧',
  caso_critico_nuevo:      '🚨',
};

export default function ClienteNotifCampana({ token, onNavegar = navegarCliente }) {
  const [items, setItems] = useState([]);
  const [noLeidas, setNoLeidas] = useState(0);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  const cargar = useCallback(async () => {
    if (!token) return;
    try {
      const r = await fetch('/api/cliente/casos?view=notif&limit=20', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) return;
      const data = await r.json();
      setItems(data.items || []);
      setNoLeidas(data.no_leidas || 0);
    } catch (e) { /* best-effort */ }
  }, [token]);

  useEffect(() => {
    cargar();
    const id = setInterval(cargar, REFRESH_MS);
    return () => clearInterval(id);
  }, [cargar]);

  // Cerrar al click fuera
  useEffect(() => {
    if (!open) return;
    function onDoc(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  async function marcarLeida(notifId) {
    try {
      await fetch('/api/cliente/casos', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'marcar_notif_leida', id: notifId }),
      });
    } catch (_) {}
  }

  async function marcarTodas() {
    try {
      await fetch('/api/cliente/casos', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'marcar_todas_leidas' }),
      });
      setItems(items.map(n => ({ ...n, leida: true })));
      setNoLeidas(0);
    } catch (_) {}
  }

  function handleClickItem(n) {
    if (!n.leida) {
      marcarLeida(n.id);
      setItems(items.map(it => it.id === n.id ? { ...it, leida: true } : it));
      setNoLeidas(Math.max(0, noLeidas - 1));
    }
    setOpen(false);
    if (n.link && onNavegar) onNavegar(n.link);
  }

  return (
    <div ref={ref} className="cnc-root">
      <button
        type="button"
        className="cnc-btn"
        onClick={() => setOpen(o => !o)}
        title={noLeidas > 0 ? `${noLeidas} sin leer` : 'Notificaciones'}
        aria-label="Notificaciones"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {noLeidas > 0 && (
          <span className="cnc-badge">{noLeidas > 9 ? '9+' : noLeidas}</span>
        )}
      </button>

      {open && (
        <div className="cnc-dropdown">
          <div className="cnc-header">
            <span>Notificaciones</span>
            {noLeidas > 0 && (
              <button type="button" className="cnc-link" onClick={marcarTodas}>
                Marcar todas como leídas
              </button>
            )}
          </div>
          <div className="cnc-list">
            {items.length === 0 ? (
              <div className="cnc-empty">No tienes notificaciones todavía.</div>
            ) : (
              items.map(n => (
                <button
                  key={n.id}
                  type="button"
                  className={`cnc-item${n.leida ? '' : ' cnc-item--unread'}`}
                  onClick={() => handleClickItem(n)}
                >
                  <span className="cnc-icono">{ICONO_TIPO[n.tipo_key] || '📬'}</span>
                  <div className="cnc-body">
                    <div className="cnc-titulo">{n.titulo}</div>
                    {n.mensaje && (
                      <div className="cnc-mensaje">{n.mensaje.split('\n')[0].slice(0, 110)}</div>
                    )}
                    <div className="cnc-fecha">{fmtRelative(n.created_at)}</div>
                  </div>
                  {!n.leida && <span className="cnc-dot" />}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
