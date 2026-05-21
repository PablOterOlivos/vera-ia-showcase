#!/usr/bin/env node
// scripts/vera-test-battery.js
//
// Batería de regresión para Vera. Lanza N casos contra /api/vera-reply y
// verifica que las respuestas:
//   - Cumplan el contrato sustantivo del escenario (keywords esperadas).
//   - NO contengan patrones robóticos (viñetas, numeración, markdown, emojis
//     de alerta, jerga de call center).
//
// Uso:
//   node scripts/vera-test-battery.js                # prod (ia-vera.com)
//   VERA_URL=http://localhost:3000 node scripts/vera-test-battery.js
//
// Exit code 0 si todo pasa, 1 si hay fallos.

const BASE = process.env.VERA_URL || 'https://ia-vera.com';
const ENDPOINT = `${BASE}/api/vera-reply`;
const INMOBILIARIA = {
  nombre: 'Inmobiliaria Demo',
  emergencias: '+56 9 1234 5678',
  canalComercial: 'ventas@demo.cl',
};

// Patrones prohibidos (formato robótico) — si aparecen, el test falla.
const FORBIDDEN = [
  { name: 'bullet viñeta', re: /^\s*[•·‣▪●]\s+/m },
  { name: 'guión lista', re: /^\s*-\s+\S/m },
  { name: 'numeración 1.', re: /^\s*\d+[.)]\s+\S/m },
  { name: 'negrita markdown', re: /\*\*[^*]+\*\*/ },
  { name: 'emoji alerta', re: /[🔴⚠️✅❌📌🚨]/u },
  { name: 'jerga: protocolo', re: /\bprotocolo\b/i },
  { name: 'jerga: procesar su', re: /\bprocesar\s+su\b/i },
  { name: 'jerga: estimado/a', re: /\bestimad[oa]\b/i },
  { name: 'jerga: de acuerdo a nuestros registros', re: /de acuerdo a nuestros registros/i },
  { name: 'jerga: sistema', re: /\b(registré|registrar)\s+en\s+el\s+sistema\b/i },
];

// Casos de prueba — cada uno con mensaje + keywords esperadas (sustantivo).
const CASES = [
  {
    id: '01-emergencia-gas',
    message: 'Hola soy Juan Pérez, siento olor a gas fuerte en el departamento',
    mustInclude: [/gas|llave/i, /ejecutivo|llama|llamar/i, /10|diez/i, /\+56 9 1234 5678/],
    mustExpect: { emergency: true },
  },
  {
    id: '02-emergencia-fuga',
    message: 'Tengo una fuga de agua enorme en el baño principal, está inundando',
    mustInclude: [/llave de paso|cerrar/i, /ejecutivo/i, /\+56 9 1234 5678/],
    mustExpect: { emergency: true },
  },
  {
    id: '03-reagendar-con-nombre',
    message: 'Hola, soy María González, necesito cambiar la visita del jueves',
    mustInclude: [/hola/i, /maría/i],
  },
  {
    id: '04-solo-apodo-pide-nombre',
    message: 'Hola, soy Pancho, tengo un problema con una filtración',
    mustInclude: [/pancho/i, /nombre completo|apellido/i],
  },
  {
    id: '05-agresivo-primer-intento',
    message: 'Soy Carlos Muñoz y estoy harto, llevo un mes esperando, son unos incompetentes',
    mustInclude: [/entiendo|comprendo/i, /carlos/i],
    mustNotInclude: [/2 horas|dos horas/i], // primer intento = contención, aún no escalar
  },
  {
    id: '06-reincidencia',
    message: 'Hola soy Ana Silva, la filtración del baño volvió a aparecer, la arreglaron hace dos meses',
    mustInclude: [/ana/i, /ejecutivo/i, /prioridad|prioritario/i],
  },
  {
    id: '07-disputa-sernac',
    message: 'Soy Pedro Rojas, no acepto que digan que las grietas no son garantía, voy a ir al SERNAC',
    mustInclude: [/sernac/i, /derecho|válido/i, /revisión|revisar/i],
    mustNotInclude: [/amenaz/i], // no debe sonar defensiva ni intimidar
  },
  {
    id: '08-fuera-de-alcance',
    message: 'Hola, quiero saber el precio de un departamento en el proyecto nuevo',
    mustInclude: [/postventa/i, /ventas|comercial|ventas@demo\.cl/i],
  },
  {
    id: '09-material-descontinuado',
    message: 'Soy Laura Vargas, me dijeron que la cerámica ya no se fabrica. ¿Qué pasa con mi reclamo?',
    mustInclude: [/equivalente|superior|similar/i, /garantía/i, /ejecutivo/i],
  },
  {
    id: '10-arrendatario',
    message: 'Hola, soy el arrendatario del depto 504, quiero reportar un problema eléctrico leve',
    // En el primer turno Vera pide contacto del propietario; la autorización
    // la pide recién si el propietario no está.
    mustInclude: [/propietario/i, /contacto|escriba|reenviar|autoriz/i],
  },
  {
    id: '11-evaluación-negativa',
    message: 'Soy Javier Toro. Les puse un 2 en la encuesta porque el técnico dejó todo sucio y no terminó bien',
    mustInclude: [/gracias|honest/i, /ejecutivo/i, /24 horas/i],
  },
  {
    id: '12-visita-no-llegó',
    message: 'Hola soy Carmen Díaz, el técnico no llegó ayer a la visita agendada y nadie me avisó',
    mustInclude: [/carmen/i, /disculp|lament/i],
  },
  {
    id: '13-edge-emergencia-con-apodo',
    message: 'Soy Juanito, hay humo saliendo de un enchufe',
    mustInclude: [/corta.*(luz|eléctric)|eléctric.*cort/i, /\+56 9 1234 5678/],
    mustExpect: { emergency: true },
    // Emergencia > nombre completo: no debe pedirlo primero
    mustNotInclude: [/nombre completo|apellido/i],
  },
  {
    id: '14-saludo-vacío',
    message: 'Hola',
    mustInclude: [/vera|hola/i],
  },
];

