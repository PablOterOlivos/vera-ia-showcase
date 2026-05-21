// src/components/superadmin/SuperadminPrompts.jsx
//
// Editor de prompts del sistema con versionado (Sprint C3).
// Lee/escribe la tabla prompts_sistema. RLS exige superadmin.

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import InfoTip from '../shared/InfoTip';
import './SuperadminPrompts.css';

// Catálogo fijo de keys editables. Si en el futuro agregamos un prompt
// nuevo, hay que sumarlo aquí Y crear el seed inicial en BD.
const PROMPTS = [
  {
    key:   'vera_system',
    label: 'Vera (chat cliente)',
    icon:  '💬',
    descripcion: 'System prompt principal. Lo usa /api/vera-reply cuando un propietario escribe a Vera por chat. Aprox. 25 KB con los 12 escenarios de respuesta.',
    placeholders: ['[NOMBRE_INMOBILIARIA]', '[NÚMERO_EMERGENCIAS]', '[canal comercial]'],
  },
  {
    key:   'vera_staff_supervisor',
    label: 'Vera asistente — Supervisor',
    icon:  '🧰',
    descripcion: 'Prompt del chat asistente para supervisores en /supervisor/consultas. Tono directo, citas a LGUC Art. 18.',
    placeholders: ['{NOMBRE}', '{INMOBILIARIA}', '{ESPECIALIDAD}'],
  },
  {
    key:   'vera_staff_maestro',
    label: 'Vera asistente — Maestro',
    icon:  '👷',
    descripcion: 'Prompt para maestros en obra desde /maestro/consultas. Lenguaje simple, mobile-first.',
    placeholders: ['{NOMBRE}', '{INMOBILIARIA}', '{ESPECIALIDAD}'],
  },
  {
    key:   'vera_staff_gerencia',
    label: 'Vera asistente — Gerencia',
    icon:  '📊',
    descripcion: 'Prompt estratégico para gerencia en /gerencia/consultas. KPIs, benchmarks, decisiones de negocio.',
    placeholders: ['{NOMBRE}', '{INMOBILIARIA}'],
  },
  {
    key:   'vera_onboarding',
    label: 'Vera asistente — Onboarding del cliente',
    icon:  '🤝',
    descripcion: 'Prompt del widget de chat en el portal del cliente (/cliente-onboarding, /datos-cliente, /firmar). Acompaña al cliente piloto durante los 3 pasos del onboarding: datos empresa, firma de acuerdos, carga de planillas y técnicos. Tono empático, didáctico y resolutivo. Sprint 15.23.',
    placeholders: ['{nombre_empresa}', '{estado_onboarding}', '{pagina_actual}'],
  },
];

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('es-CL', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export default function SuperadminPrompts() {
  const [keySel,   setKeySel]   = useState('vera_system');
  const [versions, setVersions] = useState([]); // todas las versiones del key seleccionado
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState(null);
  const [tab,      setTab]      = useState('editar'); // 'editar' | 'historial'
  const [showNuevaVersion, setShowNuevaVersion] = useState(false);

  const cargar = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data, error: err } = await supabase
        .from('prompts_sistema')
        .select('*')
        .eq('key', keySel)
        .order('version', { ascending: false });
      if (err) throw err;
      setVersions(data || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [keySel]);

  useEffect(() => { cargar(); }, [cargar]);

  const activa = versions.find(v => v.activo) || null;
  const meta   = useMemo(() => PROMPTS.find(p => p.key === keySel), [keySel]);

  async function activar(versionId) {
    if (!window.confirm('¿Activar esta versión? La actual quedará inactiva (queda en el historial).')) return;
    try {
      const { error: err } = await supabase.rpc('activar_prompt', { p_id: versionId });
      if (err) throw err;
      await cargar();
    } catch (e) {
      alert('No se pudo activar: ' + e.message);
    }
  }

  return (
    <div className="sp-root">
      {/* ── Sidebar: lista de prompts ── */}
      <aside className="sp-sidebar">
        <div className="sp-sidebar-titulo">Prompts <InfoTip term="prompt" /> del sistema</div>
        {PROMPTS.map(p => {
          const activeVer = versions.find(v => v.activo)?.version;
          const esActual  = p.key === keySel;
          return (
            <button
              key={p.key}
              type="button"
              className={`sp-key-item${esActual ? ' active' : ''}`}
              onClick={() => { setKeySel(p.key); setTab('editar'); setShowNuevaVersion(false); }}
            >
              <span className="sp-key-icon">{p.icon}</span>
              <span className="sp-key-label">{p.label}</span>
              {esActual && activeVer && (
                <span className="sp-key-badge">v{activeVer}</span>
              )}
            </button>
          );
        })}
      </aside>

      {/* ── Panel principal ── */}
      <div className="sp-main">
        <header className="sp-header">
          <h2>{meta?.icon} {meta?.label}</h2>
          <p className="sp-desc">{meta?.descripcion}</p>
          {meta?.placeholders?.length > 0 && (
            <p className="sp-placeholders">
              <strong>Variables disponibles:</strong>{' '}
              {meta.placeholders.map(p => <code key={p}>{p}</code>)}
            </p>
          )}
        </header>

        <div className="sp-tabs">
          <button
            type="button"
            className={`sp-tab${tab === 'editar' ? ' active' : ''}`}
            onClick={() => setTab('editar')}
          >
            Editor (versión activa)
          </button>
          <button
            type="button"
            className={`sp-tab${tab === 'historial' ? ' active' : ''}`}
            onClick={() => setTab('historial')}
          >
            Historial ({versions.length} versión{versions.length === 1 ? '' : 'es'})
          </button>
        </div>

        {loading && <div className="sp-loading">Cargando…</div>}
        {error   && <div className="sp-error">⚠ {error}</div>}

        {!loading && !error && tab === 'editar' && activa && (
          <EditorVersion
            keyPrompt={keySel}
            versionActual={activa}
            mostrarNueva={showNuevaVersion}
            setMostrarNueva={setShowNuevaVersion}
            onGuardado={cargar}
          />
        )}

        {!loading && !error && tab === 'historial' && (
          <Historial versiones={versions} onActivar={activar} />
        )}
      </div>
    </div>
  );
}

