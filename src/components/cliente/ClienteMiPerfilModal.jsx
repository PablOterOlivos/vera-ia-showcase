// ClienteMiPerfilModal — vista read-only del perfil del propietario.
//
// Los datos del cliente (nombre, email, RUT, vivienda) los gestiona la
// inmobiliaria desde AdminClientes — el propietario no los edita aquí. Si
// detecta un error, contacta a su inmobiliaria.

import { useEffect } from 'react';

export default function ClienteMiPerfilModal({ cliente, onClose }) {
  useEffect(() => {
    function onEsc(e) { if (e.key === 'Escape') onClose?.(); }
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [onClose]);

  const vivienda = cliente?.vivienda?.codigo_vivienda
    ? `${cliente.vivienda.codigo_vivienda}${cliente.vivienda.proyecto_edificio ? ' · ' + cliente.vivienda.proyecto_edificio : ''}`
    : null;

  const Row = ({ label, value }) => (
    <div style={{
      display: 'grid', gridTemplateColumns: '110px 1fr', gap: 12,
      padding: '10px 0', borderBottom: '0.5px solid var(--border-hairline, #ebeae4)',
      alignItems: 'baseline',
    }}>
      <span style={{
        fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)',
        textTransform: 'uppercase', letterSpacing: '0.05em',
      }}>{label}</span>
      <span style={{
        fontSize: 13, color: 'var(--text-strong)', fontWeight: 500,
        wordBreak: 'break-word',
      }}>{value || '—'}</span>
    </div>
  );

  return (
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 9999, padding: 20,
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background: 'var(--bg-card)', borderRadius: 12, padding: 24,
        width: '100%', maxWidth: 420, border: '0.5px solid var(--border-200)',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18, color: 'var(--text-strong)' }}>👤 Mi perfil</h2>
          <button type="button" onClick={onClose}
            style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--ink-400)' }}>✕</button>
        </div>

        <div style={{ marginTop: 4, marginBottom: 16 }}>
          <Row label="Nombre"   value={cliente?.nombre_completo} />
          <Row label="RUT"      value={cliente?.rut} />
          <Row label="Email"    value={cliente?.email} />
          <Row label="Teléfono" value={cliente?.telefono} />
          <Row label="Vivienda" value={vivienda} />
          {cliente?.vivienda?.direccion && (
            <Row label="Dirección" value={cliente.vivienda.direccion} />
          )}
        </div>

        <div style={{
          fontSize: 11.5, color: 'var(--ink-400)', lineHeight: 1.6,
          padding: '12px 14px', background: 'var(--bg-muted)', borderRadius: 8,
        }}>
          Si algún dato está incorrecto, contacta a tu inmobiliaria. Ellos pueden
          actualizarlo desde el panel de administración.
        </div>
      </div>
    </div>
  );
}
