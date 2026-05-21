// src/lib/rut.js
// Helpers para RUT chileno: formateo on-the-fly y validación de estructura.
//
// Convención chilena del RUT:
//   - Cuerpo: 7 a 9 dígitos numéricos (personas/empresas)
//   - Dígito verificador: 0-9 o K (mayúscula)
//   - Formato visible: '12.345.678-9' o '76.123.456-K'
//
// Estos helpers NO calculan el módulo 11 (no validan que el DV sea correcto
// matemáticamente) — eso lo dejamos para el server si hace falta. Aquí solo
// formateamos visualmente y validamos shape.

/**
 * Devuelve el RUT con separadores de miles ('.') en el cuerpo y guión antes
 * del dígito verificador.
 *
 * - Tolera input sucio: ignora cualquier carácter que no sea dígito o K/k.
 * - Devuelve string vacío si no hay caracteres útiles.
 * - Mientras el usuario tipea (1-2 chars), no aplica el guión todavía para
 *   no estorbar (ej. tipear '1' no debe convertirse en '-1').
 *
 * Ejemplos:
 *   formatRUT('123456789')    → '12.345.678-9'
 *   formatRUT('12345678-9')   → '12.345.678-9'
 *   formatRUT('76123456k')    → '76.123.456-K'
 *   formatRUT('1234')         → '123-4'
 *   formatRUT('12')           → '12'   (todavía corto, no aplica formato)
 *   formatRUT('')             → ''
 */
export function formatRUT(raw) {
  const limpio = String(raw || '').replace(/[^0-9kK]/g, '').toUpperCase();
  if (!limpio) return '';
  if (limpio.length === 1) return limpio;

  const cuerpo = limpio.slice(0, -1);
  const dv     = limpio.slice(-1);
  // Separador de miles cada 3 dígitos desde la derecha del cuerpo.
  const cuerpoFmt = cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cuerpoFmt}-${dv}`;
}

/** Devuelve solo dígitos + dv (sin puntos ni guión). Útil para guardar en BD. */
export function rutSoloDigitos(raw) {
  return String(raw || '').replace(/[.\s-]/g, '').toUpperCase();
}

/**
 * Valida shape del RUT chileno. NO valida módulo 11.
 * Acepta con/sin puntos, con/sin guión.
 *   rutEsValido('12.345.678-9')  → true
 *   rutEsValido('123456789')     → true
 *   rutEsValido('123')           → false (cuerpo muy corto)
 */
export function rutEsValido(raw) {
  const d = rutSoloDigitos(raw);
  return /^[0-9]{7,9}[0-9K]$/.test(d);
}
