// api/_lib/prompts.js
// Helper para leer prompts del sistema desde BD (tabla prompts_sistema,
// migración prompts_sistema_v1).
//
// Cómo se usa:
//   const { getPromptActivo } = require('./_lib/prompts');
//   const prompt = await getPromptActivo(adminClient, 'vera_staff_supervisor');
//
// Estrategia:
//   1. Primero consulta BD: la versión activa para esa `key`.
//   2. Si BD falla (red caída, tabla no existe en preview deploys, etc.)
//      o no hay fila, fallback al archivo en disco. Esto garantiza que
//      el endpoint NUNCA queda sin prompt.
//   3. Cache in-memory por TTL_MS para evitar pegarle a BD en cada
//      request (cold start es caro y los prompts cambian raramente).
//
// El cache se invalida automáticamente al pasar el TTL — si el
// superadmin guarda una nueva versión, se propaga en menos de 60 s.

const fs   = require('fs');
const path = require('path');

// Mapping key → archivo legacy en disco. Se usa solo como fallback si
// la BD no responde, o en deploys donde la migración aún no corrió.
const FALLBACK_FILES = {
  vera_system:           'vera_system_v1.md',
  vera_staff_supervisor: 'vera_staff_supervisor.md',
  vera_staff_maestro:    'vera_staff_maestro.md',
  vera_staff_gerencia:   'vera_staff_gerencia.md',
};

const TTL_MS = 60 * 1000;
const CACHE  = new Map(); // key → { contenido, expiresAt }

function readFromDisk(key) {
  const file = FALLBACK_FILES[key];
  if (!file) return null;
  try {
    const p = path.join(process.cwd(), 'prompts', file);
    return fs.readFileSync(p, 'utf8');
  } catch (e) {
    console.error(`[prompts] fallback disco falló para ${key}:`, e?.message);
    return null;
  }
}

async function readFromDb(adminClient, key) {
  try {
    const { data, error } = await adminClient
      .from('prompts_sistema')
      .select('contenido, version')
      .eq('key', key)
      .eq('activo', true)
      .maybeSingle();
    if (error) {
      console.warn(`[prompts] BD error para ${key}:`, error.message);
      return null;
    }
    return data?.contenido || null;
  } catch (e) {
    console.warn(`[prompts] BD excepción para ${key}:`, e?.message);
    return null;
  }
}

/**
 * Devuelve el contenido del prompt activo para `key`.
 *
 * @param {SupabaseClient} adminClient  Client con SERVICE_ROLE_KEY.
 * @param {string}         key          Una de las keys del catálogo
 *                                       (vera_system, vera_staff_*).
 * @returns {Promise<string>}            Contenido del prompt.
 *                                       Tira si no encuentra ni en BD ni en disco.
 */
async function getPromptActivo(adminClient, key) {
  // 1. Cache hit
  const cached = CACHE.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.contenido;
  }

  // 2. BD
  let contenido = await readFromDb(adminClient, key);

  // 3. Fallback disco (deploys donde la migración aún no corrió)
  if (!contenido) {
    contenido = readFromDisk(key);
  }

  if (!contenido) {
    throw new Error(`Prompt no encontrado: ${key} (BD ni disco lo tienen)`);
  }

  CACHE.set(key, { contenido, expiresAt: Date.now() + TTL_MS });
  return contenido;
}

// Para tests / debugging: limpia el cache.
function _clearCache() {
  CACHE.clear();
}

module.exports = { getPromptActivo, _clearCache };
