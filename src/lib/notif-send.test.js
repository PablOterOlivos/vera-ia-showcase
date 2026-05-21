// Tests del dispatcher de notificaciones (api/_lib/notif-send.js).
// Cobertura:
//   - applyVars: sustitución de placeholders en plantillas
//   - sendNotif: validaciones de input + branches de skipped/fallo

// Mockeamos web-push antes de require el módulo bajo test, porque su
// init lee VAPID keys del env y queremos evitarlo.
jest.mock('web-push', () => ({
  setVapidDetails: jest.fn(),
  sendNotification: jest.fn(),
}));

describe('applyVars — sustitución de placeholders', () => {
  let applyVars;
  beforeAll(() => {
    ({ applyVars } = require('../../api/_lib/notif-send'));
  });

  test('reemplaza un placeholder simple', () => {
    expect(applyVars('Hola {nombre}', { nombre: 'Pablo' })).toBe('Hola Pablo');
  });

  test('reemplaza varios placeholders', () => {
    const result = applyVars(
      'Hola {nombre}, tu caso {folio} está {estado}',
      { nombre: 'Ana', folio: 'CAS-123', estado: 'aprobado' }
    );
    expect(result).toBe('Hola Ana, tu caso CAS-123 está aprobado');
  });

  test('placeholder no provisto se reemplaza por string vacío', () => {
    // El comentario en el código dice: "Si la variable no está en vars,
    // deja el placeholder vacío (no muestra [var] como en el preview)".
    expect(applyVars('Hola {nombre}', {})).toBe('Hola ');
    expect(applyVars('{a} - {b}', { a: 'X' })).toBe('X - ');
  });

  test('mismo placeholder repetido funciona', () => {
    expect(applyVars('{x} y otra vez {x}', { x: 'algo' })).toBe('algo y otra vez algo');
  });

  test('null/undefined en value → string vacío (no "null"/"undefined")', () => {
    expect(applyVars('Valor: {v}', { v: null })).toBe('Valor: ');
    expect(applyVars('Valor: {v}', { v: undefined })).toBe('Valor: ');
  });

  test('número y boolean se convierten a string', () => {
    expect(applyVars('Plazo {n} días', { n: 30 })).toBe('Plazo 30 días');
    expect(applyVars('Activo: {b}', { b: true })).toBe('Activo: true');
    expect(applyVars('Cero: {n}', { n: 0 })).toBe('Cero: 0');
  });

  test('texto sin placeholders se devuelve tal cual', () => {
    expect(applyVars('Texto plano', { x: 'y' })).toBe('Texto plano');
  });

  test('texto vacío o null devuelve string vacío', () => {
    expect(applyVars('', { x: 'y' })).toBe('');
    expect(applyVars(null, { x: 'y' })).toBe('');
    expect(applyVars(undefined, { x: 'y' })).toBe('');
  });

  test('placeholders con guión bajo o números', () => {
    expect(applyVars('{nombre_cliente}', { nombre_cliente: 'Ana' })).toBe('Ana');
    expect(applyVars('{var123}', { var123: 'v' })).toBe('v');
  });

  test('caracteres no-word en clave NO matchean placeholder', () => {
    // {nombre-completo} con guión NO es \w, queda literal
    expect(applyVars('{nombre-completo}', { 'nombre-completo': 'X' })).toBe('{nombre-completo}');
  });

  test('NO inyecta HTML — los valores se devuelven raw', () => {
    // applyVars no escapa; eso lo hace renderCuerpo. Pero queremos
    // documentar el contrato: applyVars devuelve el value SIN escapar.
    expect(applyVars('msg: {x}', { x: '<script>alert(1)</script>' }))
      .toBe('msg: <script>alert(1)</script>');
  });
});

