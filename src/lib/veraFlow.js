// lib/veraFlow.js
// Helpers compartidos para el flow conversacional de Vera (Sprint 11.1).
//
// Replica la lógica que vive en ChatWidget pero exportada para que
// ClienteVera (cliente autenticado) la consuma sin duplicación.

import { ESPECIALISTAS, getEspecialistaPorPartida } from '../data/arbol';

export const RECINTOS = [
  'Dormitorio principal', 'Dormitorio 2', 'Dormitorio 3',
  'Baño principal', 'Baño visitas', 'Cocina', 'Living', 'Comedor',
  'Logia', 'Terraza', 'Fachada', 'Otro',
];

export const TIEMPOS = [
  'Desde la entrega', 'Menos de 1 mes',
  '1 a 6 meses', '6 meses a 1 año', 'Más de 1 año',
];

export const ELEMENTOS_POR_PARTIDA = {
  Pinturas:   ['Muro', 'Cielo', 'Puerta', 'Ventana', 'Otro'],
  Sanitario:  ['Cañería', 'Grifo/Llave', 'Artefacto', 'Otro'],
  Eléctrico:  ['Enchufe/Interruptor', 'Luminaria', 'Otro'],
  Estructura: ['Piso', 'Muro', 'Cielo', 'Otro'],
  Radier:     ['Piso', 'Muro', 'Cielo', 'Otro'],
  Grifería:   ['Grifo/Llave', 'Cañería', 'Artefacto', 'Otro'],
};
const ELEMENTOS_DEFAULT = ['Muro', 'Cielo', 'Piso', 'Puerta', 'Ventana', 'Artefacto', 'Otro'];

export function elementosParaPartida(partida) {
  return ELEMENTOS_POR_PARTIDA[partida] || ELEMENTOS_DEFAULT;
}

export function inferirImpacto(descripcion = '') {
  const t = descripcion.toLowerCase();
  if (/\b(agua|humedad|gas|electricidad|eléctric|cañer|inunda|filtra|calefón|corriente)\b/.test(t))
    return 'Afecta uso del espacio';
  if (/\b(fisura|grieta|estructura|radier|cimiento|muro estructural|pilar|viga|colapsa)\b/.test(t))
    return 'Riesgo seguridad';
  if (/\b(pintura|estétic|mancha|color|decol|rayon|amarill|mural)\b/.test(t))
    return 'Solo estético';
  return 'Por determinar';
}

export function prioridadDesdeImpacto(impacto) {
  if (impacto === 'Riesgo seguridad')       return 'Crítica';
  if (impacto === 'Afecta uso del espacio') return 'Alta';
  return 'Media';
}

export function calcularSLA(prioridad) {
  const dias = prioridad === 'Crítica' ? 2 : prioridad === 'Alta' ? 5 : 10;
  const fecha = new Date();
  fecha.setDate(fecha.getDate() + dias);
  return fecha.toISOString().split('T')[0];
}

// Mapeos para los CHECK constraints de casos_postventa
export function especialidadDB(rawEspecialidad) {
  const map = {
    terminaciones: 'Terminaciones',
    instalaciones: 'Instalaciones',
    estructural:   'Estructural',
  };
  return map[rawEspecialidad] || null;
}
export function alcanceDB(rawEspecialidad) {
  const map = {
    terminaciones: 'Terminación',
    instalaciones: 'Instalación',
    estructural:   'Estructura',
  };
  return map[rawEspecialidad] || null;
}

// Convierte el `caso` que devuelve clasificarProblema (key como 'sanitario',
// 'pintura') a una partida legible para el caso.
const CASO_A_PARTIDA = {
  estructura:            'Estructura',
  techumbre_estructura:  'Estructura',
  techumbre_cubierta:    'Techumbre',
  impermeabilizacion:    'Humedad',
  ventanas:              'Ventanas',
  sanitario:             'Sanitario',
  electrico:             'Eléctrico',
  gas:                   'Gas',
  pintura:               'Pinturas',
  pisos:                 'Pisos',
  puertas:               'Puertas',
  quincalleria:          'Quincallería',
  muebles_empotrados:    'Muebles',
  cielos_revestimientos: 'Cielos',
  fuera_de_casos:        'Otro',
};
export function partidaDesdeCaso(caso) {
  return CASO_A_PARTIDA[caso] || 'Otro';
}

// Devuelve el supervisor + especialidad raw asignado para una partida.
export function asignarSupervisor(partida) {
  const nombre = getEspecialistaPorPartida(partida);
  const data = ESPECIALISTAS[nombre] || {};
  return {
    nombre,
    especialidadRaw: data.especialidad || 'estructural',
    email: data.email || null,
  };
}

// Genera 3 alternativas de horario predefinidas: próximos 3 días hábiles
// con bloque de mañana o tarde según el índice. Devuelve array
// [{ iso: '2026-05-04T09:00:00', label: 'Lunes 4 mayo · 09:00 – 11:00' }]
const BLOQUES = [
  { hora: 9,  label: '09:00 – 11:00' },
  { hora: 11, label: '11:00 – 13:00' },
  { hora: 14, label: '14:00 – 16:00' },
];
export function generarAlternativasHorario(desde = new Date()) {
  const out = [];
  const cursor = new Date(desde);
  cursor.setHours(0, 0, 0, 0);
  cursor.setDate(cursor.getDate() + 3); // arrancamos +3 días para dar margen
  let bloqueIdx = 0;
  while (out.length < 3) {
    const dow = cursor.getDay();
    if (dow !== 0 && dow !== 6) {
      const bloque = BLOQUES[bloqueIdx % BLOQUES.length];
      const dt = new Date(cursor);
      dt.setHours(bloque.hora, 0, 0, 0);
      const fechaTxt = dt.toLocaleDateString('es-CL', {
        weekday: 'long', day: 'numeric', month: 'long',
      });
      out.push({
        iso: dt.toISOString(),
        label: `${fechaTxt} · ${bloque.label}`,
      });
      bloqueIdx++;
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

// Re-exports para conveniencia
export { ESPECIALISTAS, getEspecialistaPorPartida };
