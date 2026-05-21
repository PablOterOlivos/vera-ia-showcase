// Tests del evaluador de fortaleza de contraseña.
// Crítico para el onboarding: si el evaluador miente, los usuarios
// configuran passwords débiles que sienten "fuertes".

import { evaluarPassword, SCORE_MINIMO } from './passwordStrength';

describe('evaluarPassword — score y label', () => {
  test('contraseña vacía devuelve estado neutro', () => {
    const r = evaluarPassword('');
    expect(r.score).toBe(-1);
    expect(r.label).toBe('');
    expect(r.pct).toBe(0);
    expect(r.sugerencias).toEqual([]);
  });

  test('contraseña muy débil → score 0', () => {
    const r = evaluarPassword('a');
    expect(r.score).toBe(0);
    expect(r.label).toBe('Muy débil');
    expect(r.pct).toBe(8);
  });

  test('contraseña aceptable (8+ chars, mayus+minus+num, sin patrones obvios) → score >= 2', () => {
    // Evitamos patterns: no empieza con 'abc'/'123'/'qwer', sin secuencia 1234.
    const r = evaluarPassword('Mz9pK4vT');
    expect(r.score).toBeGreaterThanOrEqual(2);
    expect(['Aceptable', 'Buena']).toContain(r.label);
  });

  test('contraseña fuerte (12+ chars, todo)', () => {
    const r = evaluarPassword('Mi-Pass!Word2024');
    expect(r.score).toBeGreaterThanOrEqual(4);
    expect(['Fuerte', 'Muy fuerte']).toContain(r.label);
  });

  test('contraseña muy fuerte (16+ chars, todo)', () => {
    const r = evaluarPassword('Larga-Y-Compleja!2024@Secure');
    expect(r.score).toBe(5);
    expect(r.label).toBe('Muy fuerte');
    expect(r.pct).toBe(100);
  });

  test('null/undefined no rompen', () => {
    expect(evaluarPassword(null).label).toBe('');
    expect(evaluarPassword(undefined).label).toBe('');
  });

  test('número o boolean se stringifican antes de evaluar', () => {
    expect(() => evaluarPassword(12345678)).not.toThrow();
    expect(() => evaluarPassword(true)).not.toThrow();
  });
});

describe('evaluarPassword — penalización por patrones predecibles', () => {
  test('"password" common pattern → penalty', () => {
    const r1 = evaluarPassword('Aabcd!1Ezz');     // ~score 4
    const r2 = evaluarPassword('password123!Ez'); // empieza con "password"
    expect(r2.score).toBeLessThanOrEqual(r1.score);
  });

  test('"123" al inicio → penalty', () => {
    const r1 = evaluarPassword('Xy!Az9bcde'); // sin pattern
    const r2 = evaluarPassword('123!AzXy9b'); // empieza con 123
    expect(r2.score).toBeLessThan(r1.score);
  });

  test('"qwer" al inicio → penalty (teclado)', () => {
    const r = evaluarPassword('qwerty1234');
    expect(r.score).toBeLessThanOrEqual(2);
  });

  test('secuencia numérica 1234 / 4567 → penalty', () => {
    const r1 = evaluarPassword('Abc!Xy@9z');     // sin secuencia
    const r2 = evaluarPassword('Abc!1234@z');    // con secuencia
    expect(r2.score).toBeLessThan(r1.score);
  });

  test('contraseña repetitiva (poca variedad) → penalty', () => {
    const r = evaluarPassword('aaaaaaaa');  // 8 chars pero todos iguales
    expect(r.score).toBeLessThanOrEqual(1);
  });

  test('"vera" + año → penalty (predecible internamente)', () => {
    const r = evaluarPassword('vera2026');
    expect(r.score).toBeLessThanOrEqual(2);
  });
});

describe('evaluarPassword — sugerencias', () => {
  test('contraseña corta sugiere longitud', () => {
    const r = evaluarPassword('Ab1!');
    expect(r.sugerencias.some(s => s.includes('8 caracteres'))).toBe(true);
  });

  test('falta mayúsculas o minúsculas', () => {
    const r = evaluarPassword('todalowercase123!');
    expect(r.sugerencias.some(s => /mayúsculas|may[uú]s/i.test(s))).toBe(true);
  });

  test('falta número', () => {
    const r = evaluarPassword('SinNumeroPero!');
    expect(r.sugerencias.some(s => /n[uú]mero/i.test(s))).toBe(true);
  });

  test('falta símbolo', () => {
    const r = evaluarPassword('SinSimbolo123');
    expect(r.sugerencias.some(s => /s[ií]mbolo/i.test(s))).toBe(true);
  });

  test('máximo 3 sugerencias (no abruma al usuario)', () => {
    const r = evaluarPassword('a'); // todo lo malo
    expect(r.sugerencias.length).toBeLessThanOrEqual(3);
  });
});

describe('evaluarPassword — campos consistentes con NIVELES', () => {
  test('todos los scores tienen color y pct válidos', () => {
    for (let i = 0; i <= 5; i++) {
      // Construir una password que tienda a ese score
      const pwd = 'Aa1!' + 'x'.repeat(i * 3);
      const r = evaluarPassword(pwd);
      expect(r.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(r.pct).toBeGreaterThanOrEqual(0);
      expect(r.pct).toBeLessThanOrEqual(100);
    }
  });

  test('SCORE_MINIMO está dentro del rango 1..5', () => {
    expect(SCORE_MINIMO).toBeGreaterThanOrEqual(1);
    expect(SCORE_MINIMO).toBeLessThanOrEqual(5);
  });
});
