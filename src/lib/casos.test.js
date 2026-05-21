// Tests para los helpers puros de la capa de datos unificada.
//
// Cubre `normalizarSolicitud`, que mapea rows de la tabla legacy
// `solicitudes` al shape canónico de `casos_postventa`. El mapeo más
// importante es `asignado_a` → `especialista_asignado`, porque un conteo
// de "críticos sin asignar" se basa en ese campo — si el mapeo cambia
// silenciosamente, el badge del sidebar empieza a mentir.

import { normalizarSolicitud, ESTADOS_CERRADOS } from './casos';

describe('normalizarSolicitud', () => {
  test('mapea asignado_a → especialista_asignado', () => {
    const s = { id: 1, asignado_a: 'Ana Ruiz', estado: 'Abierta' };
    const out = normalizarSolicitud(s);
    expect(out.especialista_asignado).toBe('Ana Ruiz');
    expect(out.id).toBe(1);
    expect(out.estado).toBe('Abierta');
  });

  test('preserva especialista_asignado si ya viene (precedencia sobre asignado_a)', () => {
    // Si el row ya trae el campo canónico, no debe ser pisado por el legacy.
    const s = {
      especialista_asignado: 'Juan Pérez',
      asignado_a: 'Ana Ruiz',
    };
    expect(normalizarSolicitud(s).especialista_asignado).toBe('Juan Pérez');
  });

  test('null cuando no hay ninguno de los dos campos', () => {
    expect(normalizarSolicitud({}).especialista_asignado).toBeNull();
    expect(normalizarSolicitud({ asignado_a: null }).especialista_asignado).toBeNull();
  });

  test('rellena impacto_funcional y prioridad con null si faltan', () => {
    // solicitudes no tiene impacto_funcional; casos_postventa sí. El
    // consumidor de arriba espera la key presente aunque sea null.
    const out = normalizarSolicitud({ id: 1 });
    expect(out).toHaveProperty('impacto_funcional', null);
    expect(out).toHaveProperty('prioridad', null);
  });

  test('preserva impacto_funcional y prioridad si vienen', () => {
    const s = { impacto_funcional: 'Alto', prioridad: 'Crítica' };
    const out = normalizarSolicitud(s);
    expect(out.impacto_funcional).toBe('Alto');
    expect(out.prioridad).toBe('Crítica');
  });

  test('spread: campos arbitrarios sobreviven intactos', () => {
    const s = {
      id: 'uuid-1',
      partida: 'Sanitario',
      vivienda_id: 'v-1',
      fecha_ingreso: '2026-04-01',
      descripcion_problema: 'Filtración',
    };
    const out = normalizarSolicitud(s);
    expect(out.id).toBe('uuid-1');
    expect(out.partida).toBe('Sanitario');
    expect(out.vivienda_id).toBe('v-1');
    expect(out.fecha_ingreso).toBe('2026-04-01');
    expect(out.descripcion_problema).toBe('Filtración');
  });
});

describe('ESTADOS_CERRADOS', () => {
  test('contiene los estados finales (Sprint 9: agregado "No aplica en terreno")', () => {
    expect(ESTADOS_CERRADOS).toEqual(['Cerrada', 'Resuelta', 'Rechazada', 'No aplica en terreno']);
  });

  test('es el contrato usado por contarCriticosSinAsignar', () => {
    // Si alguien agrega un estado "cerrado" a la BD sin actualizar esta
    // constante, el badge del sidebar sobrecontaría. Este test es un
    // recordatorio: los valores viven aquí + en la BD.
    const estadoActivo = 'Abierta';
    expect(ESTADOS_CERRADOS).not.toContain(estadoActivo);
    expect(ESTADOS_CERRADOS).not.toContain('Asignada');
    expect(ESTADOS_CERRADOS).not.toContain('En proceso');
  });
});
