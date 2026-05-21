import React, { useEffect, useState } from 'react';
import { EJES, calcularScores, scoreGeneral, scoresVacios, scoreColor } from '../lib/scoring';

// Re-exports para consumidores existentes (Dashboard, CalendarioMantencion)
export { EJES, calcularScores, scoreGeneral, scoresVacios };

// ── BarrasCumplimiento (ex-RadarSVG) ────────────────────────────────────────
//
// Refactor B3.5: el radar SVG no aportaba cuando todos los ejes estaban
// al 100% (queda un pentágono perfecto, sin información). Ahora usamos
// barras horizontales por categoría:
//   - Comparación inmediata entre ejes (lectura izquierda → derecha).
//   - Tracking visual claro hasta el 100% (mostramos barra llena).
//   - El color del fill es el del eje (instalaciones azul, terminaciones
//     rosa, etc.); el color del valor numérico viene de scoreColor()
//     para que un eje rojo se distinga de uno verde.
//
// Mantenemos el nombre `RadarSVG` como export para no romper imports
// existentes — es solo un alias del nuevo BarrasCumplimiento.
export function BarrasCumplimiento({ scores, size = 'md' }) {
  const isSm = size === 'sm';
  const labelSize = isSm ? 10 : 12;
  const valueSize = isSm ? 11 : 13;
  const trackHeight = isSm ? 6 : 10;
  const rowGap = isSm ? 8 : 12;
  const labelWidth = isSm ? 90 : 110;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: rowGap, padding: isSm ? '4px 0' : '8px 0' }}>
      {EJES.map((eje) => {
        const val = scores?.[eje.key] ?? 0;
        const valueColor = scoreColor(val);
        return (
          <div key={eje.key} style={{
            display: 'grid',
            gridTemplateColumns: `${labelWidth}px 1fr 44px`,
            alignItems: 'center',
            gap: isSm ? 8 : 12,
          }}>
            {/* Label con dot del color del eje */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: 6,
              fontSize: labelSize, color: 'var(--text-soft, #5f5e5a)',
              fontWeight: 500, minWidth: 0,
            }}>
              <span style={{
                width: 8, height: 8, borderRadius: 2,
                background: eje.color, flexShrink: 0,
              }} />
              <span style={{
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>{eje.label}</span>
            </div>

            {/* Track + fill */}
            <div style={{
              height: trackHeight,
              background: 'var(--bg-muted, #f5f4f0)',
              borderRadius: trackHeight / 2,
              overflow: 'hidden',
              position: 'relative',
            }}>
              <div style={{
                width: `${Math.max(0, Math.min(100, val))}%`,
                height: '100%',
                background: eje.color,
                borderRadius: trackHeight / 2,
                transition: 'width 0.4s ease',
              }} />
            </div>

            {/* Valor numérico (color por score, no por eje) */}
            <div style={{
              fontSize: valueSize,
              fontWeight: 600,
              color: valueColor,
              fontVariantNumeric: 'tabular-nums',
              textAlign: 'right',
            }}>
              {val}%
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Alias para no romper consumidores que importaban `RadarSVG`.
export const RadarSVG = BarrasCumplimiento;

// ── IndicadorGeneral ────────────────────────────────────────────────────────

export function IndicadorGeneral({ scores, codigoVivienda, propietarioNombre }) {
  const general = scoreGeneral(scores || {});
  const color = scoreColor(general);
  const estado = general >= 75 ? 'Bueno' : general >= 50 ? 'Regular' : 'Crítico';

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
      <div style={{
        width: 52, height: 52, borderRadius: '50%',
        border: `2px solid ${color}`, color,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 16, fontWeight: 500, flexShrink: 0,
      }}>
        {general}%
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-strong, #1a1a18)' }}>
          {codigoVivienda || '—'}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-muted, #888780)' }}>
          {propietarioNombre || '—'} · {estado}
        </div>
      </div>
    </div>
  );
}

// ── Leyenda con valores por eje ─────────────────────────────────────────────

export function LeyendaEjes({ scores }) {
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))',
      gap: 8,
      marginTop: 8,
    }}>
      {EJES.map((e) => {
        const val = scores?.[e.key] ?? 0;
        const c = scoreColor(val);
        return (
          <div key={e.key} style={{
            display: 'flex', alignItems: 'center', gap: 6,
            fontSize: 11, color: 'var(--text-soft, #5f5e5a)',
          }}>
            <span style={{
              width: 8, height: 8, borderRadius: 2,
              background: e.color, flexShrink: 0,
            }} />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {e.label}
            </span>
            <span style={{ color: c, fontWeight: 600 }}>{val}%</span>
          </div>
        );
      })}
    </div>
  );
}

// ── Tabla de cumplimiento ───────────────────────────────────────────────────

