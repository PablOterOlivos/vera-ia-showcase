// api/premium-sugerencias.js
// Genera 5 sugerencias de mejora continua a partir de las métricas de posventa.
//
// Body (JSON): { metricas: {...}, inmobiliaria_id?: string }
// Response:    { sugerencias: [{titulo, problema, accion, impacto, categoria}] }

const { createClient } = require('@supabase/supabase-js');
const { logTokens } = require('./_lib/log-tokens');
const { applyCors, requireBearerJWT } = require('./_lib/auth-guard');

const SYSTEM_PROMPT = `Eres un consultor senior de calidad y posventa inmobiliaria en Chile,
con experiencia en la Guía de Posventa CChC y el Manual de Tolerancias para Edificaciones.
Analiza los datos y entrega exactamente 5 sugerencias de mejora continua,
cada una con: titulo corto, problema (análisis), accion concreta recomendada,
impacto esperado (Alto|Medio|Bajo), y categoria (Proceso|Material|Diseño|Mantención|Gestión).
Responde SOLO en JSON válido sin markdown:
{"sugerencias": [{"titulo": "", "problema": "", "accion": "", "impacto": "", "categoria": ""}]}`;

function renderResumen(m) {
  const topPartidas = (m.topPartidas || []).map((p) => `${p.nombre} (${p.pct}%)`).join(', ');
  const porOrigen = Object.entries(m.porOrigen || {}).map(([k, v]) => `${k}: ${v}`).join(', ');
  return `
Datos de posventa de una inmobiliaria chilena:
- Total casos: ${m.totalCasos}
- Casos abiertos: ${m.casosAbiertos}
- Tasa correspondencia: ${m.tasaCorresponde}%
- Tiempo promedio resolución: ${m.promedioResolucion ?? 'N/A'} días
- Tasa reincidencia por vivienda: ${m.tasaReincidencia}%
- SLA compliance: ${m.slaCompliance ?? 'N/A'}%
- Top partidas: ${topPartidas}
- Orígenes raíz: ${porOrigen}
- Benchmark industria CChC: satisfacción general 57%, correspondencia promedio ~45%
`;
}

export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Auth: solo lo invoca PremiumTab desde un ejecutivo logueado (Supabase
  // bearer). Sin esto cualquiera podía generar sugerencias gastando Haiku.
  const authResult = await requireBearerJWT(req);
  if (!authResult.ok) {
    return res.status(authResult.status || 401).json({ error: authResult.error });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY no configurada' });

  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body || {};
  const metricas = body.metricas;
  if (!metricas || typeof metricas !== 'object') {
    return res.status(400).json({ error: 'Falta metricas' });
  }
  const inmobiliaria_id = body.inmobiliaria_id || null;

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
        max_tokens: 1500,
        // Sprint 15.30 — prompt caching. SYSTEM_PROMPT es una constante,
        // perfecto para cachear. Si varios admins generan el informe en
        // simultáneo o si uno mismo lo regenera con métricas distintas
        // dentro del TTL de 5 min, leen del cache (0.1× input price).
        system: [
          { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
        ],
        messages: [{ role: 'user', content: `Analiza estos datos y genera 5 sugerencias profesionales:\n${renderResumen(metricas)}` }],
      }),
    });
    if (!r.ok) {
      const detail = await r.text();
      return res.status(502).json({ error: 'Anthropic error', detail });
    }
    const data = await r.json();
    const raw = data.content?.[0]?.text || '{}';
    const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());

    // Log de consumo — await para garantizar registro antes que termine la función serverless
    const supaUrl = process.env.REACT_APP_SUPABASE_URL || process.env.SUPABASE_URL;
    const srk     = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (supaUrl && srk) {
      const admin = createClient(supaUrl, srk, { auth: { persistSession: false } });
      await logTokens(admin, {
        inmobiliaria_id,
        endpoint:      'premium-sugerencias',
        modelo:        data?.model || 'claude-haiku-4-5-20251001',
        input_tokens:  data?.usage?.input_tokens || 0,
        output_tokens: data?.usage?.output_tokens || 0,
      });
    }

    return res.status(200).json({ sugerencias: parsed.sugerencias || [] });
  } catch (e) {
    return res.status(500).json({ error: e?.message || 'Error desconocido' });
  }
}

function safeParse(s) { try { return JSON.parse(s); } catch { return {}; } }
