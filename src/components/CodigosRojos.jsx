import React, { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useQueryError } from '../lib/supabaseQuery';

// Extrae el id de caso desde una fila de agenda_supervisores. Las asignaciones
// nuevas guardan el id en `notas: "caso_id:<uuid>"` porque la FK legacy apunta
// a `solicitudes`. Las antiguas lo tienen en `solicitud_id`.
function agendaCasoId(a) {
  if (a.solicitud_id) return a.solicitud_id;
  if (a.caso_id) return a.caso_id;
  if (typeof a.notas === 'string') {
    const m = a.notas.match(/caso_id:([0-9a-f-]{36})/i);
    if (m) return m[1];
  }
  return null;
}

// ── Scoring ────────────────────────────────────────────────────────────────

const FALLAS = {
  'Filtración': 40, 'Fisuras': 38, 'Fuga': 38, 'Estructura': 35,
  'Gas': 35, 'Eléctrico': 30, 'Humedad': 25, 'Sanitario': 20, 'Radier': 30,
};

const CERRADOS = ['Cerrada', 'Resuelta', 'Rechazada'];

function calcularRiesgo(viviendaId, casos, agenda) {
  const hoy = new Date();
  const casosV = casos.filter((c) => c.vivienda_id === viviendaId);
  const abiertos = casosV.filter((c) => !CERRADOS.includes(c.estado));
  let score = 0;

  // Factor 1 — tipo de falla (máx 40 pts)
  abiertos.forEach((c) => {
    score = Math.max(score, FALLAS[c.partida] || 0);
    if (c.impacto_funcional === 'Riesgo seguridad') score += 10;
    else if (c.impacto_funcional === 'Afecta uso del espacio') score += 5;
  });

  // Factor 2 — días abierto (máx 30 pts aprox)
  abiertos.forEach((c) => {
    const d = Math.floor((hoy - new Date(c.fecha_ingreso)) / 86400000);
    if (d > 30) score += 30;
    else if (d > 15) score += 20;
    else if (d > 10) score += 15;
    else if (d > 5) score += 8;
  });

  // Factor 3 — reincidencia (máx 20 pts)
  if (casosV.length >= 5) score += 20;
  else if (casosV.length >= 3) score += 15;
  else if (casosV.length >= 2) score += 8;

  // Factor 4 — sin visita programada (+10 pts)
  const tieneVisita = agenda.some((a) => {
    const cid = agendaCasoId(a);
    return cid && abiertos.some((c) => c.id === cid);
  });
  if (abiertos.length > 0 && !tieneVisita) score += 10;

  return Math.min(score, 100);
}

function nivel(score) {
  if (score >= 70) return {
    texto: 'Crítico',
    color: 'var(--sev-critico, #B84A3A)',          // acento (borde lateral, barra)
    tc: 'var(--sev-critico-text, #9B3A2E)',         // label textual
    bg: 'transparent',                              // sin fill invasivo
    border: 'var(--border-soft)',                   // card border neutro
  };
  if (score >= 40) return {
    texto: 'Atención',
    color: 'var(--sev-medio, #EF9F27)',
    tc: 'var(--sev-medio, #633806)',
    bg: 'transparent',
    border: 'var(--border-soft)',
  };
  return {
    texto: 'Normal',
    color: 'var(--sev-ok, #3a6e10)',
    tc: 'var(--sev-ok, #27500a)',
    bg: 'transparent',
    border: 'var(--border-soft)',
  };
}

