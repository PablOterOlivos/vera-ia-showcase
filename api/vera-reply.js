// api/vera-reply.js
// Endpoint de respuesta de Vera: recibe un mensaje de cliente (y opcionalmente historial),
// aplica el system prompt v1 con variables de la inmobiliaria, y llama a Claude API.
//
// Body (JSON):
//   {
//     message: string (obligatorio),
//     history: [{role:'user'|'assistant', content:string}] (opcional),
//     inmobiliaria: { nombre, emergencias, canalComercial } (opcional, hay defaults)
//   }
//
// Response:
//   { reply: string, meta: { emergency, escenarioHint, model, inputTokens, outputTokens } }
//
// Variables de entorno:
//   ANTHROPIC_API_KEY → obligatoria
//   VERA_MODEL        → opcional, default "claude-sonnet-4-6"

const { createClient }    = require('@supabase/supabase-js');
const { logTokens }       = require('./_lib/log-tokens');
const { getPromptActivo } = require('./_lib/prompts');
const { logError }        = require('./_lib/log-error');
const { applyCors }       = require('./_lib/auth-guard');
const { resolveClientIp, enforceRateLimit } = require('./_lib/rate-limit');

// El template ahora vive en BD (tabla prompts_sistema, key 'vera_system'),
// editable desde el panel superadmin. El helper hace fallback al
// archivo en disco si BD no responde.

// Palabras clave de emergencia según el protocolo (Escenario 11)
const EMERGENCY_KEYWORDS = [
  'fuga', 'gas', 'eléctric', 'electric', 'incendio', 'inundaci',
  'riesgo', 'humo', 'corto circuito', 'cortocircuito', 'derrumbe', 'desborde',
];

function detectEmergency(text) {
  const t = String(text || '').toLowerCase();
  return EMERGENCY_KEYWORDS.some((k) => t.includes(k));
}

function renderSystemPrompt(template, inmobiliaria) {
  const nombre = inmobiliaria?.nombre || 'la inmobiliaria';
  const emergencias = inmobiliaria?.emergencias || '+56 2 2000 0000';
  const canal = inmobiliaria?.canalComercial || 'ventas@inmobiliaria.cl';
  return template
    .replaceAll('[NOMBRE_INMOBILIARIA]', nombre)
    .replaceAll('[NÚMERO_EMERGENCIAS]', emergencias)
    .replaceAll('[NUMERO_EMERGENCIAS]', emergencias)
    .replaceAll('[canal comercial]', canal);
}

