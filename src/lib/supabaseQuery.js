// ──────────────────────────────────────────────────────────────────────────
// Wrapper para queries de Supabase que NO tragan errores silenciosamente.
//
// Contexto: el patrón que teníamos en scoring.js, casos.js y Mantenciones.jsx
// era:
//   const { data, error } = await supabase.from(...).select(...);
//   if (error) { console.error(...); return default; }
//
// Esto ocultó durante semanas un bug de esquema (columnas inexistentes). El
// componente renderizaba datos vacíos/default sin feedback al usuario ni al
// desarrollador. El `ErrorBoundary` de React solo captura throws durante
// render, no errores asíncronos silenciados.
//
// `runQuery(label, fn)`:
//   - Ejecuta el query builder y desempaca `{ data, error }`.
//   - Si hay `error`, lo loguea con contexto (`label`) y lo re-lanza con un
//     mensaje enriquecido. El caller puede capturarlo con try/catch y
//     llamar `setError(err)` dentro del componente, de modo que el error
//     salga a ErrorBoundary en el siguiente render (`if (err) throw err`).
//   - Si todo OK, devuelve `data`.
//
// `useQueryError()` — hook opcional que centraliza el patrón de throw-en-render.
// ──────────────────────────────────────────────────────────────────────────

import { useCallback, useState } from 'react';

export async function runQuery(label, builder) {
  try {
    const { data, error } = await builder;
    if (error) {
      const enriched = new Error(`[${label}] ${error.message || error}`);
      enriched.cause = error;
      enriched.supabaseCode = error.code;
      enriched.supabaseDetails = error.details;
      enriched.supabaseHint = error.hint;
      console.error(`[supabaseQuery] ${label}:`, error);
      throw enriched;
    }
    return data;
  } catch (e) {
    // Re-lanzar manteniendo el mensaje enriquecido.
    if (e.supabaseCode !== undefined) throw e;
    const enriched = new Error(`[${label}] ${e?.message || 'unknown error'}`);
    enriched.cause = e;
    console.error(`[supabaseQuery] ${label}:`, e);
    throw enriched;
  }
}

// Hook para propagar errores async al ErrorBoundary.
//
// Uso:
//   const { setAsyncError, throwIfError } = useQueryError();
//   throwIfError(); // llamar al inicio del render
//   useEffect(() => {
//     runQuery('cargar casos', supabase.from('casos_postventa').select('*'))
//       .then(setData)
//       .catch(setAsyncError);
//   }, []);
export function useQueryError() {
  const [err, setErr] = useState(null);
  const setAsyncError = useCallback((e) => setErr(e), []);
  const throwIfError = useCallback(() => {
    if (err) throw err;
  }, [err]);
  const reset = useCallback(() => setErr(null), []);
  return { setAsyncError, throwIfError, reset };
}