export function TablaCompliance({ viviendas, scoresMap, onSelect, selectedId }) {
  const sorted = [...(viviendas || [])].sort((a, b) => {
    const sa = scoreGeneral(scoresMap?.[a.id] || {});
    const sb = scoreGeneral(scoresMap?.[b.id] || {});
    return sa - sb;
  });

  const thStyle = {
    padding: '8px 8px', textAlign: 'left', color: 'var(--text-muted, #888780)',
    fontSize: 10, fontWeight: 600, letterSpacing: '.06em',
    textTransform: 'uppercase',
  };

  return (
    <div style={{ overflowX: 'auto', border: '0.5px solid var(--border-soft)', borderRadius: 10, background: 'var(--bg-card, #fff)' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
        <thead>
          <tr style={{ borderBottom: '0.5px solid var(--border-soft)' }}>
            <th style={thStyle}>Vivienda</th>
            <th style={thStyle}>Propietario</th>
            {EJES.map((e) => (
              <th key={e.key} style={{ ...thStyle, color: e.color }}>{e.label}</th>
            ))}
            <th style={thStyle}>General</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((v) => {
            const sc = scoresMap?.[v.id] || {};
            const gen = scoreGeneral(sc);
            const color = scoreColor(gen);
            const isSel = v.id === selectedId;
            return (
              <tr
                key={v.id}
                onClick={() => onSelect?.(v)}
                style={{
                  borderBottom: '0.5px solid var(--border-hairline)',
                  cursor: 'pointer',
                  background: isSel ? 'var(--bg-muted)' : 'transparent',
                }}
              >
                <td style={{ padding: '10px 8px', fontWeight: 600, color: 'var(--text-strong, #1a1a18)' }}>
                  {v.codigo_vivienda || '—'}
                </td>
                <td style={{ padding: '10px 8px', color: 'var(--text-soft, #5f5e5a)' }}>
                  {v.propietarios?.[0]?.nombre_completo
                    || v.propietario?.nombre_completo
                    || '—'}
                </td>
                {EJES.map((e) => {
                  const val = sc[e.key] ?? 0;
                  const c = scoreColor(val);
                  return (
                    <td key={e.key} style={{ padding: '10px 8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div style={{
                          width: 40, height: 4, background: 'var(--bg-muted)', borderRadius: 2,
                          flexShrink: 0,
                        }}>
                          <div style={{
                            width: `${val}%`, height: '100%', background: c, borderRadius: 2,
                          }} />
                        </div>
                        <span style={{ color: c, fontWeight: 600, fontSize: 11 }}>{val}%</span>
                      </div>
                    </td>
                  );
                })}
                <td style={{ padding: '10px 8px' }}>
                  <span style={{ fontWeight: 600, color, fontSize: 13 }}>{gen}%</span>
                </td>
              </tr>
            );
          })}
          {sorted.length === 0 && (
            <tr>
              <td colSpan={EJES.length + 3} style={{
                padding: 20, textAlign: 'center', color: 'var(--text-muted, #888780)', fontSize: 12,
              }}>
                Sin viviendas
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

// ── Skeleton ────────────────────────────────────────────────────────────────

function SkeletonRect({ h = 12, w = '100%', mt = 0 }) {
  return (
    <div style={{
      height: h, width: w, marginTop: mt,
      background: 'linear-gradient(90deg, var(--bg-muted) 0%, var(--border-soft) 50%, var(--bg-muted) 100%)',
      backgroundSize: '200% 100%',
      animation: 'pm-shimmer 1.4s ease-in-out infinite',
      borderRadius: 4,
    }} />
  );
}

function inyectarKeyframes() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('pm-keyframes')) return;
  const style = document.createElement('style');
  style.id = 'pm-keyframes';
  style.textContent = `@keyframes pm-shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }`;
  document.head.appendChild(style);
}

// ── Componente principal: pentagrama de una vivienda ────────────────────────

export default function PentagramaMantencion({
  viviendaId,
  propietarioNombre,
  codigoVivienda,
  size = 'md',
  scores: scoresProp,
}) {
  const [scores, setScores] = useState(scoresProp || null);
  const [loading, setLoading] = useState(!scoresProp);

  useEffect(() => { inyectarKeyframes(); }, []);

  useEffect(() => {
    if (scoresProp) { setScores(scoresProp); setLoading(false); return; }
    let cancelado = false;
    async function cargar() {
      setLoading(true);
      const s = await calcularScores(viviendaId);
      if (!cancelado) {
        setScores(s);
        setLoading(false);
      }
    }
    if (viviendaId) cargar();
    return () => { cancelado = true; };
  }, [viviendaId, scoresProp]);

  if (loading) {
    const h = size === 'sm' ? 160 : size === 'lg' ? 280 : 220;
    return (
      <div>
        <SkeletonRect h={h} />
        <SkeletonRect h={52} mt={10} />
        <SkeletonRect h={14} mt={10} />
      </div>
    );
  }

  return (
    <div>
      <IndicadorGeneral
        scores={scores || {}}
        codigoVivienda={codigoVivienda}
        propietarioNombre={propietarioNombre}
      />
      {/* Las barras ya muestran label + % por eje, así que LeyendaEjes
          sería redundante (queda exportado por si algún consumidor externo
          lo invoca por separado). */}
      <BarrasCumplimiento scores={scores || {}} size={size} />
    </div>
  );
}
