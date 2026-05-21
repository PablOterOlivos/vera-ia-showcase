// ClienteMisDatosModal — Sprint 14.7 / GDPR self-service.
//
// 2 acciones que el cliente puede ejecutar él mismo:
//
// 1) **Descargar mis datos** (Art. 20 RGPD · portabilidad)
//    Pide al server un JSON con todo lo que Vera tiene de él (perfil,
//    casos, mantenciones, cotizaciones, documentos). Se descarga como
//    archivo local. Operación reversible / sin efectos.
//
// 2) **Eliminar mi cuenta** (Art. 17 RGPD · derecho al olvido)
//    Marca borrado_solicitado_at. Bloquea login inmediato. Tras 30 días
//    el cron anonimiza la fila. Confirmación doble: tiene que tipear
//    "ELIMINAR" para descargar el botón final.
//
// Diseño: secciones colapsadas con CTA, modal único para no inflar el
// menú. Operaciones lentas → spinner inline en el botón, no overlay.

import React, { useState } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';

export default function ClienteMisDatosModal({ onClose }) {
  return (
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 16, zIndex: 1000,
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background: 'var(--bg-card)', borderRadius: 14, width: '100%',
        maxWidth: 480, maxHeight: '92vh', overflowY: 'auto',
        boxShadow: '0 14px 36px rgba(0,0,0,0.32)',
        padding: '20px 22px 24px',
      }}>
        <header style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          marginBottom: 16,
        }}>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: 'var(--text-strong)' }}>
            Mis datos
          </h2>
          <button type="button" onClick={onClose} style={{
            background: 'transparent', border: 0, fontSize: 20,
            color: 'var(--text-muted)', cursor: 'pointer', padding: '4px 8px', lineHeight: 1,
          }}>×</button>
        </header>

        <p style={{ margin: '0 0 18px', fontSize: 13, color: 'var(--text-soft)', lineHeight: 1.55 }}>
          Aquí puedes ejercer tus derechos sobre los datos personales que Vera procesa
          según el Reglamento (UE) 2016/679 (RGPD) y la Ley 19.628 de Chile.
        </p>

        <SeccionExportar />
        <div style={{ height: 14 }} />
        <SeccionLimitar />
        <div style={{ height: 14 }} />
        <SeccionEliminar onCerrarModal={onClose} />

        <p style={{
          margin: '20px 0 0', fontSize: 11, color: 'var(--text-muted)',
          lineHeight: 1.55, textAlign: 'center',
        }}>
          Para otros derechos (rectificación, oposición) escríbenos a{' '}
          <a href="mailto:privacidad@ia-vera.com" style={{ color: 'var(--vera-orange)' }}>
            privacidad@ia-vera.com
          </a>.
        </p>
      </div>
    </div>
  );
}

