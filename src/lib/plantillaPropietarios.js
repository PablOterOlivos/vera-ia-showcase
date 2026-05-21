// src/lib/plantillaPropietarios.js
// Plantilla CSV compartida entre AdminPropietarios y el onboarding superadmin.
// Mantener una sola fuente garantiza que el formato sea idéntico en ambos
// contextos (cuando el superadmin onboarda un cliente y cuando el admin
// gestiona sus propietarios).
//
// Columnas (orden):
//   - codigo_vivienda *           (obligatoria — vincula al inmueble)
//   - nombre_completo *           (obligatoria — quien es el propietario)
//   - rut                         (formato chileno: 12.345.678-9)
//   - email
//   - telefono                    (con o sin código de país)
//   - direccion                   (de la vivienda — útil cuando difiere del código)
//   - ciudad
//   - fecha_recepcion_municipal   (YYYY-MM-DD — específica de esta vivienda;
//                                   crítico para garantías legales LGUC Art.18.
//                                   Soporta sub-etapas con fechas distintas
//                                   por torre/manzana dentro del mismo proyecto)
//   - canal_ingreso               (valores válidos: 'Chat web', 'App móvil',
//                                   'WhatsApp', 'Teléfono', 'Presencial')
//   - fecha_registro              (YYYY-MM-DD)
//   - notas
//
// El parser de cada componente (AdminPropietarios CSV import + Superadmin
// onboarding paso 4) acepta ambos nombres 'nombre' y 'nombre_completo' por
// compatibilidad histórica, pero la plantilla canónica es 'nombre_completo'.

export const PLANTILLA_HEADERS = [
  'codigo_vivienda',
  'nombre_completo',
  'rut',
  'email',
  'telefono',
  'direccion',
  'ciudad',
  'fecha_recepcion_municipal',
  'canal_ingreso',
  'fecha_registro',
  'notas',
];

const FILAS_EJEMPLO = [
  ['A101', 'Juan Pérez González',  '12.345.678-9', 'juan@email.com',  '+56912345678', 'Av. Apoquindo 1234, Depto 101', 'Las Condes', '2024-03-15', 'Presencial', '2024-06-01', 'Etapa A'],
  ['A102', 'María López Soto',     '9.876.543-2',  'maria@email.com', '+56987654321', 'Av. Apoquindo 1234, Depto 102', 'Las Condes', '2024-03-15', 'WhatsApp',   '2024-06-15', 'Etapa A · inversor'],
  ['B201', 'Carlos Rojas Vera',    '15.432.109-K', '',                '+56955550000', 'Av. Apoquindo 1234, Depto 201', 'Las Condes', '2024-09-22', 'Chat web',   '',           'Etapa B (recepción posterior)'],
];

function csvEscape(v) {
  const s = String(v ?? '');
  return s.includes(',') || s.includes('"') || s.includes('\n')
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

/**
 * Genera el contenido CSV de la plantilla (con BOM para Excel).
 * Útil si se quiere mostrar/copiar el contenido sin descargarlo.
 */
export function generarPlantillaCSV() {
  const rows = [PLANTILLA_HEADERS, ...FILAS_EJEMPLO];
  return '﻿' + rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
}

/**
 * Descarga la plantilla CSV con el nombre `plantilla_propietarios.csv`.
 * Llamar desde un click handler — usa anchor + URL.createObjectURL.
 */
export function descargarPlantillaPropietarios() {
  const csv = generarPlantillaCSV();
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'plantilla_propietarios.csv';
  a.click();
  URL.revokeObjectURL(url);
}