describe('sendNotif — validaciones de input (early returns)', () => {
  // Estos tests no requieren mock de Supabase porque sendNotif valida
  // los inputs ANTES de tocar la BD.
  let sendNotif;

  beforeAll(() => {
    process.env.RESEND_API_KEY = 'fake-key';
    process.env.RESEND_FROM = 'Test <test@example.com>';
    jest.resetModules();
    jest.doMock('web-push', () => ({
      setVapidDetails: jest.fn(),
      sendNotification: jest.fn(),
    }));
    ({ sendNotif } = require('../../api/_lib/notif-send'));
  });

  // adminClient mock que rompe si lo llamamos — los tests aquí NO deben
  // llegar a ejecutar BD porque la validación corta antes.
  const adminClientThatShouldNotBeCalled = {
    from: () => { throw new Error('adminClient should not be reached in this test'); },
  };

  test('skip si falta inmobiliaria_id', async () => {
    const r = await sendNotif(adminClientThatShouldNotBeCalled, {
      tipo_key: 'recordatorio_mantencion',
      destinatario_email: 'x@y.com',
    });
    expect(r.ok).toBe(false);
    expect(r.estado).toBe('skipped');
    expect(r.razon).toMatch(/inmobiliaria/);
  });

  test('skip si falta tipo_key', async () => {
    const r = await sendNotif(adminClientThatShouldNotBeCalled, {
      inmobiliaria_id: 'inm-1',
      destinatario_email: 'x@y.com',
    });
    expect(r.ok).toBe(false);
    expect(r.estado).toBe('skipped');
    expect(r.razon).toMatch(/tipo_key/);
  });

  test('skip si tipo_key no existe en el catálogo', async () => {
    const r = await sendNotif(adminClientThatShouldNotBeCalled, {
      inmobiliaria_id: 'inm-1',
      tipo_key: 'tipo_inexistente_xyz',
      destinatario_email: 'x@y.com',
    });
    expect(r.ok).toBe(false);
    expect(r.estado).toBe('skipped');
    expect(r.razon).toMatch(/desconocido/);
  });

  test('skip si falta destinatario_email', async () => {
    const r = await sendNotif(adminClientThatShouldNotBeCalled, {
      inmobiliaria_id: 'inm-1',
      tipo_key: 'recordatorio_mantencion',
    });
    expect(r.ok).toBe(false);
    expect(r.estado).toBe('skipped');
    expect(r.razon).toMatch(/email/);
  });

  test('opts vacío devuelve skipped sin reventar', async () => {
    const r = await sendNotif(adminClientThatShouldNotBeCalled, {});
    expect(r.ok).toBe(false);
    expect(r.estado).toBe('skipped');
  });

  test('null/undefined opts no rompen', async () => {
    const r = await sendNotif(adminClientThatShouldNotBeCalled, null);
    expect(r.ok).toBe(false);
    expect(r.estado).toBe('skipped');
  });
});

describe('sendNotif — branch del cliente con opt-out', () => {
  // Para este test necesitamos un mock de Supabase que devuelva un
  // cliente con notif_prefs que opt-out de TODOS los canales.
  let sendNotif;

  beforeAll(() => {
    process.env.RESEND_API_KEY = 'fake-key';
    process.env.RESEND_FROM = 'Test <test@example.com>';
    jest.resetModules();
    jest.doMock('web-push', () => ({
      setVapidDetails: jest.fn(),
      sendNotification: jest.fn(),
    }));
    ({ sendNotif } = require('../../api/_lib/notif-send'));
  });

  function buildAdminClient(handlers) {
    // Simula la API chainable de Supabase. handlers es un map de
    // tabla → función que devuelve la respuesta del query.
    return {
      from: (tabla) => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve(handlers[tabla] ? handlers[tabla]() : { data: null }),
            }),
            maybeSingle: () => Promise.resolve(handlers[tabla] ? handlers[tabla]() : { data: null }),
          }),
        }),
        insert: () => Promise.resolve({ error: null }),
      }),
    };
  }

  test('cliente con opt-out total devuelve skipped', async () => {
    const adminClient = buildAdminClient({
      // notif_config: tipo activo
      notif_config: () => ({ data: {
        activo: true,
        canales: { email: true, inapp: true, push: true },
        plantilla_asunto: null,
        plantilla_cuerpo: null,
      }}),
      // clientes: con todas las prefs en false (opt-out total)
      clientes: () => ({ data: {
        id: 'cli-1',
        notif_prefs: {
          recordatorio_mantencion: { email: false, inapp: false, push: false },
        },
      }}),
      // inmobiliarias: branding
      inmobiliarias: () => ({ data: { nombre_empresa: 'TestInm', config: {} }}),
    });

    const r = await sendNotif(adminClient, {
      inmobiliaria_id: 'inm-1',
      tipo_key: 'recordatorio_mantencion',
      destinatario_email: 'cliente@example.com',
      vars: {},
    });

    expect(r.ok).toBe(false);
    expect(r.estado).toBe('skipped');
    expect(r.razon).toMatch(/opt-out/);
  });

  test('config con activo=false skipea', async () => {
    const adminClient = buildAdminClient({
      notif_config: () => ({ data: {
        activo: false, // pausado por admin
        canales: { email: true },
      }}),
    });

    const r = await sendNotif(adminClient, {
      inmobiliaria_id: 'inm-1',
      tipo_key: 'recordatorio_mantencion',
      destinatario_email: 'cliente@example.com',
      vars: {},
    });

    expect(r.ok).toBe(false);
    expect(r.estado).toBe('skipped');
    expect(r.razon).toMatch(/pausado/);
  });
});
