// api/clasificar.js
// Clasifica el texto libre de un propietario en un caso del árbol de decisión
// según LGUC Art. 18.
//
// Body (JSON): { texto: string, inmobiliaria_id?: string, caso_id?: string }
// Response:    { caso, interpretacion, confianza, especialista }

const { createClient } = require('@supabase/supabase-js');
const { logTokens } = require('./_lib/log-tokens');
const { applyCors, requireAny } = require('./_lib/auth-guard');

const SPECIALISTS = ['Técnico Ana Ruiz', 'Técnico Juan Pérez', 'Ing. Carlos Mora'];

// Sprint 15.30 — el system prompt es ESTÁTICO (sin interpolaciones por fecha
// o por request). Antes incluía `FECHA DE HOY: ${fechaFormateada}` lo que
// invalidaba el prompt cache cada día. Ahora la fecha la inyectamos en el
// user message (mensaje volátil, NO cacheado), permitiendo que el prefijo
// cacheado (system) sea estable y reusado entre requests dentro del TTL de 5min.
function getSystemPrompt() {
  return `Eres el motor de clasificación del sistema de postventa de una inmobiliaria chilena.

Cuando el usuario te entregue su reporte, recibirá también la fecha de hoy como contexto.
Usa esa fecha como referencia absoluta para evaluar si una vivienda está dentro o fuera del
plazo legal de garantía. No uses ninguna otra fecha asumida.
Los plazos legales son (LGUC art. 18):
- Estructura (muros estructurales, radier, losas, cimientos): 10 años desde la fecha de entrega
- Instalaciones y elementos constructivos (sanitario, eléctrico, gas, ventanas, techumbre, impermeabilización): 5 años desde la fecha de entrega
- Terminaciones (pinturas, pisos, puertas, quincallería, cielos): 3 años desde la fecha de entrega

El propietario describe con sus propias palabras un problema en su vivienda. Clasifícalo en UNO de estos casos según la Ley General de Urbanismo y Construcción (LGUC) Art. 18:

GARANTÍA 10 AÑOS (elementos estructurales — desde recepción DOM):
- "estructura": cimientos, sobrecimientos, muros estructurales/soportantes, losas, vigas, pilares, cadenas, columnas, grietas o fisuras estructurales
- "techumbre_estructura": estructura de techumbre, cerchas, tijerales, costaneras, estructura de techo

GARANTÍA 5 AÑOS (elementos constructivos e instalaciones — desde recepción DOM):
- "techumbre_cubierta": cubierta de techo (tejas, zinc, membrana), filtraciones por techo, canaletas, bajadas de agua lluvia
- "impermeabilizacion": impermeabilización de muros, humedad por subsuelo, sello perimetral, filtración por muro exterior
- "ventanas": ventanas, marcos de ventanas, termopaneles, sellado de ventanas, filtraciones por ventanas
- "sanitario": cañerías de agua potable, desagüe, alcantarillado, sello sanitario, bajante de aguas servidas
- "electrico": instalación eléctrica, tablero, enchufes, interruptores, iluminación empotrada
- "gas": instalación de gas, gasoducto interior, llave de paso, artefactos a gas empotrados

GARANTÍA 3 AÑOS (terminaciones — desde inscripción CBR):
- "pintura": pintura interior o exterior, barniz, deterioro o manchas en pintura
- "pisos": piso flotante, alfombra, cerámico, porcelanato, baldosa, radier terminado
- "puertas": puertas interiores o exteriores, marcos de puertas, tarugos, umbrales
- "quincalleria": bisagras, chapas, cerraduras, manillas, herrajes, picaportes
- "muebles_empotrados": muebles de cocina, closets empotrados, muebles de baño fijos, enchapados adosados
- "cielos_revestimientos": cielos rasos, planchas de yeso, molduras, revestimientos de muros interiores

SIN COBERTURA:
- "fuera_de_casos": cualquier otro problema no descrito anteriormente

ESPECIALISTAS Y SUS PARTIDAS:
- Técnico Ana Ruiz (Terminaciones): pinturas, cerámicas, pisos, alfombras, papel mural, muebles, barnices, enchapes, puertas, quincallería, fragüe, revestimientos, cielos
- Técnico Juan Pérez (Instalaciones): sanitario, gasfitería, grifería, eléctrico, gas, calefón, calefacción, citofón, agua potable, alcantarillado, panel solar, extracción, portón
- Ing. Carlos Mora (Estructural): radier, estructura, muros, cimientos, humedad, techumbre, fisuras, filtraciones, impermeabilización, aislación, y cualquier otro no listado

Responde SOLO con JSON, sin texto adicional ni markdown:
{
  "caso": "estructura|techumbre_estructura|techumbre_cubierta|impermeabilizacion|ventanas|sanitario|electrico|gas|pintura|pisos|puertas|quincalleria|muebles_empotrados|cielos_revestimientos|fuera_de_casos",
  "interpretacion": "frase corta máximo 12 palabras describiendo lo que entendiste",
  "confianza": "alta|media|baja",
  "especialista": "Técnico Ana Ruiz|Técnico Juan Pérez|Ing. Carlos Mora"
}`;
}

export default async function handler(req, res) {
  if (applyCors(req, res)) return; // preflight OPTIONS
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Auth: solo lo invocan portal cliente (cliente-jwt) y ocasionalmente
  // admins desde UI logueada (bearer Supabase). Cualquier otro request
  // queda fuera para evitar abuso del API de Anthropic.
  const authResult = await requireAny(req);
  if (!authResult.ok) {
    return res.status(authResult.status || 401).json({ error: authResult.error });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY no configurada' });

  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body || {};
  const texto = String(body.texto || '').trim();
  if (!texto) return res.status(400).json({ error: 'Falta texto' });
  if (texto.length > 2000) return res.status(400).json({ error: 'texto demasiado largo' });
  const inmobiliaria_id = body.inmobiliaria_id || null;
  const caso_id         = body.caso_id || null;

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 200,
        // Sprint 15.30 — system estático + cache_control. La fecha (volátil)
        // va en el user msg para no invalidar el prefijo cacheado.
        system: [
          { type: 'text', text: getSystemPrompt(), cache_control: { type: 'ephemeral' } },
        ],
        messages: [{
          role: 'user',
          content: `FECHA DE HOY: ${new Date().toLocaleDateString('es-CL', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}\n\n${texto}`,
        }],
      }),
    });
    if (!r.ok) {
      const detail = await r.text();
      return res.status(502).json({ error: 'Anthropic error', detail });
    }
    const data = await r.json();
    const raw = data.content?.find((b) => b.type === 'text')?.text || '{}';
    const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());

    // Log de consumo — await para garantizar registro antes que termine la función serverless
    const supaUrl = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
    const srk     = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (supaUrl && srk) {
      const admin = createClient(supaUrl, srk, { auth: { persistSession: false } });
      await logTokens(admin, {
        inmobiliaria_id,
        endpoint:      'clasificar',
        modelo:        data?.model || 'claude-haiku-4-5-20251001',
        input_tokens:  data?.usage?.input_tokens || 0,
        output_tokens: data?.usage?.output_tokens || 0,
        caso_id,
      });
    }

    return res.status(200).json({
      caso: parsed.caso || 'fuera_de_casos',
      interpretacion: parsed.interpretacion || 'Problema registrado',
      confianza: parsed.confianza || 'media',
      especialista: SPECIALISTS.includes(parsed.especialista) ? parsed.especialista : null,
    });
  } catch (e) {
    return res.status(500).json({ error: e?.message || 'Error desconocido' });
  }
}

function safeParse(s) { try { return JSON.parse(s); } catch { return {}; } }
