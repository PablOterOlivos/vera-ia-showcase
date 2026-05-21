// api/_lib/log-tokens.js
// Helper que registra el consumo de tokens de Claude por inmobiliaria.
// Calcula costo USD según pricing fijo del modelo y persiste en consumo_tokens.
//
// Uso:
//   const { logTokens } = require('./_lib/log-tokens');
//   await logTokens(supabaseAdminClient, {
//     inmobiliaria_id, endpoint, modelo,
//     input_tokens, output_tokens, caso_id,
//   });

// Pricing Anthropic (USD por millón de tokens). Actualizar cuando cambien tarifas.
// https://www.anthropic.com/pricing
const PRICING = {
  'claude-opus-4-7':                     { input: 15.00, output: 75.00 },
  'claude-sonnet-4-6':                   { input: 3.00,  output: 15.00 },
  'claude-sonnet-4-5':                   { input: 3.00,  output: 15.00 },
  'claude-haiku-4-5':                    { input: 0.80,  output: 4.00 },
  'claude-haiku-4-5-20251001':           { input: 0.80,  output: 4.00 },
};

function getPrice(modelo) {
  if (PRICING[modelo]) return PRICING[modelo];
  // Fallback: buscar por prefijo (ej. 'claude-sonnet-4-5-20250101' → 'claude-sonnet-4-5')
  for (const key of Object.keys(PRICING)) {
    if (modelo?.startsWith(key)) return PRICING[key];
  }
  // Default conservador (sonnet pricing)
  return PRICING['claude-sonnet-4-5'];
}

function calcularCostoUSD(modelo, inputTokens, outputTokens) {
  const p = getPrice(modelo);
  const cIn  = (inputTokens  || 0) * p.input  / 1_000_000;
  const cOut = (outputTokens || 0) * p.output / 1_000_000;
  return Number((cIn + cOut).toFixed(6));
}

async function logTokens(adminClient, data) {
  try {
    const costo_usd = calcularCostoUSD(
      data.modelo,
      data.input_tokens,
      data.output_tokens
    );
    await adminClient.from('consumo_tokens').insert({
      inmobiliaria_id: data.inmobiliaria_id || null,
      endpoint:        data.endpoint,
      modelo:          data.modelo,
      input_tokens:    data.input_tokens || 0,
      output_tokens:   data.output_tokens || 0,
      costo_usd,
      caso_id:         data.caso_id || null,
    });
  } catch (err) {
    // No bloquea la respuesta principal si el log falla
    console.error('[log-tokens] failed:', err?.message);
  }
}

module.exports = { logTokens, calcularCostoUSD, PRICING };