export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY no configurada' });
  const model = process.env.VERA_MODEL || 'claude-sonnet-4-6';

  // Rate-limit por IP (sprint 15.29 — el endpoint es público sin auth).
  // 30 requests / hora por IP. La RPC en BD maneja el bucket atómicamente.
  // Fail-open si la RPC falla — preferimos servir mal que rechazar válidos.
  const supaUrlRL = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
  const srkRL     = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (supaUrlRL && srkRL) {
    const rlClient = createClient(supaUrlRL, srkRL, { auth: { persistSession: false } });
    const ip = resolveClientIp(req);
    const rl = await enforceRateLimit(rlClient, 'vera-reply', ip, {
      maxRequests: 30, windowSeconds: 3600,
    });
    if (!rl.ok) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      return res.status(429).json({
        error: 'Demasiadas solicitudes. Probá en un rato.',
        retry_after_seconds: rl.retryAfterSeconds,
      });
    }
  }

  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body || {};
  const message = String(body.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Falta message' });
  if (message.length > 4000) return res.status(400).json({ error: 'message demasiado largo' });

  const history = Array.isArray(body.history) ? body.history.slice(-20) : [];
  // Modo de uso: 'postventa' (default — chat del propietario sobre su caso)
  // o 'onboarding' (Sprint 15.23 — asesora del proceso de activación del piloto).
  const modo = body.modo === 'onboarding' ? 'onboarding' : 'postventa';
  let inmobiliaria = body.inmobiliaria || {};
  let inmobiliaria_id = body.inmobiliaria_id || inmobiliaria.id || null;

  // adminClient compartido para getPromptActivo + logTokens.
  const supaUrl = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
  const srk     = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const adminClient = (supaUrl && srk)
    ? createClient(supaUrl, srk, { auth: { persistSession: false } })
    : null;

  // Modo onboarding: validar token de envío y hidratar inmobiliaria desde BD.
  // Esto es anti-abuso (sin token válido el endpoint rechaza) y permite que
  // el system prompt tenga el nombre real del cliente.
  let pagina_actual = body.pagina_actual || 'onboarding';
  let estado_onboarding = body.estado_onboarding || 'en progreso';
  if (modo === 'onboarding') {
    const token = String(body.token || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(token)) {
      return res.status(401).json({ error: 'Falta token válido para modo onboarding' });
    }
    if (!adminClient) {
      return res.status(500).json({ error: 'BD no disponible' });
    }
    try {
      const { data: envio } = await adminClient
        .from('materiales_envios')
        .select('inmobiliaria_id, enviado_at')
        .eq('id', token)
        .maybeSingle();
      if (!envio?.inmobiliaria_id) {
        return res.status(401).json({ error: 'token_invalido' });
      }
      const edadHoras = (Date.now() - new Date(envio.enviado_at).getTime()) / 36e5;
      if (edadHoras > 60 * 24) {
        return res.status(401).json({ error: 'token_expirado' });
      }
      inmobiliaria_id = envio.inmobiliaria_id;
      const { data: inm } = await adminClient
        .from('inmobiliarias')
        .select('id, nombre_empresa, datos_completados_at')
        .eq('id', inmobiliaria_id)
        .maybeSingle();
      if (inm) {
        inmobiliaria = { id: inm.id, nombre_empresa: inm.nombre_empresa || 'tu empresa' };
        estado_onboarding = inm.datos_completados_at
          ? 'datos de empresa completados'
          : 'recién comenzando — datos de empresa pendientes';
      }
    } catch (e) {
      return res.status(500).json({ error: 'Error validando token', detail: e?.message });
    }
  }

  // Renderizar system prompt con placeholders reemplazados.
  // Usa template "vera_onboarding" si es modo onboarding, "vera_system" si no.
  let systemPrompt;
  try {
    const promptKey = modo === 'onboarding' ? 'vera_onboarding' : 'vera_system';
    const template = await getPromptActivo(adminClient, promptKey);
    if (modo === 'onboarding') {
      systemPrompt = template
        .replace(/\{nombre_empresa\}/g,    inmobiliaria.nombre_empresa || 'tu empresa')
        .replace(/\{estado_onboarding\}/g, estado_onboarding)
        .replace(/\{pagina_actual\}/g,     pagina_actual);
    } else {
      systemPrompt = renderSystemPrompt(template, inmobiliaria);
    }
  } catch (e) {
    return res.status(500).json({ error: 'No se pudo cargar system prompt', detail: e?.message });
  }

  // Construir mensajes para Claude
  const messages = [];
  for (const h of history) {
    if (!h || !h.role || !h.content) continue;
    if (h.role !== 'user' && h.role !== 'assistant') continue;
    messages.push({ role: h.role, content: String(h.content).slice(0, 4000) });
  }
  messages.push({ role: 'user', content: message });

  // Heurística pre-llamada: marcar emergencia (defensa en profundidad)
  const emergency = detectEmergency(message);

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 800,
        // Sprint 15.30 — prompt caching. El system prompt de Vera viene
        // desde BD (~5-25K tokens) y es estable a lo largo de la conversación;
        // marcarlo como ephemeral hace que el read cueste 0.1× el input price
        // a partir del 2º turno (90% descuento). TTL default 5 min — suficiente
        // para una sesión típica. Verificar con usage.cache_read_input_tokens.
        system: [
          { type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } },
        ],
        messages,
      }),
    });
    if (!r.ok) {
      const txt = await r.text();
      return res.status(502).json({ error: 'Anthropic error', detail: txt });
    }
    const data = await r.json();
    const reply = (data?.content || [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text)
      .join('\n')
      .trim();

    // Log de consumo — reusamos adminClient ya creado.
    if (adminClient) {
      await logTokens(adminClient, {
        inmobiliaria_id,
        endpoint:      modo === 'onboarding' ? 'vera-onboarding' : 'vera-reply',
        modelo:        data?.model || model,
        input_tokens:  data?.usage?.input_tokens || 0,
        output_tokens: data?.usage?.output_tokens || 0,
        caso_id:       body.caso_id || null,
      });
    }

    return res.status(200).json({
      reply,
      meta: {
        emergency,
        model: data?.model || model,
        inputTokens: data?.usage?.input_tokens,
        outputTokens: data?.usage?.output_tokens,
        stopReason: data?.stop_reason,
      },
    });
  } catch (e) {
    await logError(adminClient, {
      endpoint: modo === 'onboarding' ? 'vera-onboarding' : 'vera-reply',
      error: e,
      inmobiliaria_id,
      contexto: { caso_id: body.caso_id || null, message_length: message.length, modo },
    });
    return res.status(500).json({ error: e?.message || 'Error desconocido' });
  }
}

function safeParse(s) { try { return JSON.parse(s); } catch { return {}; } }
