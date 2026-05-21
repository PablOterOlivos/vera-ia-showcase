// Tests del helper de capitalización de nombres.
// Funciona on-the-fly mientras el usuario tipea — si se rompe, los
// admins ven raros los nombres que cargan en /admin → Trabajadores.

import { capitalizarNombre } from './nombre';

describe('capitalizarNombre', () => {
  test('capitaliza la primera letra de cada palabra', () => {
    expect(capitalizarNombre('juan pérez gonzález')).toBe('Juan Pérez González');
    expect(capitalizarNombre('maría soto')).toBe('María Soto');
  });

  test('pasa a minúscula el resto de cada palabra', () => {
    expect(capitalizarNombre('JUAN PEREZ')).toBe('Juan Perez');
    expect(capitalizarNombre('joSÉ luis')).toBe('José Luis');
  });

  test('preserva tildes y ñ', () => {
    expect(capitalizarNombre('iñaki muñoz')).toBe('Iñaki Muñoz');
    expect(capitalizarNombre('ÁNGELA AVILÉS')).toBe('Ángela Avilés');
  });

  test('capitaliza después de guion (apellidos compuestos)', () => {
    expect(capitalizarNombre('san martín-lópez')).toBe('San Martín-López');
    expect(capitalizarNombre('rodríguez-pérez')).toBe('Rodríguez-Pérez');
  });

  test('preserva espacios al inicio/final/medio', () => {
    expect(capitalizarNombre('  juan  ')).toBe('  Juan  ');
    expect(capitalizarNombre('juan  pérez')).toBe('Juan  Pérez'); // doble espacio
  });

  test('string vacío o null devuelve string vacío', () => {
    expect(capitalizarNombre('')).toBe('');
    expect(capitalizarNombre(null)).toBe('');
    expect(capitalizarNombre(undefined)).toBe('');
  });

  test('un solo carácter se mayusculiza', () => {
    expect(capitalizarNombre('a')).toBe('A');
    expect(capitalizarNombre('ñ')).toBe('Ñ');
  });

  test('número (cualquier cosa stringifyable)', () => {
    expect(capitalizarNombre(42)).toBe('42');
  });

  test('NO maneja preposiciones especiales (de, la, von) — comportamiento documentado', () => {
    // Coherente con formularios bancarios chilenos: "De La Cruz" no
    // "de la Cruz". Si se quiere refinar, se pasa blacklist.
    expect(capitalizarNombre('juan de la cruz')).toBe('Juan De La Cruz');
    expect(capitalizarNombre('maría del pilar soto')).toBe('María Del Pilar Soto');
  });

  test('idempotencia: aplicar dos veces da el mismo resultado', () => {
    const original = 'JOSE LUIS PÉREZ';
    const una = capitalizarNombre(original);
    const dos = capitalizarNombre(una);
    expect(dos).toBe(una);
  });

  test('caracteres no-letra entre palabras se preservan', () => {
    expect(capitalizarNombre("d'artagnan")).toBe("D'artagnan"); // apóstrofe NO es separador
    // "d'artagnan" → d se mayusculiza, comilla queda igual, artagnan queda lower
  });
});