// ── Sección: Exportar mis datos (Art. 20 GDPR) ────────────────────────────
function SeccionExportar() {
  const { fetchAuth } = useClienteAuth();
  const [estado, setEstado] = useState('idle'); // 'idle' | 'cargando' | 'ok' | 'error'
  const [error, setError]   = useState(null);

  async function descargar() {
    setEstado('cargando');
    setError(null);
    try {
      const res = await fetchAuth('/api/cliente/accion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ tipo: 'exportar_datos' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo generar el archivo');

      // Disparar descarga local del JSON
      const blob = new Blob([JSON.stringify(data.payload, null, 2)], { type: 'application/json' });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = data.sugerencia_filename || `vera-mis-datos-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setEstado('ok');
    } catch (e) {
      if (e.message !== 'Sesión expirada') setError(e.message);
      setEstado('error');
    }
  }

  return (
    <section style={{
      border: '0.5px solid var(--border-soft)', borderRadius: 10,
      padding: '14px 16px', background: 'var(--bg-muted)',
    }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <span style={{ fontSize: 22 }}>📥</span>
        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text-strong)' }}>
          Descargar todos mis datos
        </h3>
      </header>
      <p style={{ margin: '4px 0 12px', fontSize: 12.5, color: 'var(--text-soft)', lineHeight: 1.55 }}>
        Recibe un archivo JSON con tu perfil, casos de postventa, mantenciones, cotizaciones
        y lista de documentos. Cumple con el <strong>derecho de portabilidad</strong> (Art. 20 RGPD).
      </p>
      {error && (
        <div style={{
          background: 'var(--sev-critico-bg)', color: 'var(--sev-critico-text)',
          border: '0.5px solid var(--sev-critico-border)', padding: '6px 10px',
          borderRadius: 6, fontSize: 12, marginBottom: 8,
        }}>⚠ {error}</div>
      )}
      <button type="button" onClick={descargar} disabled={estado === 'cargando'} style={{
        background: 'var(--vera-orange)', color: '#fff', border: 0,
        padding: '9px 16px', fontSize: 13, fontWeight: 600,
        borderRadius: 8, cursor: estado === 'cargando' ? 'wait' : 'pointer',
        opacity: estado === 'cargando' ? 0.7 : 1, fontFamily: 'inherit',
      }}>
        {estado === 'cargando' ? 'Generando…' : '⬇ Descargar JSON'}
      </button>
      {estado === 'ok' && (
        <span style={{ marginLeft: 10, fontSize: 12, color: 'var(--sev-ok, #197a4a)' }}>
          ✓ Archivo descargado
        </span>
      )}
    </section>
  );
}

// ── Sección: Limitar el procesamiento (Art. 18 GDPR) ──────────────────────
function SeccionLimitar() {
  const { fetchAuth, cliente } = useClienteAuth();
  // El estado limitado vive en cliente.tratamiento_limitado_at del context.
  // Como el context puede no traerlo aún, lo consultamos desde el endpoint
  // de exportar_datos al primer expand.
  const yaLimitado = !!cliente?.tratamiento_limitado_at;
  const [expandido, setExpandido] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError]   = useState(null);
  const [estado, setEstado] = useState(yaLimitado ? 'limitado' : 'idle');

  async function llamarAccion(tipo) {
    setEnviando(true);
    setError(null);
    try {
      const res = await fetchAuth('/api/cliente/accion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ tipo, motivo: motivo.trim() || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo procesar');
      setEstado(tipo === 'limitar_tratamiento' ? 'limitado' : 'idle');
      setExpandido(false);
      setMotivo('');
    } catch (e) {
      if (e.message !== 'Sesión expirada') setError(e.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section style={{
      border: '0.5px solid var(--border-soft)', borderRadius: 10,
      padding: '14px 16px',
      background: estado === 'limitado' ? 'var(--sev-medio-bg, rgba(232,160,80,0.08))' : 'var(--bg-muted)',
      borderLeft: estado === 'limitado' ? '3px solid var(--sev-medio, #d97706)' : undefined,
    }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <span style={{ fontSize: 22 }}>⏸️</span>
        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text-strong)' }}>
          {estado === 'limitado' ? 'Procesamiento pausado' : 'Pausar el procesamiento de mis datos'}
        </h3>
      </header>

      {estado === 'limitado' ? (
        <>
          <p style={{ margin: '4px 0 10px', fontSize: 12.5, color: 'var(--text-soft)', lineHeight: 1.55 }}>
            Tus datos están conservados pero el procesamiento activo está pausado:
            no recibes recordatorios automáticos, no apareces en sugerencias de la IA, no
            eres target del marketplace. Puedes ver tus datos como siempre y revertir esto
            cuando quieras.
          </p>
          {error && <div className="ccm-error" style={{ marginBottom: 8 }}>⚠ {error}</div>}
          <button type="button" onClick={() => llamarAccion('revertir_limitacion')}
            disabled={enviando}
            style={{
              background: 'var(--vera-orange)', color: '#fff', border: 0,
              padding: '8px 14px', fontSize: 12.5, fontWeight: 600,
              borderRadius: 8, cursor: enviando ? 'wait' : 'pointer',
              opacity: enviando ? 0.7 : 1, fontFamily: 'inherit',
            }}>
            {enviando ? 'Procesando…' : '▶ Reactivar procesamiento normal'}
          </button>
        </>
      ) : (
        <>
          <p style={{ margin: '4px 0 10px', fontSize: 12.5, color: 'var(--text-soft)', lineHeight: 1.55 }}>
            Pide que dejemos de procesar tus datos sin borrarlos. Cumple con el{' '}
            <strong>derecho a la limitación</strong> (Art. 18 RGPD). Útil cuando hay una
            disputa sobre la exactitud de tus datos o no quieres recibir notificaciones
            automáticas.
          </p>
          <ul style={{ margin: '4px 0 12px 18px', padding: 0, fontSize: 12, color: 'var(--text-soft)', lineHeight: 1.6 }}>
            <li>Sigues pudiendo ver tus datos en el portal.</li>
            <li>No recibirás recordatorios de mantenciones automáticos.</li>
            <li>No serás target de campañas comerciales internas.</li>
            <li>Es <strong>reversible</strong>: puedes reactivar cuando quieras.</li>
          </ul>
          {!expandido ? (
            <button type="button" onClick={() => setExpandido(true)}
              style={{
                background: 'transparent', color: 'var(--text-strong)',
                border: '0.5px solid var(--border-soft)',
                padding: '8px 14px', fontSize: 12.5, fontWeight: 600,
                borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit',
              }}>
              Pausar procesamiento
            </button>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-soft)' }}>
                  Motivo (opcional)
                </span>
                <textarea
                  value={motivo}
                  onChange={e => setMotivo(e.target.value)}
                  placeholder="Ej. estoy revisando si los datos están correctos…"
                  rows={2} maxLength={500}
                  disabled={enviando}
                  style={{
                    padding: '8px 10px',
                    border: '0.5px solid var(--border-soft)',
                    borderRadius: 6,
                    fontSize: 12.5, fontFamily: 'inherit',
                    background: 'var(--bg-card)', color: 'var(--text-strong)',
                    resize: 'vertical', minHeight: 50,
                  }}
                />
              </label>
              {error && (
                <div style={{
                  color: 'var(--sev-critico-text, #b94545)', fontSize: 12,
                  padding: '6px 10px', borderRadius: 6,
                  background: 'var(--sev-critico-bg, rgba(185,69,69,0.08))',
                }}>⚠ {error}</div>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => { setExpandido(false); setError(null); }}
                  disabled={enviando}
                  style={{
                    background: 'transparent', color: 'var(--text-muted)',
                    border: '0.5px solid var(--border-soft)',
                    padding: '8px 14px', fontSize: 12, fontFamily: 'inherit',
                    borderRadius: 8, cursor: 'pointer',
                  }}>
                  Cancelar
                </button>
                <button type="button" onClick={() => llamarAccion('limitar_tratamiento')}
                  disabled={enviando}
                  style={{
                    background: 'var(--sev-medio, #d97706)', color: '#fff', border: 0,
                    padding: '8px 14px', fontSize: 12.5, fontWeight: 600,
                    borderRadius: 8, fontFamily: 'inherit',
                    cursor: enviando ? 'wait' : 'pointer',
                    opacity: enviando ? 0.7 : 1, flex: 1,
                  }}>
                  {enviando ? 'Procesando…' : '⏸ Pausar procesamiento'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

// ── Sección: Eliminar mi cuenta (Art. 17 GDPR) ────────────────────────────
function SeccionEliminar({ onCerrarModal }) {
  const { fetchAuth, logout } = useClienteAuth();
  const [expandido, setExpandido] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError]   = useState(null);
  const [enviado, setEnviado] = useState(false);

  async function eliminar() {
    if (confirmText !== 'ELIMINAR') {
      setError('Tienes que escribir ELIMINAR (en mayúsculas) para confirmar.');
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const res = await fetchAuth('/api/cliente/accion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          tipo:      'solicitar_borrado',
          confirmar: 'ELIMINAR',
          motivo:    motivo.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo procesar el borrado');
      setEnviado(true);
      // Cerrar sesión a los 4s para que el cliente lea la confirmación
      setTimeout(() => {
        if (onCerrarModal) onCerrarModal();
        logout?.();
      }, 4000);
    } catch (e) {
      if (e.message !== 'Sesión expirada') setError(e.message);
    } finally {
      setEnviando(false);
    }
  }

  if (enviado) {
    return (
      <section style={{
        border: '1px solid var(--sev-medio-border, #e8a050)', borderRadius: 10,
        padding: '16px', background: 'var(--sev-medio-bg, rgba(232,160,80,0.10))',
      }}>
        <h3 style={{ margin: '0 0 6px', fontSize: 14, fontWeight: 700, color: 'var(--text-strong)' }}>
          ✓ Solicitud registrada
        </h3>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-soft)', lineHeight: 1.55 }}>
          Tu cuenta se eliminará permanentemente en <strong>30 días</strong>.
          Si te arrepientes antes, escríbenos a{' '}
          <a href="mailto:contacto@ia-vera.com" style={{ color: 'var(--vera-orange)' }}>
            contacto@ia-vera.com
          </a>.
          Te vamos a desconectar en unos segundos…
        </p>
      </section>
    );
  }

  return (
    <section style={{
      border: '0.5px solid var(--sev-critico-border, #b94545)', borderRadius: 10,
      padding: '14px 16px',
      background: 'var(--sev-critico-bg, rgba(185,69,69,0.06))',
    }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <span style={{ fontSize: 22 }}>🗑️</span>
        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text-strong)' }}>
          Eliminar mi cuenta
        </h3>
      </header>
      <p style={{ margin: '4px 0 8px', fontSize: 12.5, color: 'var(--text-soft)', lineHeight: 1.55 }}>
        Solicita el borrado permanente de tu cuenta. Cumple con el <strong>derecho al olvido</strong> (Art. 17 RGPD).
      </p>
      <ul style={{ margin: '4px 0 12px 18px', padding: 0, fontSize: 12, color: 'var(--text-soft)', lineHeight: 1.6 }}>
        <li>Tu sesión se cierra al confirmar.</li>
        <li>Tienes <strong>30 días</strong> para revertir el borrado escribiendo a soporte.</li>
        <li>Pasados los 30 días tu PII se anonimiza permanentemente.</li>
        <li>El historial de tus casos cerrados se conserva sin tus datos identificables (necesario para garantías legales del constructor).</li>
      </ul>
      {!expandido ? (
        <button type="button" onClick={() => setExpandido(true)} style={{
          background: 'transparent', color: 'var(--sev-critico-text, #b94545)',
          border: '0.5px solid var(--sev-critico-border, #b94545)',
          padding: '8px 14px', fontSize: 12.5, fontWeight: 600,
          borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit',
        }}>
          Quiero eliminar mi cuenta
        </button>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-soft)' }}>
              Motivo (opcional, nos ayuda a mejorar)
            </span>
            <textarea
              value={motivo}
              onChange={e => setMotivo(e.target.value)}
              placeholder="Ej. ya no necesito el servicio, vendí la propiedad…"
              rows={2}
              maxLength={500}
              disabled={enviando}
              style={{
                padding: '8px 10px',
                border: '0.5px solid var(--border-soft)',
                borderRadius: 6,
                fontSize: 12.5,
                fontFamily: 'inherit',
                background: 'var(--bg-card)',
                color: 'var(--text-strong)',
                resize: 'vertical',
                minHeight: 50,
              }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-soft)' }}>
              Para confirmar, escribe <code style={{ background: 'var(--bg-muted)', padding: '0 4px', borderRadius: 3 }}>ELIMINAR</code>
            </span>
            <input
              type="text"
              value={confirmText}
              onChange={e => setConfirmText(e.target.value)}
              placeholder="ELIMINAR"
              disabled={enviando}
              autoComplete="off"
              spellCheck={false}
              style={{
                padding: '8px 10px',
                border: '0.5px solid var(--border-soft)',
                borderRadius: 6,
                fontSize: 13,
                fontFamily: 'monospace',
                background: 'var(--bg-card)',
                color: 'var(--text-strong)',
                letterSpacing: '0.08em',
              }}
            />
          </label>
          {error && (
            <div style={{
              color: 'var(--sev-critico-text, #b94545)', fontSize: 12,
              padding: '6px 10px', borderRadius: 6,
              background: 'var(--sev-critico-bg, rgba(185,69,69,0.08))',
            }}>⚠ {error}</div>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={() => { setExpandido(false); setError(null); setConfirmText(''); }}
              disabled={enviando}
              style={{
                background: 'transparent', color: 'var(--text-muted)',
                border: '0.5px solid var(--border-soft)',
                padding: '8px 14px', fontSize: 12, fontFamily: 'inherit',
                borderRadius: 8, cursor: 'pointer',
              }}>
              Cancelar
            </button>
            <button type="button" onClick={eliminar}
              disabled={enviando || confirmText !== 'ELIMINAR'}
              style={{
                background: confirmText === 'ELIMINAR' ? 'var(--sev-critico, #b94545)' : '#999',
                color: '#fff', border: 0,
                padding: '8px 14px', fontSize: 12.5, fontWeight: 600,
                borderRadius: 8, fontFamily: 'inherit',
                cursor: (enviando || confirmText !== 'ELIMINAR') ? 'not-allowed' : 'pointer',
                opacity: (enviando || confirmText !== 'ELIMINAR') ? 0.6 : 1,
                flex: 1,
              }}>
              {enviando ? 'Procesando…' : '🗑 Eliminar definitivamente'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
