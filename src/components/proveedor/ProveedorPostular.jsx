// ProveedorPostular — form público para que un proveedor se postule al
// marketplace de Vera. No requiere auth. Crea un registro en `proveedores`
// con certificado=false; el superadmin lo revisa y certifica desde el panel.
//
// Sprint 14.6 / QW3.

import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import './ProveedorPanel.css';

// Catálogo de especialidades. Mantener en sync con `mantencion_tipos.categoria`
// en BD. Si se agrega una categoría nueva, hay que tocar acá Y la migration.
const ESPECIALIDADES = [
  'Carpintería', 'Cielos', 'Climatización', 'Cocina', 'Eléctrico',
  'Estructura', 'Gas', 'Hermeticidad', 'Impermeabilización', 'Pintura',
  'Pisos', 'Quincallería', 'Sanitario', 'Seguridad', 'Techumbre', 'Ventilación',
];

// Regiones de Chile (mantener consistente con SuperadminProveedores).
const REGIONES = [
  'Arica y Parinacota', 'Tarapacá', 'Antofagasta', 'Atacama', 'Coquimbo',
  'Valparaíso', 'Metropolitana', 'O\'Higgins', 'Maule', 'Ñuble',
  'Biobío', 'La Araucanía', 'Los Ríos', 'Los Lagos', 'Aysén', 'Magallanes',
];

// Auto-formato chileno del RUT mientras escribes: 12345678-9
function formatRut(raw) {
  const limpio = (raw || '').replace(/[^0-9kK]/g, '').toUpperCase();
  if (limpio.length <= 1) return limpio;
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  return `${cuerpo}-${dv}`;
}

