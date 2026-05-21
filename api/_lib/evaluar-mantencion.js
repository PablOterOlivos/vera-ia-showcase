// api/_lib/evaluar-mantencion.js
// Evalúa con Claude Vision si la mantención está bien hecha,
// comparando foto_antes con foto_despues. Devuelve veredicto
// estructurado: aprobada / observaciones / rechazada + comentario.
//
// Uso:
//   const { evaluarMantencion } = require('./_lib/evaluar-mantencion');
//   const r = await evaluarMantencion({
//     fotoAntesUrl, fotoDespuesUrl,
//     mantencionNombre, mantencionDescripcion,
//   });

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL             = process.env.VERA_VISION_MODEL || 'claude-sonnet-4-6';

const SYSTEM_PROMPT = `Eres Vera, asistente IA de postventa inmobiliaria. Tu tarea es revisar las fotos "antes" y "después" de una mantención preventiva del manual del propietario CCHC, y determinar si el trabajo se realizó correctamente.

Criterios:
- ✅ APROBADA: la foto "después" muestra que el trabajo se hizo correctamente y resolvió el problema. La diferencia con "antes" es clara y positiva.
- ⚠ OBSERVACIONES: el trabajo se hizo pero hay detalles menores a corregir (ej. zona sin limpiar bien, sello desparejo). El propietario puede aceptar pero conviene avisar.
- ❌ RECHAZADA: la foto "después" no muestra mejora, o muestra que el trabajo no se hizo, o que está mal hecho. La mantención debe rehacerse.

Reglas:
- Sé objetiva pero no demasiado estricta — la mantención es del propietario, no una obra fina.
- Si las fotos no son interpretables (oscuras, borrosas, fuera de foco) → OBSERVACIONES + indicar que necesitas fotos mejores.
- Si una de las dos fotos no muestra el área esperada → RECHAZADA.
- Comentario máximo 2 frases, lenguaje claro y amable para un propietario no técnico.

Responde EXACTAMENTE con un objeto JSON sin markdown:
{ "veredicto": "aprobada" | "observaciones" | "rechazada", "comentario": "..." }`;

/**
 * Parsea la respuesta cruda de Claude Vision al formato esperado:
 *   { veredicto: 'aprobada'|'observaciones'|'rechazada', comentario: string }
 * Función pura (sin side effects) para que sea testeable sin mocks.
 *
 * Tolera que Claude envuelva el JSON en bloques de markdown:
 *   ```json\n{...}\n```
 *   ```\n{...}\n```
 *
 * Throws si el texto no es JSON válido o el veredicto no está en el enum.
 */
function parseRespuestaVision(txt) {
  if (typeof txt !== 'string' || txt.trim().length === 0) {
    throw new Error('Respuesta de Vera vacía');
  }
  let parsed;
  try {
    const limpio = txt
      .trim()                          // ← primero quitar whitespace externo
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    parsed = JSON.parse(limpio);
  } catch (_) {
    throw new Error('Respuesta de Vera no es JSON válido: ' + txt.slice(0, 200));
  }
  if (!parsed.veredicto || !['aprobada','observaciones','rechazada'].includes(parsed.veredicto)) {
    throw new Error('Veredicto inválido: ' + JSON.stringify(parsed));
  }
  return {
    veredicto:  parsed.veredicto,
    comentario: String(parsed.comentario || '').slice(0, 600),
  };
}

async function evaluarMantencion(opts) {
  const { fotoAntesUrl, fotoDespuesUrl, mantencionNombre, mantencionDescripcion } = opts;
  if (!ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY no configurada');
  if (!fotoAntesUrl || !fotoDespuesUrl) throw new Error('Faltan URLs de fotos');

  const userPrompt = `Mantención: **${mantencionNombre}**
${mantencionDescripcion ? '\nDescripción: ' + mantencionDescripcion : ''}

Adjunto las dos fotos. Evaluá si el trabajo se hizo correctamente.`;

  const body = {
    model: MODEL,
    max_tokens: 400,
    // Sprint 15.30 — prompt caching. SYSTEM_PROMPT es la rúbrica fija de
    // evaluación. Cuando el cron de mantenciones evalúa varias en bursts
    // (mismas 24h), o cuando un propietario y otro completan en simultáneo,
    // el cache read sirve la rúbrica al 10% del costo.
    system: [
      { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
    ],
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'url', url: fotoAntesUrl } },
        { type: 'image', source: { type: 'url', url: fotoDespuesUrl } },
        { type: 'text',  text: userPrompt },
      ],
    }],
  };

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const detail = await r.text().catch(() => '');
    throw new Error(`Anthropic ${r.status}: ${detail.slice(0, 300)}`);
  }
  const data = await r.json();
  const txt = (data?.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n').trim();

  // Parsing del JSON delegado a función pura testeable (parseRespuestaVision).
  const { veredicto, comentario } = parseRespuestaVision(txt);

  return {
    veredicto,
    comentario,
    modelo:      data?.model || MODEL,
    tokens:      {
      input:  data?.usage?.input_tokens  || 0,
      output: data?.usage?.output_tokens || 0,
    },
  };
}

module.exports = { evaluarMantencion, parseRespuestaVision };
