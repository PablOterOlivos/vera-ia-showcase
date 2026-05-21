// MiCuentaMenuCliente — dropdown del cliente (propietario), análogo al
// MiCuentaMenu de ejecutivos pero adaptado a la realidad del cliente:
// - Sin "Cambiar contraseña" (entra con magic link, no tiene password)
// - Sin "Notificaciones" (la tabla notificaciones filtra por destinatario_id
//   de ejecutivos; el cliente no aparece ahí todavía)
// - Sin "Mi perfil" editable (los datos los gestiona la inmobiliaria)
// - Sí incluye toggle de tema (claro/oscuro) directamente en el menú

import React, { useState, useEffect, useRef } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import SoporteModal from '../shared/SoporteModal';
import ClienteMiPerfilModal from './ClienteMiPerfilModal';
import ClientePrefNotifModal from './ClientePrefNotifModal';
import ClienteMisDatosModal from './ClienteMisDatosModal';

export default function MiCuentaMenuCliente() {
  const { cliente, logout } = useClienteAuth();
  const [open, setOpen] = useState(false);
  const [activeModal, setActiveModal] = useState(null); // 'perfil' | 'notif' | 'soporte'
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
    function onEsc(e) { if (e.key === 'Escape') setOpen(false); }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const nombre = cliente?.nombre_completo || 'Propietario';
  const email  = cliente?.email || '';
  const rut    = cliente?.rut || '';
  const vivienda = cliente?.vivienda?.codigo_vivienda
    ? `${cliente.vivienda.codigo_vivienda}${cliente.vivienda.proyecto_edificio ? ' · ' + cliente.vivienda.proyecto_edificio : ''}`
    : '';
  const iniciales = nombre.split(' ').filter(Boolean).slice(0, 2).map(s => s[0]).join('').toUpperCase();

  function abrirModal(name) {
    setActiveModal(name);
    setOpen(false);
  }

  // Shape genérico para SoporteModal (que también lo usan ejecutivos)
  const usuarioSoporte = {
    nombre,
    email,
    rol: 'Propietario',
    organizacion: cliente?.vivienda?.proyecto_edificio || 'Vera.ia',
  };

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {/* Trigger */}
      <button type="button" onClick={() => setOpen(o => !o)}
        style={{
          display: 'flex', alignItems: 'center', gap: 8,
          padding: '4px 10px 4px 4px', border: '0.5px solid var(--border-200)',
          borderRadius: 99, background: 'var(--bg-card)', cursor: 'pointer',
          fontFamily: 'inherit',
        }}
        title="Mi cuenta"
      >
        <span style={{
          width: 28, height: 28, borderRadius: '50%',
          background: 'rgba(255,100,40,0.15)', color: 'var(--vera-orange)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontWeight: 700, fontSize: 11,
        }}>{iniciales || '?'}</span>
        <span style={{ fontSize: 12, color: 'var(--ink-500)' }}>▾</span>
      </button>

      {/* Dropdown */}
      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 6px)', right: 0,
          minWidth: 260, background: 'var(--bg-card)',
          border: '0.5px solid var(--border-200)', borderRadius: 10,
          boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
          zIndex: 9000, overflow: 'hidden',
        }}>
          {/* Header info */}
          <div style={{ padding: '14px 16px 12px', borderBottom: '0.5px solid var(--border-200)' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-strong)', marginBottom: 2 }}>
              {nombre}
            </div>
            {email && (
              <div style={{ fontSize: 11, color: 'var(--ink-400)', marginBottom: 8, wordBreak: 'break-all' }}>
                {email}
              </div>
            )}
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{
                display: 'inline-block', padding: '2px 8px', borderRadius: 99,
                background: 'rgba(255,100,40,0.14)', color: 'var(--vera-orange)',
                fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em',
              }}>Propietario</span>
              {rut && <span style={{ fontSize: 11, color: 'var(--ink-400)' }}>· {rut}</span>}
            </div>
            {vivienda && (
              <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-muted)' }}>
                🏠 {vivienda}
              </div>
            )}
          </div>

          {/* Items */}
          <div style={{ padding: '6px 0' }}>
            <MenuItem icon="👤" label="Mi perfil"      onClick={() => abrirModal('perfil')} />
            <MenuItem icon="🔔" label="Notificaciones" onClick={() => abrirModal('notif')} />
            <MenuItem icon="🔐" label="Mis datos · GDPR" onClick={() => abrirModal('datos')} />
            <MenuItem icon="💬" label="Soporte"        onClick={() => abrirModal('soporte')} />
          </div>

          {/* Logout */}
          <div style={{ borderTop: '0.5px solid var(--border-200)', padding: '6px 0' }}>
            <MenuItem icon="↩" label="Cerrar sesión" onClick={() => { setOpen(false); logout?.(); }} danger />
          </div>
        </div>
      )}

      {/* Modales */}
      {activeModal === 'perfil' && (
        <ClienteMiPerfilModal cliente={cliente} onClose={() => setActiveModal(null)} />
      )}
      {activeModal === 'notif' && (
        <ClientePrefNotifModal onClose={() => setActiveModal(null)} />
      )}
      {activeModal === 'datos' && (
        <ClienteMisDatosModal onClose={() => setActiveModal(null)} />
      )}
      {activeModal === 'soporte' && (
        <SoporteModal usuario={usuarioSoporte} onClose={() => setActiveModal(null)} />
      )}
    </div>
  );
}

function MenuItem({ icon, label, onClick, danger }) {
  const [hover, setHover] = useState(false);
  return (
    <button type="button" onClick={onClick}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: 10,
        padding: '9px 16px', border: 'none', cursor: 'pointer',
        background: hover ? 'var(--bg-muted)' : 'transparent',
        color: danger ? 'var(--sev-critico, #b94545)' : 'var(--text-strong)',
        fontSize: 13, textAlign: 'left', fontFamily: 'inherit',
        transition: 'background 0.1s',
      }}>
      <span style={{ fontSize: 14, width: 18, textAlign: 'center' }}>{icon}</span>
      <span style={{ flex: 1 }}>{label}</span>
    </button>
  );
}
