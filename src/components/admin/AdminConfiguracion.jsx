import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { formatRUT } from '../../lib/rut';
import { capitalizarNombre } from '../../lib/nombre';
import './admin.css';

// Defaults para SLA en días según prioridad. Mismo cálculo que usa el
// dashboard del gerente y los KPIs de SLA del supervisor — mantener en sync.
const SLA_DEFAULT = {
  critica_dias: 3,
  alta_dias:    7,
  media_dias:   15,
  baja_dias:    30,
};

export default function AdminConfiguracion() {
  const { ejecutivo } = useAuth();
  const [inm,        setInm]        = useState(null);
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState(null);
  const [tab,        setTab]        = useState('contacto');
  const [saving,     setSaving]     = useState(false);
  const [savedAt,    setSavedAt]    = useState(null);

  // Form state — los iniciamos vacíos y los hidratamos al cargar
  const [contacto, setContacto] = useState({
    nombre_empresa: '', rut_empresa: '', email_contacto: '',
    telefono: '', direccion: '', ciudad: '',
    emergencias_telefono: '', canal_comercial: '',
  });
  const [sla, setSla] = useState(SLA_DEFAULT);
  const [branding, setBranding] = useState({
    logo_url: '', color_primario: '#FF6428',
    web_url: '', instagram_url: '', linkedin_url: '',
  });

  const inmId = ejecutivo?.inmobiliaria_id;

  const cargar = useCallback(async () => {
    if (!inmId) return;
    setLoading(true); setError(null);
    try {
      const { data, error: err } = await supabase
        .from('inmobiliarias')
        .select('*')
        .eq('id', inmId)
        .single();
      if (err) throw err;
      setInm(data);

      const cfg = data?.config || {};
      setContacto({
        nombre_empresa:       data.nombre_empresa || '',
        rut_empresa:          data.rut_empresa || '',
        email_contacto:       data.email_contacto || '',
        telefono:             data.telefono || '',
        direccion:            data.direccion || '',
        ciudad:               data.ciudad || '',
        emergencias_telefono: cfg.contacto?.emergencias_telefono || '',
        canal_comercial:      cfg.contacto?.canal_comercial || '',
      });
      setSla({
        critica_dias: cfg.sla?.critica_dias ?? SLA_DEFAULT.critica_dias,
        alta_dias:    cfg.sla?.alta_dias    ?? SLA_DEFAULT.alta_dias,
        media_dias:   cfg.sla?.media_dias   ?? SLA_DEFAULT.media_dias,
        baja_dias:    cfg.sla?.baja_dias    ?? SLA_DEFAULT.baja_dias,
      });
      setBranding({
        logo_url:       cfg.branding?.logo_url || '',
        color_primario: cfg.branding?.color_primario || '#FF6428',
        web_url:        cfg.branding?.web_url || '',
        instagram_url:  cfg.branding?.instagram_url || '',
        linkedin_url:   cfg.branding?.linkedin_url || '',
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [inmId]);

  useEffect(() => { cargar(); }, [cargar]);

  async function guardar() {
    setSaving(true); setError(null);
    try {
      // Columnas individuales (las que ya existen) + jsonb config
      const { error: err } = await supabase
        .from('inmobiliarias')
        .update({
          nombre_empresa:  contacto.nombre_empresa.trim() || null,
          rut_empresa:     contacto.rut_empresa.trim() || null,
          email_contacto:  contacto.email_contacto.trim() || null,
          telefono:        contacto.telefono.trim() || null,
          direccion:       contacto.direccion.trim() || null,
          ciudad:          contacto.ciudad.trim() || null,
          config: {
            ...(inm?.config || {}),
            contacto: {
              emergencias_telefono: contacto.emergencias_telefono.trim() || null,
              canal_comercial:      contacto.canal_comercial.trim() || null,
            },
            sla: {
              critica_dias: Number(sla.critica_dias) || SLA_DEFAULT.critica_dias,
              alta_dias:    Number(sla.alta_dias)    || SLA_DEFAULT.alta_dias,
              media_dias:   Number(sla.media_dias)   || SLA_DEFAULT.media_dias,
              baja_dias:    Number(sla.baja_dias)    || SLA_DEFAULT.baja_dias,
            },
            branding: {
              logo_url:       branding.logo_url.trim() || null,
              color_primario: branding.color_primario,
              web_url:        branding.web_url.trim() || null,
              instagram_url:  branding.instagram_url.trim() || null,
              linkedin_url:   branding.linkedin_url.trim() || null,
            },
          },
        })
        .eq('id', inmId);
      if (err) throw err;
      await cargar();
      setSavedAt(new Date());
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  if (!inmId) return <div className="adm-empty"><p>Tu cuenta no tiene una inmobiliaria asignada.</p></div>;
  if (loading) return <div className="adm-loading">Cargando configuración…</div>;

  return (
    <div>
      <div className="adm-toolbar">
        <div className="adm-toolbar-left">
          <div className="adm-tabs">
            <button type="button" className={`adm-tab${tab === 'contacto' ? ' active' : ''}`} onClick={() => setTab('contacto')}>
              📞 Contacto
            </button>
            <button type="button" className={`adm-tab${tab === 'sla' ? ' active' : ''}`} onClick={() => setTab('sla')}>
              ⏱ SLA
            </button>
            <button type="button" className={`adm-tab${tab === 'branding' ? ' active' : ''}`} onClick={() => setTab('branding')}>
              🎨 Branding
            </button>
          </div>
        </div>
        <div className="adm-toolbar-right">
          {savedAt && (
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Guardado {savedAt.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button type="button" className="btn-primary" onClick={guardar} disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </div>
      </div>

      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}

      <div style={{ maxWidth: 720 }}>
        {/* ── CONTACTO ── */}
        {tab === 'contacto' && (
          <div className="adm-form">
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
              Datos generales y de contacto de tu inmobiliaria. Aparecen en
              emails, plantillas de notificaciones y reportes que generamos.
            </p>

            <div className="form-grid">
              <div className="form-group">
                <label>Nombre de la empresa</label>
                <input
                  value={contacto.nombre_empresa}
                  onChange={e => setContacto({ ...contacto, nombre_empresa: capitalizarNombre(e.target.value) })}
                  placeholder="Inmobiliaria XYZ S.A."
                />
              </div>
              <div className="form-group">
                <label>RUT</label>
                <input
                  value={contacto.rut_empresa}
                  onChange={e => setContacto({ ...contacto, rut_empresa: formatRUT(e.target.value) })}
                  placeholder="76.123.456-7"
                />
              </div>
            </div>

            <div className="form-grid">
              <div className="form-group">
                <label>Email de contacto</label>
                <input
                  type="email"
                  value={contacto.email_contacto}
                  onChange={e => setContacto({ ...contacto, email_contacto: e.target.value })}
                  placeholder="contacto@inmobiliaria.cl"
                />
              </div>
              <div className="form-group">
                <label>Teléfono general</label>
                <input
                  type="tel"
                  value={contacto.telefono}
                  onChange={e => setContacto({ ...contacto, telefono: e.target.value })}
                  placeholder="+56 2 1234 5678"
                />
              </div>
            </div>

            <div className="form-group">
              <label>Dirección</label>
              <input
                value={contacto.direccion}
                onChange={e => setContacto({ ...contacto, direccion: e.target.value })}
                placeholder="Av. Apoquindo 1234, oficina 567"
              />
            </div>

            <div className="form-group">
              <label>Ciudad</label>
              <input
                value={contacto.ciudad}
                onChange={e => setContacto({ ...contacto, ciudad: e.target.value })}
                placeholder="Santiago"
              />
            </div>

            <hr style={{ border: 'none', borderTop: '0.5px solid var(--border-200)', margin: '20px 0' }} />

            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
              <strong>Para Vera (chat de IA al cliente):</strong> estos datos aparecen
              cuando Vera deriva una emergencia o un caso comercial.
            </p>

            <div className="form-grid">
              <div className="form-group">
                <label>Teléfono de emergencias 24/7</label>
                <input
                  type="tel"
                  value={contacto.emergencias_telefono}
                  onChange={e => setContacto({ ...contacto, emergencias_telefono: e.target.value })}
                  placeholder="+56 9 8765 4321"
                />
              </div>
              <div className="form-group">
                <label>Email canal comercial</label>
                <input
                  type="email"
                  value={contacto.canal_comercial}
                  onChange={e => setContacto({ ...contacto, canal_comercial: e.target.value })}
                  placeholder="ventas@inmobiliaria.cl"
                />
              </div>
            </div>
          </div>
        )}

        {/* ── SLA ── */}
        {tab === 'sla' && (
          <div className="adm-form">
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
              Plazos comprometidos (SLA — Service Level Agreement) por prioridad
              de caso, en días corridos. Si no los cambias se usan los defaults
              del estándar de la industria. Estos valores afectan el cálculo del
              KPI <strong>SLA cumplido</strong> en el dashboard del gerente.
            </p>

            <div className="form-grid">
              <div className="form-group">
                <label>🔴 Crítica · días</label>
                <input
                  type="number" min={1}
                  value={sla.critica_dias}
                  onChange={e => setSla({ ...sla, critica_dias: e.target.value })}
                />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>Default: 3 días</small>
              </div>
              <div className="form-group">
                <label>🟠 Alta · días</label>
                <input
                  type="number" min={1}
                  value={sla.alta_dias}
                  onChange={e => setSla({ ...sla, alta_dias: e.target.value })}
                />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>Default: 7 días</small>
              </div>
              <div className="form-group">
                <label>🟡 Media · días</label>
                <input
                  type="number" min={1}
                  value={sla.media_dias}
                  onChange={e => setSla({ ...sla, media_dias: e.target.value })}
                />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>Default: 15 días</small>
              </div>
              <div className="form-group">
                <label>🟢 Baja · días</label>
                <input
                  type="number" min={1}
                  value={sla.baja_dias}
                  onChange={e => setSla({ ...sla, baja_dias: e.target.value })}
                />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>Default: 30 días</small>
              </div>
            </div>
          </div>
        )}

        {/* ── BRANDING ── */}
        {tab === 'branding' && (
          <div className="adm-form">
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
              Aparece en el portal del cliente y en los emails que mandamos en
              tu nombre. Logo idealmente PNG/SVG sobre fondo transparente.
            </p>

            <div className="form-group">
              <label>URL del logo</label>
              <input
                value={branding.logo_url}
                onChange={e => setBranding({ ...branding, logo_url: e.target.value })}
                placeholder="https://misitio.cl/logo.png"
              />
              {branding.logo_url && (
                <div style={{ marginTop: 8, padding: 8, background: 'var(--bg-muted)', borderRadius: 6, display: 'inline-block' }}>
                  <img
                    src={branding.logo_url}
                    alt="Preview logo"
                    style={{ maxHeight: 50, maxWidth: 200, display: 'block' }}
                    onError={e => { e.target.style.display = 'none'; }}
                  />
                </div>
              )}
            </div>

            <div className="form-group">
              <label>Color primario</label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="color"
                  value={branding.color_primario}
                  onChange={e => setBranding({ ...branding, color_primario: e.target.value })}
                  style={{ width: 50, height: 38, border: '0.5px solid var(--border-200)', borderRadius: 6, padding: 2, cursor: 'pointer' }}
                />
                <input
                  value={branding.color_primario}
                  onChange={e => setBranding({ ...branding, color_primario: e.target.value })}
                  placeholder="#FF6428"
                  style={{ width: 120, fontFamily: 'monospace' }}
                />
              </div>
            </div>

            <hr style={{ border: 'none', borderTop: '0.5px solid var(--border-200)', margin: '20px 0' }} />

            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
              <strong>Redes y web</strong> · aparecen en el footer de los emails.
            </p>

            <div className="form-group">
              <label>Sitio web</label>
              <input
                type="url"
                value={branding.web_url}
                onChange={e => setBranding({ ...branding, web_url: e.target.value })}
                placeholder="https://www.inmobiliaria.cl"
              />
            </div>
            <div className="form-grid">
              <div className="form-group">
                <label>Instagram</label>
                <input
                  type="url"
                  value={branding.instagram_url}
                  onChange={e => setBranding({ ...branding, instagram_url: e.target.value })}
                  placeholder="https://instagram.com/inmobiliaria"
                />
              </div>
              <div className="form-group">
                <label>LinkedIn</label>
                <input
                  type="url"
                  value={branding.linkedin_url}
                  onChange={e => setBranding({ ...branding, linkedin_url: e.target.value })}
                  placeholder="https://linkedin.com/company/inmobiliaria"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
