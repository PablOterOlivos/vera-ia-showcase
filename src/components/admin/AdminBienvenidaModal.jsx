// src/components/admin/AdminBienvenidaModal.jsx
//
// Tour de bienvenida que se muestra UNA SOLA VEZ al admin que entra
// por primera vez al panel. Cuando cierra el último slide, marcamos
// `ejecutivos.onboarded_at = now()` y nunca más aparece.
//
// 4 slides cortos que explican: qué hace cada módulo principal del
// panel admin + dónde configurar branding + dónde pedir soporte.

import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';

const SLIDES = [
  {
    hero: true, // primer slide es hero corporativo con logo Vera
    titulo: 'Bienvenido a Vera',
    cuerpo: 'Vera es la plataforma que gestiona toda la postventa de tu inmobiliaria: casos de propietarios, cotizaciones, equipo, mantenciones y reportes. Te mostramos los módulos clave en 30 segundos.',
  },
  {
    icono: '💰',
    titulo: 'Cotizaciones y Casos',
    cuerpo: 'Cuando un supervisor genera una cotización, te llega para aprobar o rechazar. En "Casos" ves todos los reportes de propietarios, su estado y a quién están asignados. Lo que requiere tu acción aparece destacado.',
  },
  {
    icono: '👷',
    titulo: 'Equipo y Documentos',
    cuerpo: 'En "Trabajadores" cargas los maestros y subcontratistas (con email, RUT, especialidad). En "Documentos" subes planos, EETT y manuales para que tus propietarios y supervisores accedan desde sus paneles.',
  },
  {
    icono: '⚙',
    titulo: 'Configuración y Notificaciones',
    cuerpo: 'En "Configuración" ajustás los plazos SLA, datos de contacto y branding (logo + color primario que aparece en los emails que llegan a tus propietarios). En "Notificaciones" prendés/apagás cada tipo y editás las plantillas. Cualquier duda: tu avatar arriba a la derecha → "Soporte".',
  },
];

export default function AdminBienvenidaModal({ ejecutivoId, onClose }) {
  const [slide, setSlide] = useState(0);
  const [cerrando, setCerrando] = useState(false);
  const esUltimo = slide === SLIDES.length - 1;
  const s = SLIDES[slide];

  async function cerrar() {
    if (cerrando) return;
    setCerrando(true);
    try {
      // Marcar como onboarded para no volver a mostrar.
      if (ejecutivoId) {
        await supabase.from('ejecutivos')
          .update({ onboarded_at: new Date().toISOString() })
          .eq('id', ejecutivoId);
      }
    } catch (_) { /* best-effort */ }
    onClose?.();
  }

  return (
    <div
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 9999, padding: 20,
      }}
    >
      <div
        style={{
          background: 'var(--bg-card)',
          border: '0.5px solid var(--border-200)',
          borderRadius: 14,
          maxWidth: 460,
          width: '100%',
          padding: '32px 32px 24px',
          boxShadow: '0 16px 48px rgba(0,0,0,0.3)',
        }}
      >
        {s.hero ? (
          <div style={{ textAlign: 'center', marginBottom: 20 }}>
            <div style={{
              display: 'inline-flex',
              padding: 14,
              background: 'linear-gradient(135deg, #1a1a18 0%, #2a2a27 100%)',
              borderRadius: 18,
              marginBottom: 16,
              boxShadow: '0 8px 24px rgba(255,100,40,0.18)',
            }}>
              <img src="/vera.png" alt="Vera" width={56} height={56} style={{ borderRadius: 10, background: '#fff', padding: 6 }} />
            </div>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--vera-orange)', marginBottom: 6 }}>
              Vera Intelligence
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 48, lineHeight: 1, textAlign: 'center', marginBottom: 16 }}>
            {s.icono}
          </div>
        )}
        <h2 style={{ margin: '0 0 12px', fontSize: s.hero ? 24 : 20, fontWeight: 700, color: 'var(--text-strong)', textAlign: 'center', letterSpacing: s.hero ? '-.02em' : 0 }}>
          {s.titulo}
        </h2>
        <p style={{ margin: '0 0 24px', fontSize: 14, color: 'var(--text-soft)', lineHeight: 1.6, textAlign: 'center' }}>
          {s.cuerpo}
        </p>

        {/* Dots de progreso */}
        <div style={{ display: 'flex', justifyContent: 'center', gap: 6, marginBottom: 24 }}>
          {SLIDES.map((_, i) => (
            <div
              key={i}
              style={{
                width: i === slide ? 22 : 6,
                height: 6,
                borderRadius: 3,
                background: i === slide ? 'var(--vera-orange)' : 'var(--border-200)',
                transition: 'width 0.18s',
              }}
            />
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
          {slide > 0 ? (
            <button
              type="button"
              onClick={() => setSlide(s => s - 1)}
              style={{
                padding: '10px 16px', background: 'transparent',
                color: 'var(--text-soft)', border: '0.5px solid var(--border-200)',
                borderRadius: 8, fontFamily: 'inherit', fontSize: 13,
                fontWeight: 600, cursor: 'pointer',
              }}
            >
              ← Atrás
            </button>
          ) : <div />}

          <div style={{ display: 'flex', gap: 8 }}>
            {!esUltimo && (
              <button
                type="button"
                onClick={cerrar}
                disabled={cerrando}
                style={{
                  padding: '10px 14px', background: 'transparent',
                  color: 'var(--text-muted)', border: 0,
                  fontFamily: 'inherit', fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                Saltar
              </button>
            )}
            <button
              type="button"
              onClick={esUltimo ? cerrar : () => setSlide(s => s + 1)}
              disabled={cerrando}
              style={{
                padding: '10px 20px', background: 'var(--vera-orange)',
                color: '#fff', border: 0, borderRadius: 8,
                fontFamily: 'inherit', fontSize: 13, fontWeight: 700,
                cursor: cerrando ? 'wait' : 'pointer',
              }}
            >
              {esUltimo ? (cerrando ? 'Cerrando…' : '¡Empezar!') : 'Siguiente →'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
