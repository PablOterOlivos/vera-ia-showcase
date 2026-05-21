// api/_lib/rut.js
// Helpers de RUT chileno para uso en endpoints serverless.
// Replicados del frontend (src/components/admin/AdminClientes.jsx).

function limpiarRut(rut) {
  return String(rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
}

function validarRut(rut) {
  const clean = limpiarRut(rut);
  if (clean.length < 2) return false;
  const cuerpo = clean.slice(0, -1);
  const dvIngresado = clean.slice(-1).toUpperCase();
  if (!/^\d+$/.test(cuerpo)) return false;

  let suma = 0;
  let multiplo = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += parseInt(cuerpo[i], 10) * multiplo;
    multiplo = multiplo === 7 ? 2 : multiplo + 1;
  }
  const dvEsperado = 11 - (suma % 11);
  const dvCalc = dvEsperado === 11 ? '0' : dvEsperado === 10 ? 'K' : String(dvEsperado);
  return dvCalc === dvIngresado;
}

// Devuelve los formatos en que un RUT puede estar guardado en la tabla
// `clientes`. AdminClientes.jsx guarda `formatRut()` (13.472.479-K), el
// ChatWidget guarda `limpiarRut()` (13472479K), y CSVs externos pueden
// llegar como `13472479-K`. Para hacer lookups robustos hay que probar
// todos los formatos posibles.
function posiblesFormatosRut(rut) {
  const clean = limpiarRut(rut);
  if (clean.length < 2) return [clean];
  const cuerpo = clean.slice(0, -1);
  const dv     = clean.slice(-1);
  const conPuntos = cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return [
    clean,                       // 13472479K
    `${cuerpo}-${dv}`,           // 13472479-K
    `${conPuntos}-${dv}`,        // 13.472.479-K
    `${conPuntos}${dv}`,         // 13.472.479K
  ];
}

function formatRut(raw) {
  const limpio = limpiarRut(raw);
  if (!limpio) return '';
  if (limpio.length === 1) return limpio;
  const cuerpo = limpio.slice(0, -1);
  const dv     = limpio.slice(-1);
  const cuerpoFmt = cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cuerpoFmt}-${dv}`;
}

module.exports = { limpiarRut, validarRut, posiblesFormatosRut, formatRut };