function triggers(viviendaId, casos, agenda) {
  const hoy = new Date();
  const casosV = casos.filter((c) => c.vivienda_id === viviendaId);
  const abiertos = casosV.filter((c) => !CERRADOS.includes(c.estado));
  const t = [];

  const criticas = ['Filtración', 'Fisuras', 'Fuga', 'Gas', 'Eléctrico', 'Estructura', 'Radier'];
  abiertos.forEach((c) => {
    if (criticas.includes(c.partida))
      t.push({ texto: `${c.partida} activa`, nivel: 'rojo' });
    if (c.impacto_funcional === 'Riesgo seguridad')
      t.push({ texto: 'Riesgo habitabilidad', nivel: 'rojo' });
  });
  abiertos.forEach((c) => {
    const d = Math.floor((hoy - new Date(c.fecha_ingreso)) / 86400000);
    if (d > 0) t.push({ texto: `${d} días abierto`, nivel: d > 10 ? 'rojo' : 'amarillo' });
  });
  if (casosV.length >= 3) t.push({ texto: `${casosV.length} casos históricos`, nivel: 'rojo' });
  else if (casosV.length >= 2) t.push({ texto: `${casosV.length} casos históricos`, nivel: 'amarillo' });

  const tieneVisita = agenda.some((a) => {
    const cid = agendaCasoId(a);
    return cid && abiertos.some((c) => c.id === cid);
  });
  if (abiertos.length > 0 && !tieneVisita)
    t.push({ texto: 'Sin visita programada', nivel: 'rojo' });

  // dedupe por texto
  const seen = new Set();
  return t.filter((x) => {
    if (seen.has(x.texto)) return false;
    seen.add(x.texto);
    return true;
  }).slice(0, 5);
}

// ── Card de riesgo ─────────────────────────────────────────────────────────

function CardRiesgo({ v, casos, agenda, highlight, cardRef }) {
  const hoy = new Date();
  const nv = nivel(v.score);
  const casosV = casos.filter((c) => c.vivienda_id === v.id);
  const abiertos = casosV.filter((c) => !CERRADOS.includes(c.estado));
  const trig = triggers(v.id, casos, agenda);

  const maxDias = abiertos.length
    ? Math.max(...abiertos.map((c) =>
        Math.floor((hoy - new Date(c.fecha_ingreso)) / 86400000)))
    : 0;

  const especialista = abiertos[0]?.especialista_asignado
    || abiertos[0]?.asignado_a || null;
  const colorEsp = especialista?.includes('Ana') ? '#378ADD'
    : especialista?.includes('Juan') ? '#7F77DD' : '#639922';

  const visita = agenda
    .filter((a) => {
      const cid = agendaCasoId(a);
      return cid && abiertos.some((c) => c.id === cid);
    })
    .sort((a, b) => new Date(a.fecha_visita) - new Date(b.fecha_visita))[0];

  return (
    <div ref={cardRef} style={{
      border: '0.5px solid var(--border-soft)',
      borderLeft: `3px solid ${nv.color}`,
      borderRadius: 10,
      padding: 14, background: 'var(--bg-card)', marginBottom: 10,
      boxShadow: highlight ? `0 0 0 2px ${nv.color}33` : 'none',
      transition: 'box-shadow 0.4s',
    }}>
      {/* Header */}
      <div style={{
        display: 'flex', justifyContent: 'space-between',
        alignItems: 'flex-start', marginBottom: 10,
      }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-strong)' }}>
            {v.codigo_vivienda}
            {v.propietarios?.[0] && ` · ${v.propietarios[0].nombre_completo}`}
          </div>
          {v.direccion && (
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{v.direccion}</div>
          )}
        </div>
        <span style={{
          fontSize: 10, fontWeight: 600, letterSpacing: '.04em',
          textTransform: 'uppercase',
          color: nv.tc, whiteSpace: 'nowrap', marginLeft: 8,
          flexShrink: 0,
        }}>{nv.texto}</span>
      </div>

      {/* Triggers */}
      {trig.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 10 }}>
          {trig.map((t, i) => (
            <span key={i} style={{
              fontSize: 10, fontWeight: 500, padding: '2px 8px', borderRadius: 10,
              background: 'var(--bg-muted)',
              color: t.nivel === 'rojo'
                ? 'var(--sev-critico-text, #9B3A2E)'
                : 'var(--sev-medio, #633806)',
              border: `0.5px solid ${t.nivel === 'rojo'
                ? 'var(--sev-critico-border, #e8c4bc)'
                : 'var(--sev-medio-border, #f2d9a6)'}`,
            }}>{t.texto}</span>
          ))}
        </div>
      )}

      {/* Métricas */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)',
        gap: 8, marginBottom: 10,
      }}>
        {[
          { v: maxDias, l: 'Días abierto', c: maxDias > 10 ? 'var(--sev-critico, #B84A3A)' : 'var(--sev-medio, #EF9F27)' },
          { v: casosV.length, l: 'Casos históricos', c: casosV.length >= 3 ? 'var(--sev-critico, #B84A3A)' : 'var(--sev-medio, #EF9F27)' },
          { v: v.score, l: 'Score riesgo', c: nv.color },
        ].map((m, i) => (
          <div key={i} style={{
            background: 'var(--bg-app)', borderRadius: 6, padding: 8, textAlign: 'center',
          }}>
            <div style={{ fontSize: 18, fontWeight: 500, color: m.c }}>{m.v}</div>
            <div style={{ fontSize: 9, color: 'var(--text-muted)', marginTop: 2 }}>{m.l}</div>
          </div>
        ))}
      </div>

      {/* Barra */}
      <div style={{
        height: 4, background: 'var(--bg-muted)', borderRadius: 2,
        overflow: 'hidden', marginBottom: 10,
      }}>
        <div style={{
          width: `${v.score}%`, height: '100%', background: nv.color,
          borderRadius: 2, transition: 'width 0.6s',
        }} />
      </div>

      {/* Footer */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 6,
        paddingTop: 8, borderTop: '0.5px solid var(--border-hairline)', fontSize: 11,
      }}>
        {especialista ? (
          <>
            <div style={{
              width: 8, height: 8, borderRadius: '50%',
              background: colorEsp, flexShrink: 0,
            }} />
            <span style={{ color: 'var(--text-strong)', fontWeight: 500 }}>{especialista}</span>
          </>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>Sin asignar</span>
        )}
        <span style={{
          marginLeft: 'auto', fontWeight: 600, fontSize: 10,
          color: visita ? 'var(--sev-ok, #639922)' : 'var(--sev-critico-text, #9B3A2E)',
        }}>
          {visita
            ? 'Visita: ' + new Date(visita.fecha_visita)
                .toLocaleDateString('es-CL', {
                  day: 'numeric', month: 'short',
                  hour: '2-digit', minute: '2-digit',
                })
            : 'Sin visita programada'}
        </span>
      </div>
    </div>
  );
}

