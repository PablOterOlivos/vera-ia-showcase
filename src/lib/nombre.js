// src/lib/nombre.js
// Helper para auto-capitalizar nombres y apellidos a medida que el usuario
// escribe. Convierte la primera letra de cada palabra a mayúscula y deja el
// resto en minúsculas.
//
// Ejemplos:
//   capitalizarNombre('juan pérez gonzález')   → 'Juan Pérez González'
//   capitalizarNombre('MARÍA DEL PILAR SOTO')  → 'María Del Pilar Soto'
//   capitalizarNombre('joSÉ luis')             → 'José Luis'
//   capitalizarNombre('  juan  ')              → '  Juan  '   (preserva espacios)
//
// Notas:
// - Soporta caracteres con tilde y ñ (los toma como letras, no como separadores).
// - Se aplica también después de guiones (apellidos compuestos: 'San Martín-López').
// - NO maneja preposiciones especiales ('de', 'del', 'la', 'von'): se capitalizan
//   igual que el resto. Esto es coherente con cómo lo hacen los formularios
//   bancarios y notariales chilenos. Si después se quiere refinar, se puede
//   pasar una blacklist de palabras a dejar minúsculas.
// - Funciona on-the-fly: el usuario tipea 'j' y queda 'J' inmediatamente.

/**
 * Capitaliza la primera letra de cada palabra (separadas por espacio o guión).
 * El resto de las letras se pasan a minúscula.
 */
export function capitalizarNombre(raw) {
  const s = String(raw || '');
  if (!s) return '';
  // Replace por boundaries: cualquier letra precedida por inicio, espacio o
  // guión va a mayúscula; el resto a minúscula.
  // Usamos toLocaleLowerCase / toLocaleUpperCase para que tildes y ñ funcionen.
  return s
    .toLocaleLowerCase('es-CL')
    .replace(/(^|[\s\-])(\p{L})/gu, (_, sep, letra) => sep + letra.toLocaleUpperCase('es-CL'));
}
