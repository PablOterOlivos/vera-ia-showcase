// Test de invariante crítica: el catálogo de notificaciones vive en
// DOS archivos (frontend ESM + backend CommonJS) y deben coincidir.
//
// El bug clásico que ataja este test: agregás un tipo nuevo en uno y
// olvidás replicarlo en el otro. Pasa en silencio hasta que el endpoint
// del catálogo intenta usar el tipo desde el lado faltante y falla con
// "tipo desconocido".
//
// La verdad la lleva la versión backend (NOTIF_TIPOS de api/_lib/notif-tipos.js)
// porque es la que sendNotif usa para renderizar y mandar el email.

import { NOTIF_TIPOS as NOTIF_FRONT } from './notifTipos';
const { NOTIF_TIPOS: NOTIF_BACK } = require('../../api/_lib/notif-tipos');

describe('Sincronización catálogo notificaciones frontend ↔ backend', () => {
  test('frontend tiene exactamente las mismas keys que backend', () => {
    const keysFront = NOTIF_FRONT.map(t => t.key).sort();
    const keysBack  = Object.keys(NOTIF_BACK).sort();
    expect(keysFront).toEqual(keysBack);
  });

  test('cada tipo del backend tiene plantilla de asunto y cuerpo no vacías', () => {
    for (const [key, def] of Object.entries(NOTIF_BACK)) {
      expect(def.plantilla_asunto).toBeTruthy();
      expect(def.plantilla_cuerpo).toBeTruthy();
      expect(typeof def.plantilla_asunto).toBe('string');
      expect(typeof def.plantilla_cuerpo).toBe('string');
      // Asunto no debe ser inmenso (cliente de email lo trunca)
      expect(def.plantilla_asunto.length).toBeLessThan(200);
    }
  });

  test('cada tipo del frontend tiene los campos de UI obligatorios', () => {
    for (const tipo of NOTIF_FRONT) {
      expect(tipo.key).toBeTruthy();
      expect(tipo.nombre).toBeTruthy();
      expect(tipo.descripcion).toBeTruthy();
      expect(Array.isArray(tipo.audiencia_default)).toBe(true);
      expect(typeof tipo.canales_default).toBe('object');
      expect(typeof tipo.frecuencia_default).toBe('string');
      expect(tipo.icono).toBeTruthy();
      expect(Array.isArray(tipo.variables)).toBe(true);
    }
  });

  test('todas las {variables} de las plantillas backend están declaradas en el frontend', () => {
    // Si una plantilla usa {nombre_propietario} pero el frontend no lo
    // declara como variable, el editor del admin no muestra el chip y
    // los logs de debug no la listan.
    const errores = [];
    for (const [key, def] of Object.entries(NOTIF_BACK)) {
      const tipoFront = NOTIF_FRONT.find(t => t.key === key);
      if (!tipoFront) continue; // ya lo cubre el primer test

      const variablesDeclaradas = new Set(tipoFront.variables.map(v => v.key));
      const placeholders = new Set();
      const matchAsunto = def.plantilla_asunto.matchAll(/\{(\w+)\}/g);
      const matchCuerpo = def.plantilla_cuerpo.matchAll(/\{(\w+)\}/g);
      for (const m of matchAsunto) placeholders.add(m[1]);
      for (const m of matchCuerpo) placeholders.add(m[1]);

      for (const ph of placeholders) {
        if (!variablesDeclaradas.has(ph)) {
          errores.push(`tipo "${key}": placeholder {${ph}} no está declarado en variables[]`);
        }
      }
    }
    if (errores.length > 0) {
      // Reportar todos juntos para que el dev vea el panorama
      throw new Error('Variables sin declarar:\n  - ' + errores.join('\n  - '));
    }
  });

  test('los tipos del marketplace (Sprint 14.6) están presentes en ambos', () => {
    // Test específico para los 2 tipos que agregamos en el commit del
    // bug del marketplace — si alguien los borra accidentalmente, este
    // test rompe.
    const keysFront = NOTIF_FRONT.map(t => t.key);
    expect(keysFront).toContain('propuesta_nueva_cliente');
    expect(keysFront).toContain('propuesta_adjudicada_proveedor');
    expect(NOTIF_BACK.propuesta_nueva_cliente).toBeTruthy();
    expect(NOTIF_BACK.propuesta_adjudicada_proveedor).toBeTruthy();
  });
});
