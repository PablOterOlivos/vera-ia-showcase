// Tests del parser de respuesta de Claude Vision usado en
// /api/cliente/accion (handleCompletarMantencion).
//
// El parsing es la parte más frágil: Claude a veces se desvía del prompt
// y devuelve markdown alrededor del JSON, comentarios extra, o cambia el
// shape. Estos tests congelan el contrato esperado.

const { parseRespuestaVision } = require('../../api/_lib/evaluar-mantencion');

describe('parseRespuestaVision — happy path', () => {
  test('JSON limpio sin markdown', () => {
    const r = parseRespuestaVision('{"veredicto":"aprobada","comentario":"Bien hecho"}');
    expect(r.veredicto).toBe('aprobada');
    expect(r.comentario).toBe('Bien hecho');
  });

  test('los 3 veredictos válidos pasan', () => {
    expect(parseRespuestaVision('{"veredicto":"aprobada","comentario":"x"}').veredicto).toBe('aprobada');
    expect(parseRespuestaVision('{"veredicto":"observaciones","comentario":"x"}').veredicto).toBe('observaciones');
    expect(parseRespuestaVision('{"veredicto":"rechazada","comentario":"x"}').veredicto).toBe('rechazada');
  });

  test('comentario vacío permitido', () => {
    const r = parseRespuestaVision('{"veredicto":"aprobada","comentario":""}');
    expect(r.comentario).toBe('');
  });

  test('comentario faltante se convierte en string vacío', () => {
    const r = parseRespuestaVision('{"veredicto":"aprobada"}');
    expect(r.comentario).toBe('');
  });

  test('comentario null tolerado (string vacío)', () => {
    const r = parseRespuestaVision('{"veredicto":"aprobada","comentario":null}');
    expect(r.comentario).toBe('');
  });
});

describe('parseRespuestaVision — markdown wrapper de Claude', () => {
  test('limpia bloque ```json ... ```', () => {
    const txt = '```json\n{"veredicto":"aprobada","comentario":"OK"}\n```';
    const r = parseRespuestaVision(txt);
    expect(r.veredicto).toBe('aprobada');
    expect(r.comentario).toBe('OK');
  });

  test('limpia bloque ``` ... ``` sin tag de lenguaje', () => {
    const txt = '```\n{"veredicto":"observaciones","comentario":"meh"}\n```';
    const r = parseRespuestaVision(txt);
    expect(r.veredicto).toBe('observaciones');
  });

  test('tolera espacios al inicio y al final del bloque', () => {
    const txt = '   ```json   \n   {"veredicto":"rechazada","comentario":"no"}   \n   ```   ';
    const r = parseRespuestaVision(txt);
    expect(r.veredicto).toBe('rechazada');
  });

  test('tag JSON en mayúsculas también', () => {
    const txt = '```JSON\n{"veredicto":"aprobada","comentario":"X"}\n```';
    const r = parseRespuestaVision(txt);
    expect(r.veredicto).toBe('aprobada');
  });
});

describe('parseRespuestaVision — defensa contra modelos corrompidos', () => {
  test('rechaza string vacío', () => {
    expect(() => parseRespuestaVision('')).toThrow(/vacía/);
    expect(() => parseRespuestaVision('   ')).toThrow(/vacía/);
  });

  test('rechaza non-string', () => {
    expect(() => parseRespuestaVision(null)).toThrow();
    expect(() => parseRespuestaVision(undefined)).toThrow();
    expect(() => parseRespuestaVision(42)).toThrow();
  });

  test('rechaza JSON inválido (texto plano de Claude)', () => {
    expect(() => parseRespuestaVision('La mantención fue aprobada')).toThrow(/JSON válido/);
  });

  test('rechaza JSON sin veredicto', () => {
    expect(() => parseRespuestaVision('{"comentario":"OK"}')).toThrow(/veredicto/i);
  });

  test('rechaza veredicto fuera del enum permitido', () => {
    expect(() => parseRespuestaVision('{"veredicto":"perfect","comentario":"x"}')).toThrow(/veredicto/i);
    expect(() => parseRespuestaVision('{"veredicto":"si","comentario":"x"}')).toThrow(/veredicto/i);
    expect(() => parseRespuestaVision('{"veredicto":"APROBADA","comentario":"x"}')).toThrow(/veredicto/i); // case-sensitive intencional
  });

  test('rechaza JSON anidado raro', () => {
    expect(() => parseRespuestaVision('[1,2,3]')).toThrow(/veredicto/i);
  });

  test('error incluye preview del texto recibido (debug)', () => {
    try {
      parseRespuestaVision('texto que NO es JSON pero es largo y queremos verlo en el log');
      throw new Error('no debería pasar');
    } catch (e) {
      expect(e.message).toMatch(/JSON válido/);
      expect(e.message).toContain('texto que NO es JSON');
    }
  });
});

describe('parseRespuestaVision — sanitización del comentario', () => {
  test('comentario muy largo se trunca a 600 chars', () => {
    const largo = 'a'.repeat(1000);
    const r = parseRespuestaVision(`{"veredicto":"aprobada","comentario":"${largo}"}`);
    expect(r.comentario.length).toBe(600);
  });

  test('comentario con caracteres especiales se preserva', () => {
    const r = parseRespuestaVision('{"veredicto":"aprobada","comentario":"Hola, ¿cómo estás? \\n Listo!"}');
    expect(r.comentario).toContain('¿cómo estás?');
    expect(r.comentario).toContain('\n');
  });

  test('comentario boolean/número se convierte a string', () => {
    expect(parseRespuestaVision('{"veredicto":"aprobada","comentario":42}').comentario).toBe('42');
    expect(parseRespuestaVision('{"veredicto":"aprobada","comentario":true}').comentario).toBe('true');
  });
});
