// ──────────────────────────────────────────────────────────────────────────
// Capa de datos del módulo Repositorio de Planos.
//
// Usa `runQuery` de supabaseQuery para que los errores propaguen a
// ErrorBoundary en vez de tragarse silenciosamente (ver nota en
// src/lib/supabaseQuery.js).
//
// Convenciones:
//  - planos de vivienda: `vivienda_id` no nulo
//  - planos comunes del proyecto: `vivienda_id` null, `proyecto_edificio` set
//  - tipo ∈ {'cchc','privado'}: solo 'cchc' lleva subtipo_cchc (slug del
//    catálogo). 'privado' es cualquier plano extra que el propietario/
//    inmobiliaria quiera subir (modificaciones, proyecto de arquitecto, etc.)
// ──────────────────────────────────────────────────────────────────────────

import { supabase } from './supabase';
import { runQuery } from './supabaseQuery';
import { CATALOGO_CCHC } from './planosCatalogoCchc';

const BUCKET = 'planos';

// Slug seguro para usar como segmento de path en Supabase Storage.
// Exportada para testeo.
export function slugifyProyecto(s) {
  return String(s ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // acentos
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'sin-proyecto';
}

// Construye el path en el bucket. Exportada para testeo.
export function buildStoragePath({ inmobiliariaId, proyectoEdificio, viviendaId, planoId }) {
  const proyectoSlug = slugifyProyecto(proyectoEdificio);
  const folder = viviendaId ? `vivienda_${viviendaId}` : 'comunes';
  return `${inmobiliariaId}/${proyectoSlug}/${folder}/${planoId}.pdf`;
}

// ─────────────── Lecturas ───────────────

export async function listarPlanosPorVivienda(viviendaId) {
  return runQuery(
    'planos.listarPorVivienda',
    supabase
      .from('planos')
      .select('*')
      .eq('vivienda_id', viviendaId)
      .order('categoria', { ascending: true })
      .order('nombre', { ascending: true })
  );
}

export async function listarPlanosComunes(inmobiliariaId, proyectoEdificio) {
  return runQuery(
    'planos.listarComunes',
    supabase
      .from('planos')
      .select('*')
      .eq('inmobiliaria_id', inmobiliariaId)
      .eq('proyecto_edificio', proyectoEdificio)
      .is('vivienda_id', null)
      .order('categoria', { ascending: true })
      .order('nombre', { ascending: true })
  );
}

export async function listarPlanosProyecto(inmobiliariaId, proyectoEdificio) {
  // Todo lo del proyecto: comunes + privados de todas las viviendas.
  return runQuery(
    'planos.listarProyecto',
    supabase
      .from('planos')
      .select('*, vivienda:viviendas(id, codigo_vivienda)')
      .eq('inmobiliaria_id', inmobiliariaId)
      .eq('proyecto_edificio', proyectoEdificio)
      .order('categoria', { ascending: true })
      .order('nombre', { ascending: true })
  );
}

// ─────────────── Storage ───────────────

export async function getSignedUrl(storagePath, ttlSeconds = 3600) {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, ttlSeconds);
  if (error) throw new Error(`[planos.getSignedUrl] ${error.message}`);
  return data.signedUrl;
}

// ─────────────── Escrituras ───────────────

/**
 * Sube un PDF al bucket y crea el row en `planos`.
 * @param {Object} p
 * @param {File}   p.file
 * @param {string} p.inmobiliariaId
 * @param {string} p.proyectoEdificio
 * @param {string|null} p.viviendaId   null = plano común del proyecto
 * @param {string} p.categoria
 * @param {'cchc'|'privado'} p.tipo
 * @param {string|null} [p.subtipoCchc]   slug del catálogo CChC
 * @param {string} p.nombre
 * @param {string|null} [p.descripcion]
 * @param {string|null} [p.version]
 * @param {string|null} [p.fechaEntrega]  ISO date
 * @returns {Promise<Object>} row insertado
 */
export async function subirPlano({
  file,
  inmobiliariaId,
  proyectoEdificio,
  viviendaId = null,
  categoria,
  tipo,
  subtipoCchc = null,
  nombre,
  descripcion = null,
  version = null,
  fechaEntrega = null,
}) {
  if (!file) throw new Error('[planos.subirPlano] falta file');
  if (!inmobiliariaId) throw new Error('[planos.subirPlano] falta inmobiliariaId');
  if (!nombre) throw new Error('[planos.subirPlano] falta nombre');
  if (tipo !== 'cchc' && tipo !== 'privado') {
    throw new Error(`[planos.subirPlano] tipo inválido: ${tipo}`);
  }
  if (tipo === 'cchc' && !subtipoCchc) {
    throw new Error('[planos.subirPlano] subtipoCchc requerido cuando tipo=cchc');
  }

  const planoId = (globalThis.crypto && globalThis.crypto.randomUUID)
    ? globalThis.crypto.randomUUID()
    : fallbackUuid();
  const storagePath = buildStoragePath({ inmobiliariaId, proyectoEdificio, viviendaId, planoId });

  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(storagePath, file, { contentType: 'application/pdf', upsert: false });
  if (upErr) throw new Error(`[planos.subirPlano.storage] ${upErr.message}`);

  return runQuery(
    'planos.insert',
    supabase
      .from('planos')
      .insert({
        id: planoId,
        inmobiliaria_id: inmobiliariaId,
        proyecto_edificio: proyectoEdificio,
        vivienda_id: viviendaId,
        categoria,
        tipo,
        subtipo_cchc: subtipoCchc,
        nombre,
        descripcion,
        version,
        fecha_entrega: fechaEntrega,
        storage_path: storagePath,
        tamano_bytes: file.size,
      })
      .select()
      .single()
  );
}

export async function eliminarPlano(planoId, storagePath) {
  if (storagePath) {
    const { error } = await supabase.storage.from(BUCKET).remove([storagePath]);
    if (error) throw new Error(`[planos.eliminarPlano.storage] ${error.message}`);
  }
  return runQuery(
    'planos.delete',
    supabase.from('planos').delete().eq('id', planoId)
  );
}

// ─────────────── Gaps CChC ───────────────

/**
 * Dado un array de planos comunes de un proyecto, devuelve qué items del
 * catálogo CChC todavía faltan. Usa `subtipo_cchc` como identidad.
 *
 * @param {Array} planosComunes rows de `planos` con vivienda_id=null
 * @returns {Array<{slug,nombre,categoria}>} items del catálogo que faltan
 */
export function calcularGapsCchc(planosComunes) {
  const presentes = new Set();
  for (const p of planosComunes || []) {
    if (p && p.tipo === 'cchc' && p.subtipo_cchc) presentes.add(p.subtipo_cchc);
  }
  return CATALOGO_CCHC.filter((c) => !presentes.has(c.slug));
}

// ─────────────── utils ───────────────

// Solo se usa en entornos de test sin crypto.randomUUID (Jest < Node 19).
function fallbackUuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
