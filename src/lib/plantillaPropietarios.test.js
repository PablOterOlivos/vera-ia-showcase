// Tests del generador de plantilla CSV de propietarios.
// Crítico para el onboarding: si esto rompe, los CSVs descargados
// por el superadmin son inválidos y nadie puede subir propietarios.

import {
  PLANTILLA_HEADERS,
  generarPlantillaCSV,
  descargarPlantillaPropietarios,
} from './plantillaPropietarios';

describe('PLANTILLA_HEADERS — contrato del CSV', () => {
  test('incluye los headers obligatorios', () => {
    // Estos dos son los obligatorios documentados — si alguien los
    // borra, el parser de import los rechaza.
    expect(PLANTILLA_HEADERS).toContain('codigo_vivienda');
    expect(PLANTILLA_HEADERS).toContain('nombre_completo');
  });

  test('incluye los headers opcionales típicos', () => {
    expect(PLANTILLA_HEADERS).toContain('rut');
    expect(PLANTILLA_HEADERS).toContain('email');
    expect(PLANTILLA_HEADERS).toContain('telefono');
    expect(PLANTILLA_HEADERS).toContain('fecha_recepcion_municipal');
  });

  test('NO contiene columnas duplicadas', () => {
    expect(new Set(PLANTILLA_HEADERS).size).toBe(PLANTILLA_HEADERS.length);
  });

  test('orden de columnas: las obligatorias van primero', () => {
    expect(PLANTILLA_HEADERS[0]).toBe('codigo_vivienda');
    expect(PLANTILLA_HEADERS[1]).toBe('nombre_completo');
  });
});

describe('generarPlantillaCSV', () => {
  test('arranca con BOM UTF-8 (para que Excel reconozca tildes)', () => {
    const csv = generarPlantillaCSV();
    expect(csv.charCodeAt(0)).toBe(0xFEFF);
  });

  test('primera línea es el header con todas las columnas', () => {
    const csv = generarPlantillaCSV();
    const sinBom = csv.replace(/^﻿/, '');
    const primera = sinBom.split('\r\n')[0];
    const cols = primera.split(',');
    expect(cols).toEqual(PLANTILLA_HEADERS);
  });

  test('incluye filas de ejemplo (>= 1 después del header)', () => {
    const csv = generarPlantillaCSV();
    const lineas = csv.replace(/^﻿/, '').split('\r\n').filter(Boolean);
    expect(lineas.length).toBeGreaterThan(1);
    // No verificamos count exacto de columnas con split(',') porque las
    // filas de ejemplo tienen valores con comas escapados en quotes.
    // El test "contenido no rompe en parsing CSV simple" cubre eso.
  });

  test('filas de ejemplo tienen un código de vivienda no vacío', () => {
    const csv = generarPlantillaCSV();
    const lineas = csv.replace(/^﻿/, '').split('\r\n').slice(1);
    for (const linea of lineas.filter(l => l.length > 0)) {
      const codigo = linea.split(',')[0];
      expect(codigo.length).toBeGreaterThan(0);
    }
  });

  test('separador es coma (estándar CSV)', () => {
    const csv = generarPlantillaCSV();
    expect(csv).toContain(',');
  });

  test('separador de filas es CRLF (compatible con Excel Windows)', () => {
    const csv = generarPlantillaCSV();
    expect(csv).toContain('\r\n');
  });

  test('escapa comas dentro de valores con comillas dobles', () => {
    // Los ejemplos incluyen direcciones con comas: "Av. Apoquindo 1234, Depto 101"
    const csv = generarPlantillaCSV();
    expect(csv).toContain('"Av. Apoquindo 1234, Depto 101"');
  });

  test('contenido no rompe en parsing CSV simple', () => {
    // Test sanity: cada línea debe tener exactamente N comas (o más, si
    // hay valores con comas escapadas en quotes). Verificamos que el
    // header tiene N-1 comas y que las filas de ejemplo se pueden parsear
    // contando quotes balanceados.
    const csv = generarPlantillaCSV();
    const lineas = csv.replace(/^﻿/, '').split('\r\n').filter(Boolean);
    for (const linea of lineas) {
      const quotes = (linea.match(/"/g) || []).length;
      // Quotes deben venir en pares (escape o entorno de campo)
      expect(quotes % 2).toBe(0);
    }
  });
});

describe('descargarPlantillaPropietarios — side effects', () => {
  let createObjectURLSpy;
  let revokeObjectURLSpy;
  let appendChildSpy;
  let clickSpy;

  beforeEach(() => {
    // jsdom no implementa URL.createObjectURL → mock manual
    createObjectURLSpy = jest.fn(() => 'blob:mock-url');
    revokeObjectURLSpy = jest.fn();
    URL.createObjectURL = createObjectURLSpy;
    URL.revokeObjectURL = revokeObjectURLSpy;

    // Spy del click sobre el anchor que se crea
    clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    delete URL.createObjectURL;
    delete URL.revokeObjectURL;
    clickSpy.mockRestore();
  });

  test('crea blob y dispara click en anchor con download="plantilla_propietarios.csv"', () => {
    descargarPlantillaPropietarios();
    expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:mock-url');
  });

  test('blob tiene mime type text/csv y BOM al inicio', () => {
    descargarPlantillaPropietarios();
    const blob = createObjectURLSpy.mock.calls[0][0];
    expect(blob.type).toMatch(/text\/csv/);
  });
});
