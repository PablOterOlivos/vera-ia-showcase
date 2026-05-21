// api/vera-staff.js
// Endpoint del chat asistente Vera para staff interno: supervisor / maestro / gerencia.
// Diferenciado del cliente (vera-reply.js) — system prompts por rol con contexto del usuario.
//
// Body (JSON):
//   {
//     role: 'supervisor' | 'maestro' | 'gerencia' (obligatorio),
//     message: string (obligatorio),
//     history: [{ role: 'user'|'assistant', content: string }] (opcional, últimos 20),
//     context: {
//       nombre, inmobiliaria, especialidad   // todos opcionales
//     }
//   }
//
// Response:
//   { reply: string, meta: { model, inputTokens, outputTokens, role, stopReason } }

const { createClient }    = require('@supabase/supabase-js');
const { logTokens }       = require('./_lib/log-tokens');
const { getPromptActivo } = require('./_lib/prompts');
const { logError }        = require('./_lib/log-error');
const { applyCors, requireBearerJWT } = require('./_lib/auth-guard');

// Mapping rol → key del catálogo de prompts en BD (tabla
// prompts_sistema). Antes de C3 esto leía archivos del disco; ahora
// usa la versión activa publicada por el superadmin.
const PROMPT_KEYS = {
  supervisor: 'vera_staff_supervisor',
  maestro:    'vera_staff_maestro',
  gerencia:   'vera_staff_gerencia',
};

function renderPrompt(template, ctx) {
  const nombre        = ctx?.nombre        || 'colega';
  const inmobiliaria  = ctx?.inmobiliaria  || 'tu inmobiliaria';
  const especialidad  = ctx?.especialidad  || 'general';
  return template
    .replaceAll('{NOMBRE}',        nombre)
    .replaceAll('{INMOBILIARIA}',  inmobiliaria)
    .replaceAll('{ESPECIALIDAD}',  especialidad);
}

export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Auth: lo invocan maestro/supervisor/gerencia/superadmin desde sus UIs
  // logueadas. Antes el path "normal" (sin prompt_override) era público y
  // cualquiera podía gastar Sonnet desde un dominio externo.
  const authResult = await requireBearerJWT(req);
  if (!authResult.ok) {
    return res.status(authResult.status || 401).json({ error: authResult.error });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY no configurada' });
  const model = process.env.VERA_STAFF_MODEL || process.env.VERA_MODEL || 'claude-sonnet-4-6';

  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body || {};
  const role    = String(body.role || '').trim().toLowerCase();
  const message = String(body.message || '').trim();
  if (!PROMPT_KEYS[role])          return res.status(400).json({ error: 'role inválido (supervisor/maestro/gerencia)' });
  if (!message)                    return res.status(400).json({ error: 'Falta message' });
  if (message.length > 4000)       return res.status(400).json({ error: 'message demasiado largo' });

  const history       = Array.isArray(body.history) ? body.history.slice(-20) : [];
  const context       = body.context || {};
  const inmobiliariaId = body.inmobiliaria_id || null;

  // adminClient lo necesitamos tanto para getPromptActivo como para
  // logTokens más abajo, así que lo creamos una sola vez.
  const supabaseUrl = process.env.SUPABASE_URL || process.env.REACT_APP_SUPABASE_URL;
  const serviceKey  = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const adminClient = (supabaseUrl && serviceKey)
    ? createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
    : null;

  // ── Modo sandbox (Sprint C3.b.2) ──────────────────────────────────
  // Si el body trae `prompt_override`, lo usamos en vez de leer de BD.
  // Solo permitido si el caller es superadmin (validado contra BD para
  // evitar abuso de tokens Anthropic por usuarios regulares).
  let systemPrompt;
  let isSandbox = false;
  if (body.prompt_override && typeof body.prompt_override === 'string') {
    const bearerToken = (req.headers.authorization || '').replace('Bearer ', '').trim();
    if (!bearerToken || !adminClient) {
      return res.status(401).json({ error: 'Sandbox requiere autenticación' });
    }
    const { data: { user } } = await adminClient.auth.getUser(bearerToken);
    if (!user) return res.status(401).json({ error: 'Token inválido' });
    const { data: ej } = await adminClient
      .from('ejecutivos')
      .select('rol, activo')
      .eq('id', user.id)
      .maybeSingle();
    if (!ej || ej.rol !== 'superadmin' || !ej.activo) {
      return res.status(403).json({ error: 'Sandbox solo disponible para superadmin' });
    }
    if (body.prompt_override.length > 50000) {
      return res.status(400).json({ error: 'prompt_override demasiado largo (max 50KB)' });
    }
    systemPrompt = renderPrompt(body.prompt_override, context);
    isSandbox = true;
  } else {
    try {
      const template = await getPromptActivo(adminClient, PROMPT_KEYS[role]);
      systemPrompt = renderPrompt(template, context);
    } catch (e) {
      return res.status(500).json({ error: 'No se pudo cargar prompt', detail: e?.message });
    }
  }

  const messages = [];
  for (const h of history) {
    if (!h || !h.role || !h.content) continue;
    if (h.role !== 'user' && h.role !== 'assistant') continue;
    messages.push({ role: h.role, content: String(h.content).slice(0, 4000) });
  }
  messages.push({ role: 'user', content: message });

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
        // Sprint 15.30 — prompt caching. System prompt por rol (maestro /
        // supervisor / gerencia) leído de BD, estable a lo largo del chat.
        // El sandbox del superadmin pasa por la misma ruta — también
        // se cachea su prompt_override. Cache read = 0.1× input price.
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

    // Log de consumo de tokens — reusamos adminClient ya creado arriba.
    // En modo sandbox marcamos el endpoint distinto para distinguir
    // costo de pruebas internas vs. uso productivo.
    if (adminClient) {
      await logTokens(adminClient, {
        inmobiliaria_id: inmobiliariaId,
        endpoint:        isSandbox ? `vera-staff:sandbox:${role}` : `vera-staff:${role}`,
        modelo:          data?.model || model,
        input_tokens:    data?.usage?.input_tokens || 0,
        output_tokens:   data?.usage?.output_tokens || 0,
      });
    }

    return res.status(200).json({
      reply,
      meta: {
        role,
        model: data?.model || model,
        inputTokens: data?.usage?.input_tokens,
        outputTokens: data?.usage?.output_tokens,
        stopReason: data?.stop_reason,
      },
    });
  } catch (e) {
    await logError(adminClient, {
      endpoint: 'vera-staff',
      error: e,
      inmobiliaria_id: inmobiliariaId,
      contexto: { role, isSandbox },
    });
    return res.status(500).json({ error: e?.message || 'Error desconocido' });
  }
}

function safeParse(s) { try { return JSON.parse(s); } catch { return {}; } }
