// ──────────────────────────────────────────────────────────────────────────
// Importador de planillas verificadas — Sprint 15.10
//
// Cliente sube planilla → Vera aprueba → este módulo parsea el CSV y
// puebla las tablas reales (proyectos, viviendas, propietarios, ejecutivos).
//
// Funciona cliente-side desde el modal del drawer del superadmin. La
// idempotencia se garantiza con la tabla `import_planillas_log` (la UI
// chequea si ya hay un log antes de mostrar el botón).
// ──────────────────────────────────────────────────────────────────────────
import { supabase } from './supabase';
import { rutEsValido } from './rut';

// ── Parser CSV mínimo (sin librería) ──────────────────────────────────────
// Maneja comillas dobles, escape de comillas doblando ""  y separadores ","
// suficiente para nuestras plantillas. No soporta multiline dentro de celdas.
export function parseCSV(texto) {
  const lineas = texto.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
    .filter(l => l.trim().length > 0);
  if (lineas.length === 0) return { headers: [], filas: [] };

  function parseLinea(linea) {
    const out = [];
    let i = 0, actual = '', enComillas = false;
    while (i < linea.length) {
      const c = linea[i];
      if (enComillas) {
        if (c === '"' && linea[i + 1] === '"') { actual += '"'; i += 2; continue; }
        if (c === '"') { enComillas = false; i++; continue; }
        actual += c; i++;
      } else {
        if (c === '"') { enComillas = true; i++; continue; }
        if (c === ',') { out.push(actual); actual = ''; i++; continue; }
        actual += c; i++;
      }
    }
    out.push(actual);
    return out.map(s => s.trim());
  }

  const headers = parseLinea(lineas[0]).map(h => h.toLowerCase());
  const filas = [];
  for (let i = 1; i < lineas.length; i++) {
    const cols = parseLinea(lineas[i]);
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = cols[idx] ?? ''; });
    filas.push(obj);
  }
  return { headers, filas };
}

// ── Validadores de fila por tipo ──────────────────────────────────────────
function vacio(v) { return !v || String(v).trim() === ''; }

function validarFilaProyecto(f, idx) {
  const errs = [];
  if (vacio(f.nombre)) errs.push('nombre vacío');
  return errs.length ? { fila: idx + 2, errores: errs } : null;
}

function validarFilaPropietario(f, idx) {
  const errs = [];
  if (vacio(f.codigo_vivienda))        errs.push('codigo_vivienda vacío');
  if (vacio(f.nombre_propietario))     errs.push('nombre_propietario vacío');
  if (!vacio(f.rut_propietario) && !rutEsValido(f.rut_propietario))
    errs.push(`RUT inválido (${f.rut_propietario})`);
  if (!vacio(f.email_propietario) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email_propietario))
    errs.push(`email inválido (${f.email_propietario})`);
  return errs.length ? { fila: idx + 2, errores: errs } : null;
}

function validarFilaPersonal(f, idx) {
  const errs = [];
  if (vacio(f.nombre_completo)) errs.push('nombre_completo vacío');
  if (vacio(f.email))           errs.push('email vacío');
  if (!vacio(f.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email))
    errs.push(`email inválido (${f.email})`);
  const rolesValidos = ['admin', 'supervisor', 'maestro', 'gerencia', 'ejecutivo'];
  if (vacio(f.rol)) errs.push('rol vacío');
  else if (!rolesValidos.includes(f.rol.toLowerCase()))
    errs.push(`rol "${f.rol}" no es válido (admin/supervisor/maestro/gerencia/ejecutivo)`);
  return errs.length ? { fila: idx + 2, errores: errs } : null;
}

export function validarFilas(tipo, filas) {
  const validador = tipo === 'planilla_proyectos'      ? validarFilaProyecto
                  : tipo === 'planilla_propietarios'   ? validarFilaPropietario
                  : tipo === 'planilla_personal_roles' ? validarFilaPersonal
                  : null;
  if (!validador) return [{ fila: 0, errores: [`tipo "${tipo}" no soportado`] }];
  return filas.map((f, i) => validador(f, i)).filter(Boolean);
}

