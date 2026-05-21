// Tests del helper de RUT chileno usado en api/_lib/rut.js.
// El archivo vive en api/ pero se testea desde src/ porque CRA Jest
// solo descubre tests dentro de src/.
//
// Casos críticos cubiertos:
//   - limpiarRut: extracción de dígitos + K, mayúsculas
//   - validarRut: dígito verificador correcto + edge cases
//   - posiblesFormatosRut: los 4 formatos en que el RUT puede vivir
//     en BD (CRÍTICO para login del cliente — si esto falla, los
//     RUTs guardados como "13.472.479-K" no matchean al lookup que
//     viene como "13472479-K" del frontend).

const { limpiarRut, validarRut, posiblesFormatosRut } = require('../../api/_lib/rut');

describe('limpiarRut', () => {
  test('quita puntos, guiones, espacios', () => {
    expect(limpiarRut('13.472.479-K')).toBe('13472479K');
    expect(limpiarRut('13 472 479 K')).toBe('13472479K');
    expect(limpiarRut('13.472.479K')).toBe('13472479K');
  });

  test('upper-case el dígito K', () => {
    expect(limpiarRut('13472479k')).toBe('13472479K');
    expect(limpiarRut('1k')).toBe('1K');
  });

  test('null/undefined → string vacío', () => {
    expect(limpiarRut(null)).toBe('');
    expect(limpiarRut(undefined)).toBe('');
    expect(limpiarRut('')).toBe('');
  });

  test('ignora caracteres no alfanuméricos', () => {
    expect(limpiarRut('13.472.479-K@#$')).toBe('13472479K');
    expect(limpiarRut('rut: 13472479K')).toBe('13472479K');
  });

  test('solo deja dígitos y K', () => {
    // Letras distintas a K se eliminan (importante: si llega un email
    // por error, no debe interpretarse como RUT).
    expect(limpiarRut('abc123def456K')).toBe('123456K');
  });
});

describe('validarRut — RUTs válidos', () => {
  test.each([
    ['13.472.479-K', '8 dígitos con K'],
    ['11.111.111-1', '8 dígitos repetidos'],
    ['99.999.999-9', '8 nueves'],
    ['1-9',          'RUT mínimo de 1 dígito'],
    ['12345678-5',   'RUT sin formateo, dígito calc'],
  ])('%s (%s) → válido', (rut) => {
    expect(validarRut(rut)).toBe(true);
  });

  test('acepta dígito verificador en minúscula', () => {
    expect(validarRut('13472479k')).toBe(true);
  });
});

describe('validarRut — RUTs inválidos', () => {
  test('dígito verificador equivocado', () => {
    expect(validarRut('13.472.479-1')).toBe(false);
    expect(validarRut('13.472.479-2')).toBe(false);
  });

  test('cuerpo con letras no es válido', () => {
    expect(validarRut('1234567A-K')).toBe(false);
    expect(validarRut('AB-K')).toBe(false);
  });

  test('cadenas vacías o nulas', () => {
    expect(validarRut('')).toBe(false);
    expect(validarRut(null)).toBe(false);
    expect(validarRut(undefined)).toBe(false);
  });

  test('RUT muy corto (menos de 2 chars limpios)', () => {
    expect(validarRut('1')).toBe(false);
    expect(validarRut('K')).toBe(false);
  });
});

describe('posiblesFormatosRut', () => {
  // CRÍTICO: el login del cliente busca por `IN (formatos)` para tolerar
  // que el RUT esté guardado en cualquiera de los 4 estilos. Si esta
  // función rompe, login se rompe.
  test('devuelve los 4 formatos esperados', () => {
    const formatos = posiblesFormatosRut('13.472.479-K');
    expect(formatos).toContain('13472479K');         // crudo
    expect(formatos).toContain('13472479-K');        // con guión
    expect(formatos).toContain('13.472.479-K');     // con puntos y guión
    expect(formatos).toContain('13.472.479K');      // con puntos sin guión
    expect(formatos).toHaveLength(4);
  });

  test('tolera entrada en cualquier formato', () => {
    // Da igual cómo entre, siempre devuelve los 4 formatos canónicos.
    expect(posiblesFormatosRut('13472479K').sort()).toEqual(
      posiblesFormatosRut('13.472.479-K').sort()
    );
    expect(posiblesFormatosRut('13.472.479-k').sort()).toEqual(
      posiblesFormatosRut('13472479-K').sort()
    );
  });

  test('RUT muy corto devuelve un solo formato sin reventar', () => {
    expect(posiblesFormatosRut('1')).toEqual(['1']);
    expect(posiblesFormatosRut('')).toEqual(['']);
  });

  test('RUT de 7 dígitos sigue dando 4 formatos coherentes', () => {
    // Para RUTs antiguos (xxxxxxx-K) la separación con puntos sigue funcionando.
    const formatos = posiblesFormatosRut('9876543-2');
    expect(formatos).toContain('98765432');         // crudo
    expect(formatos).toContain('9876543-2');        // con guión
    expect(formatos).toContain('9.876.543-2');      // con puntos y guión
    expect(formatos).toHaveLength(4);
  });
});

describe('integración limpiarRut → validarRut → posiblesFormatosRut', () => {
  test('un RUT válido sobrevive el ciclo completo', () => {
    const original = '13.472.479-K';
    const limpio   = limpiarRut(original);
    expect(validarRut(limpio)).toBe(true);
    expect(validarRut(original)).toBe(true);
    const formatos = posiblesFormatosRut(original);
    formatos.forEach(f => {
      // Cada formato producido es a su vez válido (son representaciones
      // del mismo RUT).
      expect(validarRut(f)).toBe(true);
    });
  });
});