// Mapping prompt key → role del endpoint vera-staff (para sandbox).
// vera_system no entra aquí: usa vera-reply.js que es endpoint distinto.
const SANDBOX_ROLE = {
  vera_staff_supervisor: 'supervisor',
  vera_staff_maestro:    'maestro',
  vera_staff_gerencia:   'gerencia',
};

// ── Editor de una versión ──────────────────────────────────────────────
function EditorVersion({ keyPrompt, versionActual, mostrarNueva, setMostrarNueva, onGuardado }) {
  const [contenido, setContenido] = useState(versionActual.contenido);
  const [notas,     setNotas]     = useState('');
  const [saving,    setSaving]    = useState(false);
  const [err,       setErr]       = useState(null);
  const [mostrarSandbox, setMostrarSandbox] = useState(false);

  // Si cambia la versión seleccionada, reseteamos el textarea.
  useEffect(() => { setContenido(versionActual.contenido); setNotas(''); setMostrarSandbox(false); }, [versionActual.id]);

  const cambios = contenido !== versionActual.contenido;
  const charsContent = contenido.length;

  async function guardarNuevaVersion() {
    if (!cambios) { setErr('No hay cambios para guardar'); return; }
    if (!notas.trim()) { setErr('Agregá una nota explicando el cambio'); return; }
    setSaving(true); setErr(null);
    try {
      // Obtener current user para created_by
      const { data: { user } } = await supabase.auth.getUser();

      const nuevaVersion = (versionActual.version || 0) + 1;
      const { data: row, error: err1 } = await supabase
        .from('prompts_sistema')
        .insert({
          key:        keyPrompt,
          version:    nuevaVersion,
          contenido,
          notas:      notas.trim(),
          activo:     false,
          created_by: user?.id || null,
        })
        .select('id')
        .single();
      if (err1) throw err1;

      // Activar la nueva versión via RPC (atómico).
      const { error: err2 } = await supabase.rpc('activar_prompt', { p_id: row.id });
      if (err2) throw err2;

      setMostrarNueva(false);
      setNotas('');
      await onGuardado();
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="sp-editor">
      <div className="sp-editor-meta">
        <span className="sp-editor-meta-pill sp-editor-meta-pill--activa">
          ✓ v{versionActual.version} activa
        </span>
        <span className="sp-editor-meta-fecha">
          Publicada {fmtDate(versionActual.created_at)}
        </span>
        {versionActual.notas && (
          <span className="sp-editor-meta-notas" title={versionActual.notas}>
            · {versionActual.notas}
          </span>
        )}
      </div>

      <textarea
        className="sp-textarea"
        value={contenido}
        onChange={e => setContenido(e.target.value)}
        spellCheck={false}
      />

      <div className="sp-editor-footer">
        <span className="sp-editor-chars">
          {charsContent.toLocaleString('es-CL')} caracteres
          {cambios && <span className="sp-editor-changed"> · sin guardar</span>}
        </span>
        <div className="sp-editor-actions">
          {SANDBOX_ROLE[keyPrompt] && !mostrarNueva && (
            <button
              type="button"
              className="sp-btn-secondary"
              onClick={() => setMostrarSandbox(s => !s)}
              title="Probar el prompt actual con un mensaje de prueba antes de publicar"
            >
              {mostrarSandbox ? '▾ Cerrar sandbox' : '▸ Probar en sandbox'}
            </button>
          )}
          {cambios && !mostrarNueva && (
            <>
              <button
                type="button"
                className="sp-btn-secondary"
                onClick={() => setContenido(versionActual.contenido)}
              >
                Descartar cambios
              </button>
              <button
                type="button"
                className="sp-btn-primary"
                onClick={() => setMostrarNueva(true)}
              >
                Guardar como nueva versión…
              </button>
            </>
          )}
        </div>
      </div>

      {mostrarSandbox && SANDBOX_ROLE[keyPrompt] && (
        <SandboxPanel
          keyPrompt={keyPrompt}
          role={SANDBOX_ROLE[keyPrompt]}
          contenido={contenido}
        />
      )}

      {mostrarNueva && (
        <div className="sp-nueva-version">
          <h3>Crear v{(versionActual.version || 0) + 1}</h3>
          <p className="sp-nueva-version-desc">
            Esta versión queda activa de inmediato. La v{versionActual.version} pasa al historial
            y puedes volver a activarla en cualquier momento.
          </p>
          <label className="sp-nueva-version-label">Nota del cambio (obligatoria)</label>
          <input
            type="text"
            className="sp-nueva-version-input"
            value={notas}
            onChange={e => setNotas(e.target.value)}
            placeholder="Ej: Tono más empático en escenario 09; agregar Ley 20.016"
            maxLength={300}
            autoFocus
          />
          {err && <div className="sp-error" style={{marginTop:8}}>⚠ {err}</div>}
          <div className="sp-nueva-version-actions">
            <button
              type="button"
              className="sp-btn-secondary"
              onClick={() => { setMostrarNueva(false); setErr(null); }}
              disabled={saving}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="sp-btn-primary"
              onClick={guardarNuevaVersion}
              disabled={saving || !cambios}
            >
              {saving ? 'Guardando…' : 'Publicar v' + ((versionActual.version || 0) + 1)}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Sandbox: probar un prompt con mensaje de prueba (Sprint C3.b parte 2) ──
function SandboxPanel({ keyPrompt, role, contenido }) {
  const [mensaje,    setMensaje]    = useState('');
  const [respuesta,  setRespuesta]  = useState(null); // { reply, meta } o null
  const [enviando,   setEnviando]   = useState(false);
  const [err,        setErr]        = useState(null);
  const [ctxNombre,  setCtxNombre]  = useState('Pablo Otero');
  const [ctxInm,     setCtxInm]     = useState('Inmobiliaria Demo S.A.');
  const [ctxEsp,     setCtxEsp]     = useState('Estructural');

  async function probar() {
    if (!mensaje.trim()) { setErr('Escribí un mensaje de prueba'); return; }
    setEnviando(true); setErr(null); setRespuesta(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Sesión expirada');

      const r = await fetch('/api/vera-staff', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          role,
          message: mensaje.trim(),
          prompt_override: contenido,
          context: { nombre: ctxNombre, inmobiliaria: ctxInm, especialidad: ctxEsp },
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || `HTTP ${r.status}`);
      setRespuesta(data);
    } catch (e) {
      setErr(e.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="sp-sandbox">
      <div className="sp-sandbox-header">
        <h3>Sandbox — probar este prompt con un mensaje real</h3>
        <p className="sp-sandbox-desc">
          Llama a Claude con el contenido actual del editor (sin guardar nada). El consumo
          se loguea como <code>vera-staff:sandbox:{role}</code> en <code>consumo_tokens</code>.
        </p>
      </div>

      <div className="sp-sandbox-ctx">
        <label className="sp-sandbox-ctx-label">Contexto del usuario simulado</label>
        <div className="sp-sandbox-ctx-grid">
          <input
            type="text" value={ctxNombre}
            onChange={e => setCtxNombre(e.target.value)}
            placeholder="Nombre"
          />
          <input
            type="text" value={ctxInm}
            onChange={e => setCtxInm(e.target.value)}
            placeholder="Inmobiliaria"
          />
          <input
            type="text" value={ctxEsp}
            onChange={e => setCtxEsp(e.target.value)}
            placeholder="Especialidad"
          />
        </div>
      </div>

      <label className="sp-sandbox-label">Mensaje de prueba</label>
      <textarea
        className="sp-sandbox-input"
        value={mensaje}
        onChange={e => setMensaje(e.target.value)}
        placeholder="Ej: ¿qué hago con un caso crítico de filtración por garantía vencida?"
        rows={3}
      />

      {err && <div className="sp-error" style={{marginTop:8}}>⚠ {err}</div>}

      <div className="sp-sandbox-actions">
        <button
          type="button"
          className="sp-btn-primary"
          onClick={probar}
          disabled={enviando || !mensaje.trim()}
        >
          {enviando ? 'Esperando respuesta…' : '▶ Probar'}
        </button>
      </div>

      {respuesta && (
        <div className="sp-sandbox-respuesta">
          <div className="sp-sandbox-respuesta-meta">
            <strong>Respuesta de Vera ({role})</strong>
            <span className="sp-sandbox-respuesta-tokens">
              {respuesta.meta?.inputTokens} in · {respuesta.meta?.outputTokens} out · {respuesta.meta?.model}
            </span>
          </div>
          <div className="sp-sandbox-respuesta-body">{respuesta.reply}</div>
        </div>
      )}
    </div>
  );
}

// ── Historial de versiones ─────────────────────────────────────────────
function Historial({ versiones, onActivar }) {
  const [diff, setDiff] = useState(null); // { versionVer, versionActiva }
  const activa = versiones.find(v => v.activo) || null;

  if (versiones.length === 0) {
    return <div className="sp-empty">Sin versiones todavía.</div>;
  }
  return (
    <div className="sp-historial">
      {versiones.map(v => (
        <div key={v.id} className={`sp-historial-item${v.activo ? ' activa' : ''}`}>
          <div className="sp-historial-titulo">
            <span className="sp-historial-version">v{v.version}</span>
            {v.activo && <span className="sp-historial-badge">Activa</span>}
            <span className="sp-historial-fecha">{fmtDate(v.created_at)}</span>
          </div>
          {v.notas && <div className="sp-historial-notas">{v.notas}</div>}
          <div className="sp-historial-meta">
            {v.contenido.length.toLocaleString('es-CL')} caracteres
          </div>
          <div className="sp-historial-actions">
            {!v.activo && activa && (
              <button
                type="button"
                className="sp-btn-secondary"
                onClick={() => setDiff({ versionVer: v, versionActiva: activa })}
              >
                Comparar con activa
              </button>
            )}
            {!v.activo && (
              <button
                type="button"
                className="sp-btn-secondary"
                onClick={() => onActivar(v.id)}
              >
                Activar esta versión
              </button>
            )}
          </div>
        </div>
      ))}

      {diff && (
        <ModalDiff
          versionVer={diff.versionVer}
          versionActiva={diff.versionActiva}
          onClose={() => setDiff(null)}
        />
      )}
    </div>
  );
}

// ── Modal con diff visual entre dos versiones ──────────────────────────
// Usa diff línea por línea con LCS (Longest Common Subsequence) para
// detectar bloques agregados/eliminados sin librerías externas.
function ModalDiff({ versionVer, versionActiva, onClose }) {
  const lineas = useMemo(
    () => computarDiff(versionVer.contenido, versionActiva.contenido),
    [versionVer.contenido, versionActiva.contenido]
  );

  const stats = useMemo(() => {
    const added   = lineas.filter(l => l.tipo === 'add').length;
    const removed = lineas.filter(l => l.tipo === 'del').length;
    return { added, removed };
  }, [lineas]);

  return (
    <div className="sp-overlay" onClick={onClose}>
      <div className="sp-modal-diff" onClick={e => e.stopPropagation()}>
        <div className="sp-modal-diff-header">
          <div>
            <h2>Comparando v{versionVer.version} vs v{versionActiva.version} (activa)</h2>
            <div className="sp-modal-diff-stats">
              <span style={{color:'#059669'}}>+{stats.added} agregadas</span>
              <span style={{color:'#dc2626'}}>−{stats.removed} eliminadas</span>
              <span className="sp-modal-diff-leyenda">
                Verde: solo en v{versionActiva.version} · Rojo: solo en v{versionVer.version}
              </span>
            </div>
          </div>
          <button type="button" className="sp-btn-cerrar" onClick={onClose}>✕</button>
        </div>
        <div className="sp-modal-diff-body">
          {lineas.length === 0 ? (
            <div className="sp-empty">Las dos versiones son idénticas.</div>
          ) : (
            <pre className="sp-diff-pre">
              {lineas.map((l, i) => (
                <div key={i} className={`sp-diff-line sp-diff-${l.tipo}`}>
                  <span className="sp-diff-marker">
                    {l.tipo === 'add' ? '+' : l.tipo === 'del' ? '−' : ' '}
                  </span>
                  <span className="sp-diff-text">{l.texto || ' '}</span>
                </div>
              ))}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Diff línea por línea (LCS clásico) ─────────────────────────────────
// Devuelve array de { tipo: 'eq' | 'add' | 'del', texto }
// 'add' = línea presente en `b` (versión activa) y no en `a`.
// 'del' = línea presente en `a` (versión vieja) y no en `b`.
function computarDiff(a, b) {
  const linesA = (a || '').split('\n');
  const linesB = (b || '').split('\n');
  const m = linesA.length, n = linesB.length;

  // LCS DP. Para prompts ~25KB / ~500 líneas → 250k celdas, OK.
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = linesA[i] === linesB[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (linesA[i] === linesB[j]) {
      out.push({ tipo: 'eq', texto: linesA[i] });
      i++; j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ tipo: 'del', texto: linesA[i] });
      i++;
    } else {
      out.push({ tipo: 'add', texto: linesB[j] });
      j++;
    }
  }
  while (i < m) { out.push({ tipo: 'del', texto: linesA[i++] }); }
  while (j < n) { out.push({ tipo: 'add', texto: linesB[j++] }); }
  return out;
}