// ── Importadores por tipo (legacy, ya no se usan; la importación corre
// server-side en /api/admin/users action=planilla-importar desde 15.27.
// Se conservan comentados como referencia rápida del shape de cada tabla):
/*
async function importarProyectos(filas, inmobiliariaId) {
  const rows = filas.map(f => ({
    nombre:                    f.nombre || f.codigo_proyecto,
    tipologia:                 f.tipo || null,
    comuna:                    f.comuna || null,
    region:                    f.region || null,
    fecha_recepcion_municipal: f.fecha_entrega_estimada || null,
    inmobiliaria_id:           inmobiliariaId,
  }));
  const { data, error } = await supabase.from('proyectos').insert(rows).select('id, nombre');
  if (error) throw error;
  return data;
}

async function importarPropietarios(filas, inmobiliariaId) {
  // 1) Resolver proyecto_id buscando por nombre dentro de la misma inmobiliaria
  const proyectosUnicos = [...new Set(filas.map(f => f.codigo_proyecto).filter(Boolean))];
  const mapaProyectos = {};
  if (proyectosUnicos.length > 0) {
    const proys = await runQuery('imp-proys', supabase
      .from('proyectos')
      .select('id, nombre')
      .eq('inmobiliaria_id', inmobiliariaId)
    );
    (proys || []).forEach(p => { mapaProyectos[p.nombre] = p.id; });
  }

  // 2) Crear viviendas
  const vivRows = filas.map(f => {
    const fechaEntrega = f.fecha_entrega || null;
    const vencEstr = fechaEntrega ? sumarAnios(fechaEntrega, 10) : null;
    const vencTerm = fechaEntrega ? sumarAnios(fechaEntrega, 3)  : null;
    const vencInst = fechaEntrega ? sumarAnios(fechaEntrega, 5)  : null;
    return {
      codigo_vivienda:               f.codigo_vivienda,
      direccion:                     f.direccion_vivienda || null,
      tipo_vivienda:                 f.tipologia || 'Casa',
      fecha_entrega:                 fechaEntrega,
      fecha_escrituracion:           f.fecha_escritura || null,
      inmobiliaria_id:               inmobiliariaId,
      proyecto_id:                   mapaProyectos[f.codigo_proyecto] || null,
      proyecto_edificio:             f.codigo_proyecto || null,
      vence_garantia_estructura:     vencEstr,
      vence_garantia_terminaciones:  vencTerm,
      vence_garantia_instalaciones:  vencInst,
    };
  });

  const { data: vivs, error: errVivs } = await supabase.from('viviendas').insert(vivRows).select('id, codigo_vivienda');
  if (errVivs) throw errVivs;

  // 3) Crear propietarios enlazados a las viviendas recién creadas
  const mapaVivs = {};
  (vivs || []).forEach(v => { mapaVivs[v.codigo_vivienda] = v.id; });

  const propRows = filas.map(f => ({
    nombre_completo: f.nombre_propietario,
    rut:             f.rut_propietario ? formatRUT(f.rut_propietario) : null,
    email:           f.email_propietario || null,
    telefono:        f.telefono_propietario || null,
    vivienda_id:     mapaVivs[f.codigo_vivienda] || null,
    canal_ingreso:   'Importado planilla',
  })).filter(p => p.vivienda_id);

  const { data: props, error: errProps } = await supabase.from('propietarios').insert(propRows).select('id');
  if (errProps) throw errProps;

  return { viviendas: vivs?.length || 0, propietarios: props?.length || 0 };
}

async function importarPersonalRoles(filas, inmobiliariaId) {
  const rows = filas.map(f => ({
    nombre:           f.nombre_completo,
    email:            f.email,
    rol:              (f.rol || 'ejecutivo').toLowerCase(),
    especialidad:     f.especialidad || null,
    telefono:         f.telefono || null,
    activo:           parseBoolean(f.activo),
    inmobiliaria_id:  inmobiliariaId,
  }));
  const { data, error } = await supabase.from('ejecutivos').insert(rows).select('id');
  if (error) throw error;
  return data;
}
*/

// ── Función principal ─────────────────────────────────────────────────────
// Sprint 15.27: la importación corre server-side con service-role en
// /api/admin/users (action='planilla-importar'). Inicialmente se ejecutaba
// cliente-side, pero los inserts contra proyectos/viviendas/propietarios/
// ejecutivos chocaban con RLS al hacerlo desde el superadmin. Mover esto
// al endpoint elimina la dependencia de RLS y centraliza el log.
export async function importarPlanilla({ tipo, filas, inmobiliariaId, documentoId, importadoPor }) {
  // Canary marker: si el browser sigue corriendo el bundle viejo,
  // este console.info NUNCA va a aparecer. Si Pablo abre DevTools y no
  // ve este mensaje al apretar Importar, es 100% problema de cache.
  console.info('[importarPlanilla v15.28] iniciando vía /api/admin/users', { tipo, filas: filas?.length, documentoId });

  const { data: { session } } = await supabase.auth.getSession();
  const resp = await fetch('/api/admin/users', {
    method: 'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${session?.access_token ?? ''}`,
    },
    body: JSON.stringify({
      action:          'planilla-importar',
      tipo,
      filas,
      inmobiliaria_id: inmobiliariaId,
      documento_id:    documentoId,
      importado_por:   importadoPor || 'Vera',
    }),
  });
  const result = await resp.json().catch(() => ({}));
  console.info('[importarPlanilla v15.28] respuesta', { status: resp.status, body: result });

  if (!resp.ok) {
    throw new Error(result?.error || `Error ${resp.status} al importar`);
  }
  return result;
}
