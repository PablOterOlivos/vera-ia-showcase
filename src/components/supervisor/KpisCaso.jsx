import React from 'react';
import InfoTip from '../shared/InfoTip';
import './KpisCaso.css';

function diasEntre(a, b) {
  if (!a || !b) return null;
  return Math.round((new Date(b) - new Date(a)) / 86400000);
}

function StarRow({ nota, label, term }) {
  if (nota == null) return null;
  return (
    <div className="kc-kpi">
      <span className="kc-kpi-key">
        {label}
        {term && <InfoTip term={term} />}
      </span>
      <span className="kc-kpi-val">
        {[1,2,3,4,5].map(n => (
          <span key={n} style={{ color: n <= nota ? '#f59e0b' : 'var(--border-200)', fontSize: 13 }}>★</span>
        ))}
        <span style={{ marginLeft: 4, fontSize: 11, color: 'var(--ink-400)', fontWeight: 600 }}>{nota}/5</span>
      </span>
    </div>
  );
}

export default function KpisCaso({ caso }) {
  const tiempoDias = diasEntre(caso.fecha_ingreso, caso.fecha_cierre);

  // Plazo OT: ¿se cerró dentro del plazo estimado?
  let plazoCumplido = null;
  if (caso.ot_fecha && caso.procedimiento_plazo_dias && caso.fecha_cierre) {
    const limiteMs = new Date(caso.ot_fecha).getTime() + caso.procedimiento_plazo_dias * 86400000;
    plazoCumplido = new Date(caso.fecha_cierre).getTime() <= limiteMs;
  }

  return (
    <div className="kc-wrap">
      <div className="kc-label">📈 KPIs del caso</div>
      <div className="kc-grid">

        {tiempoDias != null && (
          <div className="kc-kpi">
            <span className="kc-kpi-key">Tiempo total</span>
            <span className="kc-kpi-val kc-kpi-val--num">{tiempoDias} día{tiempoDias !== 1 ? 's' : ''}</span>
          </div>
        )}

        {plazoCumplido != null && (
          <div className="kc-kpi">
            <span className="kc-kpi-key">
              Plazo OT
              <InfoTip term="ot" />
            </span>
            <span className={`kc-kpi-badge${plazoCumplido ? ' kc-badge--ok' : ' kc-badge--vencido'}`}>
              {plazoCumplido ? '✓ Cumplido' : '✗ Excedido'}
            </span>
          </div>
        )}

        <StarRow nota={caso.eval_maestro_nota}    label="CSAT maestro"    term="csat" />
        <StarRow nota={caso.eval_supervisor_nota} label="CSAT supervisor" term="csat" />

      </div>
    </div>
  );
}
