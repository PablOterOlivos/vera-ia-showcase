// AdminDocumentos — wrapper del componente RepositorioPlanos que ya existe
// en el flujo ejecutivo. Aplicar la misma UI dentro del panel admin sin
// duplicar lógica. Sprint 13.12 / B2.
import React from 'react';
import RepositorioPlanos from '../RepositorioPlanos';

export default function AdminDocumentos() {
  return <RepositorioPlanos />;
}
