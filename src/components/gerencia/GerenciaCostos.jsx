import React from 'react';
import StubProximamente from './StubProximamente';

export default function GerenciaCostos() {
  return (
    <StubProximamente
      icon="💰"
      titulo="Costos"
      descripcion="Análisis de costos agregados de la operación postventa."
      items={[
        'Costo total por proyecto y partida',
        'Costo promedio por caso según prioridad',
        'Tendencia mensual de cotizaciones aprobadas',
        'Casos sin cotización vs con cotización',
      ]}
    />
  );
}