// ── Componente principal ───────────────────────────────────────────────────

export default function CodigosRojos({ onCodigosRojos, deepLinkId }) {
  // Ref map vivienda.id -> DOM node para auto-scroll desde deep-link.
  const cardRefs = useRef({});
  const [highlightId, setHighlightId] = useState(null);
  const [viviendas, setViviendas]                   = useState([]);
  const [casos, setCasos]                           = useState([]);
  const [agenda, setAgenda]                         = useState([]);
  const [loading, setLoading]                       = useState(true);
  const [ultimaActualizacion, setUltimaActualizacion] = useState(null);
  const [tick, setTick]                             = useState(0);
  const { setAsyncError, throwIfError }             = useQueryError();

  // Propaga errores async al ErrorBoundary.
  throwIfError();

  const cargar = useCallback(async () => {
    setLoading(true);
    try {
      // 1) Intento vía view SQL (v_codigos_rojos) — fuente única si existe.
      //    Si la view no está creada en este entorno, caemos al cálculo cliente.
      const { data: viewData, error: viewErr } = await supabase
        .from('v_codigos_rojos')
        .select('*')
        .limit(2000);
      if (!viewErr && Array.isArray(viewData) && viewData.length >= 0) {
        // Normalizar al shape que espera el render (v + score + propietarios).
        const normalizado = viewData.map((r) => ({
          id: r.vivienda_id,
          codigo_vivienda: r.codigo_vivienda,
          direccion: r.direccion,
          // Normalizamos a array porque el render usa v.propietarios[0]
          propietarios: r.propietario ? [{ nombre_completo: r.propietario }] : [],
          score: r.score,
          _casos_abiertos: r.casos_abiertos,
          _total_casos: r.total_casos,
          _dias_max: r.dias_max_abierto,
        }));
        // Cargamos casos/agenda igual para los chips de triggers por-vivienda.
        const [{ data: casosNuevos }, { data: solicitudesAnt }, { data: ag }] = await Promise.all([
          supabase.from('casos_postventa')
            .select('id,estado,partida,impacto_funcional,fecha_ingreso,vivienda_id,especialista_asignado')
            .order('fecha_ingreso', { ascending: false }).limit(5000),
          supabase.from('solicitudes')
            .select('id,estado,partida,fecha_ingreso,vivienda_id,asignado_a')
            .order('fecha_ingreso', { ascending: false }).limit(5000),
          supabase.from('agenda_supervisores')
            .select('solicitud_id,supervisor,fecha_visita,estado,notas')
            .in('estado', ['Confirmado', 'Reservado']).limit(2000),
        ]);
        setViviendas(normalizado);
        setCasos(((casosNuevos?.length ?? 0) > 0 ? casosNuevos : solicitudesAnt) || []);
        setAgenda(ag || []);
        setUltimaActualizacion(new Date());
        return;
      }

      // 2) Fallback cliente — el comportamiento original.
      // Límites para evitar full-scan en prod. No se filtran casos cerrados
      // server-side porque `calcularRiesgo` los usa para reincidencia histórica.
      const [
        { data: vivs },
        { data: casosNuevos },
        { data: solicitudesAnt },
        { data: ag },
      ] = await Promise.all([
        supabase.from('viviendas')
          .select('id,codigo_vivienda,direccion,propietarios(nombre_completo)')
          .limit(2000),
        supabase.from('casos_postventa')
          .select('id,estado,partida,impacto_funcional,fecha_ingreso,vivienda_id,especialista_asignado')
          .order('fecha_ingreso', { ascending: false })
          .limit(5000),
        supabase.from('solicitudes')
          .select('id,estado,partida,fecha_ingreso,vivienda_id,asignado_a')
          .order('fecha_ingreso', { ascending: false })
          .limit(5000),
        supabase.from('agenda_supervisores')
          .select('solicitud_id,supervisor,fecha_visita,estado,notas')
          .in('estado', ['Confirmado', 'Reservado'])
          .limit(2000),
      ]);

      const casosData = (casosNuevos?.length > 0 ? casosNuevos : solicitudesAnt) || [];
      const agendaData = ag || [];

      const conScore = (vivs || [])
        .map((v) => ({ ...v, score: calcularRiesgo(v.id, casosData, agendaData) }))
        .filter((v) => v.score > 0)
        .sort((a, b) => b.score - a.score);

      setViviendas(conScore);
      setCasos(casosData);
      setAgenda(agendaData);
      setUltimaActualizacion(new Date());
    } catch (err) {
      setViviendas([]); setCasos([]); setAgenda([]);
      setAsyncError(err);
    } finally {
      setLoading(false);
    }
  }, [setAsyncError]);

  useEffect(() => {
    cargar();
    const iv = setInterval(cargar, 5 * 60 * 1000);

    // Realtime — cualquier cambio en las tablas relevantes refresca el dashboard.
    const ch = supabase
      .channel('cr-emergencias')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'casos_postventa' }, cargar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'solicitudes' }, cargar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agenda_supervisores' }, cargar)
      .subscribe();

    return () => {
      clearInterval(iv);
      supabase.removeChannel(ch);
    };
  }, [cargar]);

  // Deep-link: cuando llega deepLinkId (id de caso), buscar su vivienda y
  // hacer scroll + highlight temporal. Requiere que `casos` esté cargado.
  useEffect(() => {
    if (!deepLinkId || !casos.length) return;
    const caso = casos.find((c) => c.id === deepLinkId);
    const vivId = caso?.vivienda_id;
    if (!vivId) return;
    // Pequeño timeout para que la card esté montada después de re-render.
    const t = setTimeout(() => {
      const node = cardRefs.current[vivId];
      if (node?.scrollIntoView) node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightId(vivId);
    }, 150);
    const t2 = setTimeout(() => setHighlightId(null), 3500);
    return () => { clearTimeout(t); clearTimeout(t2); };
  }, [deepLinkId, casos]);

  // Refrescar "hace N min" cada 30s
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const rojos = viviendas.filter((v) => v.score >= 70);
  const amarillos = viviendas.filter((v) => v.score >= 40 && v.score < 70);

  // Notificar al padre el conteo de códigos rojos
  useEffect(() => {
    if (typeof onCodigosRojos === 'function') onCodigosRojos(rojos.length);
  }, [rojos.length, onCodigosRojos]);

  const diasProm = (() => {
    const ab = casos.filter((c) => !CERRADOS.includes(c.estado));
    if (!ab.length) return 0;
    const hoy = new Date();
    return Math.round(
      ab.reduce((s, c) => s + Math.floor((hoy - new Date(c.fecha_ingreso)) / 86400000), 0) / ab.length
    );
  })();

  const mins = ultimaActualizacion
    ? Math.floor((new Date() - ultimaActualizacion) / 60000)
    : 0;
  // usar tick para forzar re-render
  void tick;

  if (loading && viviendas.length === 0) {
    return (
      <div style={{ padding: 32, color: 'var(--text-muted)', fontSize: 13 }}>
        Calculando riesgos...
      </div>
    );
  }

  return (
    <div style={{
      background: 'var(--bg-app)', padding: '24px 28px 40px',
      maxWidth: 1280, margin: '0 auto', boxSizing: 'border-box',
      display: 'flex', flexDirection: 'column', gap: 16,
      minHeight: 'calc(100vh - 49px)',
    }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{
            fontSize: 22, fontWeight: 600, letterSpacing: '-.02em',
            color: 'var(--text-strong)', margin: 0, lineHeight: 1.2,
          }}>
            Dashboard de emergencias
          </h1>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
            Actualizado hace {mins} min · auto-refresh cada 5 min
          </div>
        </div>
        <button
          onClick={cargar}
          disabled={loading}
          className="cr-actualizar-btn"
          style={{
            fontSize: 11, padding: '7px 14px',
            border: 'none', borderRadius: 7, cursor: loading ? 'wait' : 'pointer',
            fontWeight: 500,
          }}
        >
          {loading ? 'Actualizando…' : 'Actualizar'}
        </button>
      </div>

      {/* KPIs */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10,
      }}>
        {[
          { l: 'Códigos rojos',     v: rojos.length,     c: 'var(--sev-critico-strong, #C83C3C)', s: 'Acción inmediata' },
          { l: 'Alertas amarillas', v: amarillos.length, c: 'var(--sev-medio, #EF9F27)', s: 'Monitoreo activo' },
          { l: 'Días prom. abierto', v: diasProm,        c: diasProm > 10 ? 'var(--sev-critico-strong, #C83C3C)' : 'var(--text-strong)', s: 'SLA límite: 5 días' },
          { l: 'Viviendas afectadas', v: viviendas.length, c: 'var(--text-strong)', s: 'con riesgo activo' },
        ].map((k, i) => (
          <div key={i} style={{
            background: 'var(--bg-card)', border: '0.5px solid var(--border-soft)',
            borderRadius: 10, padding: 14,
          }}>
            <div style={{
              fontSize: 10, fontWeight: 600, letterSpacing: '.06em',
              textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 6,
            }}>{k.l}</div>
            <div style={{ fontSize: 26, fontWeight: 500, color: k.c, lineHeight: 1 }}>{k.v}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{k.s}</div>
          </div>
        ))}
      </div>

      {/* Sin emergencias */}
      {viviendas.length === 0 && (
        <div style={{
          textAlign: 'center', padding: '48px 24px',
          background: 'var(--sev-ok-bg, #eaf3de)', borderRadius: 12,
          border: '0.5px solid var(--border-soft, #c0dd97)',
        }}>
          <div style={{ fontSize: 32, marginBottom: 12 }}>✓</div>
          <div style={{ fontSize: 16, fontWeight: 500, color: 'var(--sev-ok, #27500a)', marginBottom: 8 }}>
            Sin emergencias activas
          </div>
          <div style={{ fontSize: 12, color: 'var(--sev-ok, #3b6d11)' }}>
            Todas las viviendas están dentro de los parámetros normales.
          </div>
        </div>
      )}

      {/* Códigos rojos */}
      {rojos.length > 0 && (
        <div style={{
          background: 'var(--bg-card)', border: '0.5px solid var(--border-soft)',
          borderRadius: 10, padding: 16,
        }}>
          <div style={{
            fontSize: 10, fontWeight: 600, letterSpacing: '.06em',
            textTransform: 'uppercase', color: 'var(--sev-critico-text, #9B3A2E)', marginBottom: 12,
            display: 'flex', alignItems: 'center', gap: 6,
          }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--sev-critico, #B84A3A)' }} />
            Críticos — acción inmediata ({rojos.length})
          </div>
          {rojos.map((v) => (
            <CardRiesgo
              key={v.id}
              v={v}
              casos={casos}
              agenda={agenda}
              highlight={highlightId === v.id}
              cardRef={(el) => { cardRefs.current[v.id] = el; }}
            />
          ))}
        </div>
      )}

      {/* Alertas amarillas */}
      {amarillos.length > 0 && (
        <div style={{
          background: 'var(--bg-card)', border: '0.5px solid var(--border-soft)',
          borderRadius: 10, padding: 16,
        }}>
          <div style={{
            fontSize: 10, fontWeight: 600, letterSpacing: '.06em',
            textTransform: 'uppercase', color: 'var(--sev-medio, #633806)', marginBottom: 12,
            display: 'flex', alignItems: 'center', gap: 6,
          }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--sev-medio, #EF9F27)' }} />
            Atención — monitoreo activo ({amarillos.length})
          </div>
          {amarillos.map((v) => (
            <CardRiesgo
              key={v.id}
              v={v}
              casos={casos}
              agenda={agenda}
              highlight={highlightId === v.id}
              cardRef={(el) => { cardRefs.current[v.id] = el; }}
            />
          ))}
        </div>
      )}

      {/* Criterios de escalamiento */}
      <div style={{
        background: 'var(--bg-card)', border: '0.5px solid var(--border-soft)',
        borderRadius: 10, padding: 16,
      }}>
        <div style={{
          fontSize: 10, fontWeight: 600, letterSpacing: '.06em',
          textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 12,
        }}>
          Criterios de escalamiento automático
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8 }}>
          {[
            {
              titulo: 'Crítico (score ≥ 70)',
              accent: 'var(--sev-critico, #B84A3A)',
              label: 'var(--sev-critico-text, #9B3A2E)',
              items: [
                'Fuga de agua, gas o falla eléctrica',
                'Fisura estructural activa',
                'Filtración que afecta habitabilidad',
                'Caso abierto +10 días sin visita',
                '3 o más casos en la misma vivienda',
              ],
            },
            {
              titulo: 'Atención (score 40-69)',
              accent: 'var(--sev-medio, #EF9F27)',
              label: 'var(--sev-medio, #633806)',
              items: [
                'Caso abierto entre 5 y 10 días',
                '2 casos históricos en la vivienda',
                'Impacto en uso del espacio',
                'Prioridad alta sin asignar',
                'Sin visita programada con caso activo',
              ],
            },
          ].map((b, i) => (
            <div key={i} style={{
              background: 'var(--bg-muted)',
              borderLeft: `3px solid ${b.accent}`,
              borderRadius: 8, padding: '10px 12px',
            }}>
              <div style={{
                fontSize: 10, fontWeight: 600, color: b.label,
                letterSpacing: '.06em', textTransform: 'uppercase', marginBottom: 6,
              }}>
                {b.titulo}
              </div>
              {b.items.map((it, j) => (
                <div key={j} style={{ fontSize: 11, color: 'var(--text-soft)', marginBottom: 3 }}>
                  • {it}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

    </div>
  );
}