export default function ProveedorPostular() {
  const [form, setForm] = useState({
    nombre: '', rut: '', email: '', telefono: '',
    ciudad: '', region: 'Metropolitana', notas: '',
  });
  const [especs, setEspecs] = useState([]);
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado]   = useState(false);
  const [error, setError]       = useState(null);

  function set(k, v) { setForm(prev => ({ ...prev, [k]: v })); }

  function toggleEspec(cat) {
    setEspecs(prev => prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]);
  }

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (!form.nombre.trim() || form.nombre.trim().length < 3) {
      setError('Ingresa la razón social o nombre completo (mínimo 3 caracteres).');
      return;
    }
    if (!form.email.includes('@')) {
      setError('Email inválido.');
      return;
    }
    if (!form.ciudad.trim()) {
      setError('Indica la ciudad donde operas.');
      return;
    }
    if (especs.length === 0) {
      setError('Selecciona al menos una especialidad.');
      return;
    }

    setEnviando(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('crear_postulacion_proveedor', {
        p_nombre:         form.nombre,
        p_rut:            form.rut,
        p_email:          form.email,
        p_telefono:       form.telefono,
        p_ciudad:         form.ciudad,
        p_region:         form.region,
        p_especialidades: especs,
        p_notas:          form.notas,
      });
      if (rpcErr) throw rpcErr;
      if (data?.ok === false) {
        setError(data.mensaje || 'No se pudo registrar tu postulación.');
        return;
      }
      setEnviado(true);
    } catch (e) {
      setError(e.message || 'Error inesperado. Intenta de nuevo.');
    } finally {
      setEnviando(false);
    }
  }

  if (enviado) {
    return (
      <div className="pp-shell">
        <div style={{
          maxWidth: 480, margin: '80px auto', padding: '36px 28px',
          background: 'var(--bg-card)', border: '0.5px solid var(--border-soft)',
          borderRadius: 12, textAlign: 'center',
        }}>
          <div style={{ fontSize: 44, marginBottom: 12 }}>✅</div>
          <h1 style={{ margin: '0 0 8px 0', fontSize: 22, color: 'var(--text-strong)' }}>
            ¡Recibimos tu postulación!
          </h1>
          <p style={{ margin: '0 0 16px 0', fontSize: 14, color: 'var(--text-soft)', lineHeight: 1.6 }}>
            El equipo de Vera va a revisar tu información y te contacta en 1-3 días hábiles
            al email <strong>{form.email}</strong>.
          </p>
          <p style={{ margin: '0 0 24px 0', fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.55 }}>
            Una vez certificado, vas a recibir un enlace de acceso al portal del proveedor
            donde podrás ver y cotizar las solicitudes que matcheen tu ciudad y especialidades.
          </p>
          <a href="/" className="pp-btn-primary" style={{
            display: 'inline-block', padding: '11px 20px', textDecoration: 'none',
          }}>← Volver al inicio</a>
        </div>
      </div>
    );
  }

  return (
    <div className="pp-shell">
      <div style={{
        maxWidth: 560, margin: '40px auto', padding: '28px 28px 32px',
        background: 'var(--bg-card)', border: '0.5px solid var(--border-soft)',
        borderRadius: 12,
      }}>
        <div style={{ fontSize: 28, marginBottom: 4, textAlign: 'center' }}>🔧</div>
        <h1 style={{ margin: '0 0 6px 0', fontSize: 22, color: 'var(--text-strong)', textAlign: 'center' }}>
          Postula como proveedor
        </h1>
        <p style={{ margin: '0 0 22px 0', fontSize: 13, color: 'var(--text-soft)', lineHeight: 1.55, textAlign: 'center' }}>
          Únete al marketplace de Vera para cotizar mantenciones residenciales en Chile.
          La postulación es gratuita; tras la certificación recibirás solicitudes de
          propietarios que matcheen tu ciudad y especialidades.
        </p>

        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Field label="Razón social o nombre *">
            <input
              type="text" value={form.nombre} disabled={enviando}
              onChange={e => set('nombre', e.target.value)}
              placeholder="Ej. Servicios JC SpA"
              required maxLength={120}
            />
          </Field>

          <Row>
            <Field label="RUT (opcional)">
              <input
                type="text" value={form.rut} disabled={enviando}
                onChange={e => set('rut', formatRut(e.target.value))}
                placeholder="12345678-9" maxLength={12}
              />
            </Field>
            <Field label="Teléfono (opcional)">
              <input
                type="tel" value={form.telefono} disabled={enviando}
                onChange={e => set('telefono', e.target.value)}
                placeholder="+56 9 1234 5678" maxLength={20}
              />
            </Field>
          </Row>

          <Field label="Email de contacto *">
            <input
              type="email" value={form.email} disabled={enviando}
              onChange={e => set('email', e.target.value.trim().toLowerCase())}
              placeholder="contacto@empresa.cl"
              required maxLength={120}
            />
          </Field>

          <Row>
            <Field label="Ciudad *">
              <input
                type="text" value={form.ciudad} disabled={enviando}
                onChange={e => set('ciudad', e.target.value)}
                placeholder="Santiago" required maxLength={60}
              />
            </Field>
            <Field label="Región">
              <select
                value={form.region} disabled={enviando}
                onChange={e => set('region', e.target.value)}
              >
                {REGIONES.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            </Field>
          </Row>

          <Field label="Especialidades * (selecciona todas las que aplican)">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
              {ESPECIALIDADES.map(cat => (
                <button
                  type="button"
                  key={cat}
                  onClick={() => toggleEspec(cat)}
                  disabled={enviando}
                  style={{
                    padding: '6px 12px', fontSize: 12, fontFamily: 'inherit',
                    borderRadius: 16, cursor: 'pointer',
                    border: '0.5px solid',
                    borderColor:    especs.includes(cat) ? 'var(--vera-orange)' : 'var(--border-soft)',
                    background:     especs.includes(cat) ? 'var(--vera-orange)' : 'transparent',
                    color:          especs.includes(cat) ? '#fff' : 'var(--text-soft)',
                  }}
                >
                  {cat}
                </button>
              ))}
            </div>
          </Field>

          <Field label="Cuéntanos un poco sobre tu equipo (opcional)">
            <textarea
              value={form.notas} disabled={enviando}
              onChange={e => set('notas', e.target.value)}
              placeholder="Años de experiencia, certificaciones, equipo, zonas que cubres…"
              rows={3} maxLength={500}
              style={{ resize: 'vertical', minHeight: 60, fontFamily: 'inherit' }}
            />
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'right' }}>
              {form.notas.length}/500
            </div>
          </Field>

          {error && <div className="pp-error">⚠ {error}</div>}

          <button
            type="submit" className="pp-btn-primary"
            disabled={enviando}
            style={{ padding: '12px 18px', fontSize: 14, marginTop: 4 }}
          >
            {enviando ? 'Enviando…' : 'Enviar postulación'}
          </button>

          <p style={{ margin: '4px 0 0 0', fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', lineHeight: 1.5 }}>
            Al enviar aceptas nuestra <a href="/privacidad" style={{ color: 'var(--vera-orange)' }}>política de privacidad</a>.
            Tus datos se usarán solo para evaluar tu postulación y contactarte.
          </p>
        </form>
      </div>
    </div>
  );
}

// Helpers visuales locales (no merece archivo aparte).
function Field({ label, children }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-soft)' }}>{label}</span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{children}</div>
      <style>{`
        label input, label select, label textarea {
          padding: 9px 12px;
          border: 0.5px solid var(--border-soft);
          border-radius: 8px;
          font-size: 13.5px;
          font-family: inherit;
          background: var(--bg-card);
          color: var(--text-strong);
          width: 100%;
          box-sizing: border-box;
        }
      `}</style>
    </label>
  );
}

function Row({ children }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{children}</div>
  );
}
