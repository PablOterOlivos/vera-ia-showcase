// ClientePrefNotifModal — preferencias de notificación del propietario.
//
// El cliente decide por cada tipo de notificación qué canales recibir
// (email, push web, in-app). Default opt-in: si no toca nada, todos los
// canales están encendidos. El opt-out se persiste en clientes.notif_prefs
// JSONB, y el dispatcher api/_lib/notif-send.js lo respeta.
//
// Tipos visibles para el cliente: solo los que tienen audiencia "cliente"
// en el catálogo. El resto (cotizacion_aprobada, qc_rechazado, etc.) son
// para ejecutivos y no aparecen aquí.

import React, { useState, useEffect, useCallback } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';

// Tipos visibles para el cliente. Mantener en sync con NOTIF_TIPOS del
// frontend (src/lib/notifTipos.js): los que tienen 'cliente' en
// audiencia_default. Hardcodeo aquí para evitar acoplar a la lista admin
// completa.
const TIPOS_CLIENTE = [
  {
    key: 'recordatorio_mantencion',
    icon: '🔔',
    nombre: 'Recordatorios de mantención',
    descripcion: 'Vera te avisa cuando te toca una mantención preventiva del manual CCHC (preview 7 días antes + alarma el día).',
  },
  {
    key: 'visita_programada',
    icon: '📅',
    nombre: 'Visitas técnicas',
    descripcion: 'Confirmación cuando agendamos una visita técnica para resolver tu caso.',
  },
];

const CANALES = [
  { key: 'email', label: 'Email',     descripcion: 'Recibís un correo en tu casilla.' },
  { key: 'push',  label: 'Push',      descripcion: 'Notif al instante en celular o computador (PWA).' },
  { key: 'inapp', label: 'En el portal', descripcion: 'Aparece en la campanita 🔔 dentro de Vera.' },
];

export default function ClientePrefNotifModal({ onClose }) {
  const { fetchAuth } = useClienteAuth();
  const [prefs, setPrefs] = useState({});
  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  // Cargar prefs actuales
  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetchAuth('/api/cliente/casos?view=notif_prefs');
      const data = await r.json();
      if (!r.ok) {
        setError(data.error || 'No se pudieron cargar tus preferencias.');
        return;
      }
      setPrefs(data.prefs || {});
    } catch (e) {
      if (e.message !== 'Sesión expirada') {
        setError('Error de conexión. Intentá de nuevo.');
      }
    } finally {
      setLoading(false);
    }
  }, [fetchAuth]);

  useEffect(() => { cargar(); }, [cargar]);

  // Cerrar con ESC
  useEffect(() => {
    function onEsc(e) { if (e.key === 'Escape') onClose?.(); }
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [onClose]);

  // Resolver el estado actual de un canal: si no está en prefs, default true.
  function estaActivo(tipoKey, canalKey) {
    const cfg = prefs[tipoKey];
    if (!cfg) return true;
    return cfg[canalKey] !== false;
  }

  function toggle(tipoKey, canalKey) {
    setSaved(false);
    setPrefs(prev => {
      const next = { ...prev };
      const actual = next[tipoKey] || {};
      const newVal = !estaActivo(tipoKey, canalKey);
      next[tipoKey] = { ...actual, [canalKey]: newVal };
      return next;
    });
  }

  async function guardar() {
    setGuardando(true);
    setError(null);
    setSaved(false);
    try {
      const r = await fetchAuth('/api/cliente/casos', {
        method: 'POST',
        body: JSON.stringify({ action: 'actualizar_notif_prefs', prefs }),
      });
      const data = await r.json();
      if (!r.ok) {
        setError(data.error || 'No se pudo guardar.');
        return;
      }
      setPrefs(data.prefs || {});
      setSaved(true);
      // Cerrar el toast "guardado" después de 2s.
      setTimeout(() => setSaved(false), 2200);
    } catch (e) {
      if (e.message !== 'Sesión expirada') {
        setError('Error de conexión. Intentá de nuevo.');
      }
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 9999, padding: 20,
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--border-200)',
        borderRadius: 14,
        padding: '20px 22px 18px',
        width: '100%',
        maxWidth: 520,
        maxHeight: 'calc(100vh - 40px)',
        overflowY: 'auto',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, color: 'var(--text-strong)', fontWeight: 700 }}>
              🔔 Notificaciones
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Elige cómo quieres que Vera te avise. Por defecto recibes todo;
              puedes silenciar canales específicos.
            </p>
          </div>
          <button type="button" onClick={onClose}
            style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', color: 'var(--ink-400)', lineHeight: 1, padding: 0 }}>
            ✕
          </button>
        </div>

        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
            Cargando…
          </div>
        ) : (
          <>
            <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
              {TIPOS_CLIENTE.map(tipo => (
                <div key={tipo.key} style={{
                  border: '0.5px solid var(--border-200)',
                  borderRadius: 10,
                  padding: 14,
                  background: 'var(--bg-muted)',
                }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginBottom: 12 }}>
                    <span style={{ fontSize: 18, lineHeight: 1 }}>{tipo.icon}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-strong)', marginBottom: 2 }}>
                        {tipo.nombre}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                        {tipo.descripcion}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {CANALES.map(canal => {
                      const activo = estaActivo(tipo.key, canal.key);
                      return (
                        <button
                          key={canal.key}
                          type="button"
                          onClick={() => toggle(tipo.key, canal.key)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            padding: '8px 10px',
                            border: 0,
                            background: 'transparent',
                            cursor: 'pointer',
                            fontFamily: 'inherit',
                            textAlign: 'left',
                            borderRadius: 6,
                          }}
                        >
                          <Switch on={activo} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-strong)' }}>
                              {canal.label}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              {canal.descripcion}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {error && (
              <div style={{
                marginTop: 12, padding: '10px 12px', background: '#fcebeb',
                color: '#991b1b', borderRadius: 8, fontSize: 12.5,
              }}>
                ⚠ {error}
              </div>
            )}

            <div style={{
              marginTop: 16,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}>
              {saved ? (
                <span style={{ fontSize: 12, color: '#27500a', fontWeight: 600 }}>
                  ✓ Preferencias guardadas
                </span>
              ) : <span />}
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={onClose}
                  style={{
                    padding: '9px 14px',
                    background: 'transparent',
                    color: 'var(--text-soft)',
                    border: '0.5px solid var(--border-200)',
                    borderRadius: 8,
                    fontFamily: 'inherit',
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={guardar}
                  disabled={guardando}
                  style={{
                    padding: '9px 16px',
                    background: 'var(--vera-orange)',
                    color: '#fff',
                    border: 0,
                    borderRadius: 8,
                    fontFamily: 'inherit',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: guardando ? 'wait' : 'pointer',
                    opacity: guardando ? 0.7 : 1,
                  }}
                >
                  {guardando ? 'Guardando…' : 'Guardar'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Switch reusable iOS-style. No depende del CSS global; estilos inline para
// portabilidad (este modal va sin import de CSS dedicado).
function Switch({ on }) {
  return (
    <span style={{
      display: 'inline-block',
      width: 36,
      height: 20,
      flexShrink: 0,
      borderRadius: 999,
      background: on ? 'var(--vera-orange)' : 'var(--border-200)',
      position: 'relative',
      transition: 'background 0.15s',
    }}>
      <span style={{
        position: 'absolute',
        top: 2,
        left: on ? 18 : 2,
        width: 16,
        height: 16,
        borderRadius: '50%',
        background: '#fff',
        boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
        transition: 'left 0.15s',
      }} />
    </span>
  );
}