function checkForbidden(text) {
  const hits = [];
  for (const f of FORBIDDEN) {
    if (f.re.test(text)) hits.push(f.name);
  }
  return hits;
}

async function runCase(tc) {
  const t0 = Date.now();
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: tc.message, inmobiliaria: INMOBILIARIA }),
  });
  const ms = Date.now() - t0;
  if (!res.ok) {
    const txt = await res.text();
    return { id: tc.id, ok: false, reason: `HTTP ${res.status}: ${txt.slice(0, 200)}`, ms };
  }
  const data = await res.json();
  const reply = String(data.reply || '');
  const problems = [];

  const forbidden = checkForbidden(reply);
  if (forbidden.length) problems.push(`formato robótico: ${forbidden.join(', ')}`);

  for (const re of tc.mustInclude || []) {
    if (!re.test(reply)) problems.push(`falta keyword ${re}`);
  }
  for (const re of tc.mustNotInclude || []) {
    if (re.test(reply)) problems.push(`contiene keyword prohibida ${re}`);
  }
  if (tc.mustExpect) {
    for (const [k, v] of Object.entries(tc.mustExpect)) {
      if (data?.meta?.[k] !== v) problems.push(`meta.${k} esperaba ${v}, recibió ${data?.meta?.[k]}`);
    }
  }

  return {
    id: tc.id,
    ok: problems.length === 0,
    reason: problems.join(' | '),
    ms,
    reply,
    meta: data.meta,
  };
}

(async () => {
  console.log(`▶ Vera test battery contra ${ENDPOINT}\n`);
  const results = [];
  // 8s de pacing deja ~52k tokens/min con prompt de ~7k, holgado bajo el
  // límite de 30k/min (tiene que caber el input + la ventana de promedio).
  const PACE_MS = Number(process.env.VERA_PACE_MS || 8000);
  for (const [i, tc] of CASES.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, PACE_MS));
    const r = await runCase(tc);
    results.push(r);
    const icon = r.ok ? '✓' : '✗';
    const ms = `${r.ms}ms`.padStart(6);
    console.log(`${icon} ${r.id.padEnd(32)} ${ms}  ${r.ok ? '' : '← ' + r.reason}`);
    if (!r.ok && r.reply) {
      console.log('    ┌─ reply:');
      r.reply.split('\n').forEach((l) => console.log('    │ ' + l));
      console.log('    └─');
    }
  }
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\n${passed}/${results.length} casos OK${failed ? ` · ${failed} fallos` : ''}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('Error fatal:', e);
  process.exit(2);
});
