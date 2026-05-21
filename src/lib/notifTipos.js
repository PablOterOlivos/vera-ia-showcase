// ──────────────────────────────────────────────────────────────────────────
// Catálogo de tipos de notificación.
//
// Cada tipo define audiencia (a quién va), canales por defecto, las
// variables que el cuerpo puede usar, y plantillas default (asunto +
// cuerpo en markdown). Los admins de cada inmobiliaria pueden override
// activo/canales/destinatarios/plantilla en notif_config.
//
// Sprint 13.12 / B3.1.
// ──────────────────────────────────────────────────────────────────────────

export const AUDIENCIAS = {
  cliente:    'Propietario (cliente final)',
  supervisor: 'Supervisor del caso',
  maestro:    'Maestro asignado',
  admin:      'Admin de la inmobiliaria',
  gerencia:   'Gerencia',
};

export const CANALES = {
  email:    'Email',
  inapp:    'Notificación en la app',
  sms:      'SMS (próximamente)',
  whatsapp: 'WhatsApp (próximamente)',
};

export const NOTIF_TIPOS = [
  {
    key:        'recordatorio_mantencion',
    nombre:     'Recordatorio de mantención',
    descripcion:'Email diario al propietario cuando le toca una mantención del manual CCHC (Sprint 9). El cron corre todos los días a las 9 AM Chile.',
    audiencia_default:  ['cliente'],
    canales_default:    { email: true, inapp: true },
    frecuencia_default: 'diario',
    icono:      '🔔',
    variables: [
      { key: 'nombre_cliente',  desc: 'Nombre completo del propietario' },
      { key: 'codigo_vivienda', desc: 'Código de la vivienda (LA-001, etc.)' },
      { key: 'mantencion',      desc: 'Nombre de la mantención que toca' },
      { key: 'fecha_proxima',   desc: 'Fecha en que se debería hacer' },
      { key: 'manual_url',      desc: 'Link al manual CCHC del propietario' },
    ],
    plantilla_asunto_default: 'Vera te recuerda: {mantencion} en tu vivienda',
    plantilla_cuerpo_default:
`Hola {nombre_cliente},

**Vera revisó tu calendario de mantenciones** y detectó que esta semana corresponde realizar **{mantencion}** en tu vivienda **{codigo_vivienda}**.

**Fecha sugerida:** {fecha_proxima}

Mantener al día las mantenciones preventivas:
- Alarga la vida útil de tu vivienda.
- Mantiene válidas tus garantías legales según la Cámara Chilena de la Construcción.
- Te ayuda a evitar reparaciones mayores y costosas.

Vera tiene el procedimiento paso a paso en tu manual CCHC: {manual_url}

Si ya la hiciste, puedes marcarla como completada desde el portal y subir las fotos para que Vera valide el trabajo.

— Equipo Vera`,
  },
  {
    key:        'invitacion_ejecutivo',
    nombre:     'Invitación a ejecutivo nuevo',
    descripcion:'Email al trabajador (admin/supervisor/maestro/gerencia) cuando el admin crea su cuenta en Vera. Incluye magic link de un solo uso para activar la cuenta.',
    audiencia_default:  ['admin'],  // los 4 roles ejecutivos
    canales_default:    { email: true, inapp: false },
    frecuencia_default: 'instantaneo',
    icono:      '✉️',
    variables: [
      { key: 'nombre',              desc: 'Nombre del nuevo ejecutivo' },
      { key: 'nombre_admin',        desc: 'Nombre del admin que invita' },
      { key: 'nombre_inmobiliaria', desc: 'Razón social de la inmobiliaria' },
      { key: 'rol',                 desc: 'Rol asignado (admin/supervisor/maestro/gerencia)' },
      { key: 'magic_link',          desc: 'Enlace mágico para activar la cuenta (60 min)' },
    ],
    plantilla_asunto_default: 'Tu acceso a Vera - {nombre_inmobiliaria}',
    plantilla_cuerpo_default:
`Hola {nombre},

{nombre_admin} te creó una cuenta en Vera para {nombre_inmobiliaria} como {rol}.

Para activarla, abre este enlace en los próximos 60 minutos:

{magic_link}

El enlace es de un solo uso. Una vez adentro puedes configurar tu contraseña personal desde "Mi cuenta".

Si tienes dudas, responde este correo.

— Equipo Vera`,
  },
  {
    key:        'ot_emitida',
    nombre:     'OT asignada al maestro',
    descripcion:'Email + push + in-app al maestro cuando el supervisor emite una nueva Orden de Trabajo. Disparada al guardar la OT en el flujo de OTGenerator.',
    audiencia_default:  ['maestro'],
    canales_default:    { email: true, inapp: true },
    frecuencia_default: 'instantaneo',
    icono:      '🛠️',
    variables: [
      { key: 'nombre_maestro',     desc: 'Nombre del maestro asignado' },
      { key: 'ot_numero',          desc: 'Número de OT (ej: OT-AND-2026-0001)' },
      { key: 'codigo_vivienda',    desc: 'Código de la vivienda donde ejecuta' },
      { key: 'proyecto_edificio',  desc: 'Edificio o proyecto' },
      { key: 'procedimiento',      desc: 'Procedimiento a ejecutar' },
      { key: 'materiales',         desc: 'Lista de materiales requeridos' },
      { key: 'plazo_dias',         desc: 'Plazo estimado en días' },
      { key: 'nombre_supervisor',  desc: 'Supervisor responsable del caso' },
    ],
    plantilla_asunto_default: 'Nueva OT asignada · {ot_numero}',
    plantilla_cuerpo_default:
`Hola {nombre_maestro},

Vera te asignó una nueva Orden de Trabajo.

**OT:** {ot_numero}
**Vivienda:** {codigo_vivienda} · {proyecto_edificio}
**Procedimiento:** {procedimiento}
**Plazo estimado:** {plazo_dias} día(s)
**Supervisor a cargo:** {nombre_supervisor}

**Materiales:** {materiales}

Ingresa a tu portal en /maestro para ver el detalle e iniciar la ejecución.

— Equipo Vera`,
  },
  {
    key:        'cotizacion_aprobada',
    nombre:     'Cotización aprobada',
    descripcion:'Email al supervisor cuando el admin aprueba la cotización de uno de sus casos. Disparada al cambio de estado en el módulo Cotizaciones.',
    audiencia_default:  ['supervisor'],
    canales_default:    { email: true, inapp: true },
    frecuencia_default: 'instantaneo',
    icono:      '✅',
    variables: [
      { key: 'nombre_supervisor', desc: 'Nombre del supervisor del caso' },
      { key: 'folio',             desc: 'Folio del caso (PV-XXXX)' },
      { key: 'partida',           desc: 'Partida del caso' },
      { key: 'monto',             desc: 'Monto aprobado en CLP' },
      { key: 'observaciones',     desc: 'Observaciones del admin (si las hubo)' },
    ],
    plantilla_asunto_default: 'Cotización aprobada · {folio}',
    plantilla_cuerpo_default:
`Hola {nombre_supervisor},

La cotización del caso **{folio}** ({partida}) fue aprobada por **{monto}**.

{observaciones}

Ya puedes generar la OT y asignar al maestro.

— Vera.ia`,
  },
  {
    key:        'cotizacion_rechazada',
    nombre:     'Cotización rechazada',
    descripcion:'Email al supervisor cuando el admin rechaza la cotización. Pide ajuste o nueva cotización.',
    audiencia_default:  ['supervisor'],
    canales_default:    { email: true, inapp: true },
    frecuencia_default: 'instantaneo',
    icono:      '❌',
    variables: [
      { key: 'nombre_supervisor', desc: 'Nombre del supervisor del caso' },
      { key: 'folio',             desc: 'Folio del caso' },
      { key: 'partida',           desc: 'Partida del caso' },
      { key: 'observaciones',     desc: 'Observaciones del admin (motivo del rechazo)' },
    ],
    plantilla_asunto_default: 'Cotización rechazada · {folio} — necesita ajuste',
    plantilla_cuerpo_default:
`Hola {nombre_supervisor},

El admin rechazó la cotización del caso **{folio}** ({partida}).

**Motivo:** {observaciones}

Por favor revisa los puntos indicados y envía una nueva cotización.

— Vera.ia`,
  },
  {
    key:        'qc_rechazado',
    nombre:     'QC rechazado',
    descripcion:'Email al maestro cuando el supervisor rechaza el control de calidad. El maestro debe corregir y re-someter.',
    audiencia_default:  ['maestro'],
    canales_default:    { email: true, inapp: true },
    frecuencia_default: 'instantaneo',
    icono:      '🔧',
    variables: [
      { key: 'nombre_maestro', desc: 'Nombre del maestro' },
      { key: 'folio',          desc: 'Folio del caso' },
      { key: 'observaciones',  desc: 'Observaciones del supervisor' },
    ],
    plantilla_asunto_default: 'QC rechazado · {folio} — necesita corrección',
    plantilla_cuerpo_default:
`Hola {nombre_maestro},

El supervisor rechazó el control de calidad del caso **{folio}**.

**Observaciones:** {observaciones}

Corrige los puntos indicados y vuelve a reportar término cuando esté listo.

— Vera.ia`,
  },
  {
    key:        'caso_critico_nuevo',
    nombre:     'Caso crítico nuevo',
    descripcion:'Alerta a admin y gerencia cuando entra un caso con prioridad Crítica. Requiere atención inmediata.',
    audiencia_default:  ['admin', 'gerencia'],
    canales_default:    { email: true, inapp: true },
    frecuencia_default: 'instantaneo',
    icono:      '🚨',
    variables: [
      { key: 'folio',             desc: 'Folio del caso' },
      { key: 'partida',           desc: 'Partida' },
      { key: 'descripcion',       desc: 'Descripción del problema' },
      { key: 'codigo_vivienda',   desc: 'Código de la vivienda' },
      { key: 'nombre_propietario',desc: 'Nombre del propietario' },
    ],
    plantilla_asunto_default: '🚨 Caso CRÍTICO · {folio} · {partida}',
    plantilla_cuerpo_default:
`Entró un caso **CRÍTICO** que requiere atención inmediata:

- **Folio:** {folio}
- **Partida:** {partida}
- **Vivienda:** {codigo_vivienda}
- **Propietario:** {nombre_propietario}

**Reportado:** {descripcion}

Asigná un supervisor y agendá visita en las próximas 24 horas.

— Vera.ia`,
  },
  {
    key:        'visita_programada',
    nombre:     'Visita programada al cliente',
    descripcion:'Confirmación al propietario cuando el supervisor agenda la visita técnica.',
    audiencia_default:  ['cliente'],
    canales_default:    { email: true, inapp: false },
    frecuencia_default: 'instantaneo',
    icono:      '📅',
    variables: [
      { key: 'nombre_cliente',  desc: 'Nombre del propietario' },
      { key: 'fecha_visita',    desc: 'Fecha y hora agendada' },
      { key: 'nombre_supervisor', desc: 'Nombre del supervisor que va' },
      { key: 'folio',           desc: 'Folio del caso' },
    ],
    plantilla_asunto_default: 'Visita técnica agendada · {fecha_visita}',
    plantilla_cuerpo_default:
`Hola {nombre_cliente},

Te confirmamos la visita técnica para el caso **{folio}**.

- **Fecha:** {fecha_visita}
- **A cargo de:** {nombre_supervisor}

Si necesitas reagendar, puedes hacerlo desde tu portal en ia-vera.com/cliente.

— Vera.ia`,
  },
  // ── Sprint 15.4 — Saludo introductorio (construye reputación de inbox) ──
  {
    key:        'saludo_bienvenida',
    nombre:     'Saludo introductorio',
    descripcion:'Email simple en texto plano (sin links, sin emojis) para el primer contacto con un cliente nuevo. Mandar ANTES del email con materiales para que los filtros de spam construyan reputación con el remitente. Sprint 15.4.',
    audiencia_default:  ['admin'],
    canales_default:    { email: true, inapp: false },
    frecuencia_default: 'instantaneo',
    icono:      '👋',
    variables: [
      { key: 'destinatario_nombre',  desc: 'Nombre del admin/representante' },
      { key: 'nombre_inmobiliaria',  desc: 'Razón social del cliente' },
      { key: 'mensaje_personal',     desc: 'Texto opcional escrito por el superadmin' },
    ],
    plantilla_asunto_default: 'Saludos desde Vera',
    plantilla_cuerpo_default:
`Hola {destinatario_nombre},

Te escribo porque vamos a estar trabajando juntos en el piloto de Vera para {nombre_inmobiliaria}.

{mensaje_personal}

En los próximos días te voy a mandar los documentos del piloto (DPA, manuales y plantillas). Quería primero ponerme en contacto directo para que nos conozcamos.

Cualquier consulta, respondéme directamente a este correo.

Saludos,

Pablo Otero
Vera`,
  },
  // ── Sprint 15.1 — Onboarding de cliente nuevo ────────────────────────────
  {
    key:        'materiales_onboarding',
    nombre:     'Materiales de onboarding al cliente',
    descripcion:'Email al admin de una inmobiliaria piloto/nueva con link al portal de materiales (DPA, manuales, plantillas CSV). Sprint 15.1.',
    audiencia_default:  ['admin'],
    canales_default:    { email: true, inapp: false },
    frecuencia_default: 'instantaneo',
    icono:      '📦',
    variables: [
      { key: 'destinatario_nombre',  desc: 'Nombre del admin destinatario' },
      { key: 'nombre_inmobiliaria',  desc: 'Razón social del cliente' },
      { key: 'mensaje_personal',     desc: 'Texto opcional escrito por el superadmin' },
      { key: 'portal_url',           desc: 'URL del portal con los materiales (con token único)' },
    ],
    plantilla_asunto_default: 'Documentos para arrancar con Vera',
    plantilla_cuerpo_default:
`Hola {destinatario_nombre},

Te paso los documentos para que revisemos antes del arranque del piloto en **{nombre_inmobiliaria}**.

{mensaje_personal}

👉 Ingresa aquí para empezar:

{portal_url}

**Lo primero que tienes que hacer al entrar:**

1. Haz clic en el botón naranja **"📝 Completa los datos de tu empresa"** que aparece arriba en el portal. Son 2 minutos: razón social, RUT, representante legal. Eso personaliza automáticamente el DPA y el contrato con tus datos.
2. Después puedes subir las planillas de propietarios, viviendas y ejecutivos directamente desde la plataforma (CSV o Excel).
3. Y por último, firma electrónicamente el DPA y el contrato en línea — todo queda guardado y disponible para descargar.

**En el portal también vas a encontrar:**

- DPA personalizado con tus datos (firma electrónica en línea)
- Manuales de uso por rol (admin, supervisor, maestro, gerencia, propietario)
- Plantillas para cargar las viviendas, propietarios y el equipo
- Política de notificación de brechas para tu compliance interno

Si actualizamos algún documento, lo ves al refrescar el link sin que te tenga que reenviar nada. El link vale 60 días.

Cualquier duda, respóndeme directamente a este correo.

— Pablo Otero
   Vera.ia`,
  },
  // ── Sprint 14.6 — Marketplace follow-up (emails de cotizaciones) ─────────
  {
    key:        'propuesta_nueva_cliente',
    nombre:     'Propuesta nueva al cliente',
    descripcion:'Email + in-app al propietario cuando un proveedor envía una propuesta para una solicitud de cotización suya. Sprint 14.6.',
    audiencia_default:  ['cliente'],
    canales_default:    { email: true, inapp: true },
    frecuencia_default: 'instantaneo',
    icono:      '💸',
    variables: [
      { key: 'nombre_cliente',   desc: 'Nombre del propietario' },
      { key: 'nombre_proveedor', desc: 'Razón social del proveedor que cotizó' },
      { key: 'mantencion',       desc: 'Nombre de la mantención solicitada' },
      { key: 'monto',            desc: 'Monto cotizado en CLP (formateado)' },
      { key: 'plazo_dias',       desc: 'Plazo de ejecución en días' },
      { key: 'garantia_meses',   desc: 'Meses de garantía ofrecidos' },
      { key: 'rating_proveedor', desc: 'Rating actual del proveedor (0-5)' },
    ],
    plantilla_asunto_default: 'Nueva propuesta para {mantencion} · {monto}',
    plantilla_cuerpo_default:
`Hola {nombre_cliente},

**{nombre_proveedor}** envió una propuesta para tu solicitud de **{mantencion}**.

- **Monto:** {monto}
- **Plazo:** {plazo_dias} días
- **Garantía:** {garantia_meses} meses
- **Rating del proveedor:** {rating_proveedor} / 5

Ingresa a tu portal para comparar todas las propuestas y adjudicar a la que más te convenga: ia-vera.com/cliente

— Equipo Vera`,
  },
  {
    key:        'propuesta_adjudicada_proveedor',
    nombre:     'Propuesta adjudicada al proveedor',
    descripcion:'Email al proveedor cuando el cliente le adjudica una propuesta. Incluye datos de contacto del cliente para coordinar el trabajo. Sprint 14.6.',
    audiencia_default:  [], // los proveedores no son usuarios de la inmobiliaria; audiencia interna no aplica
    canales_default:    { email: true, inapp: false },
    frecuencia_default: 'instantaneo',
    icono:      '🏆',
    variables: [
      { key: 'nombre_proveedor', desc: 'Razón social del proveedor' },
      { key: 'mantencion',       desc: 'Nombre de la mantención adjudicada' },
      { key: 'monto',            desc: 'Monto adjudicado en CLP (formateado)' },
      { key: 'plazo_dias',       desc: 'Plazo comprometido' },
      { key: 'nombre_cliente',   desc: 'Nombre del propietario que adjudicó' },
      { key: 'email_cliente',    desc: 'Email del cliente para coordinar' },
      { key: 'telefono_cliente', desc: 'Teléfono del cliente (si está)' },
      { key: 'direccion',        desc: 'Dirección donde ejecutar el trabajo' },
    ],
    plantilla_asunto_default: '🏆 Te adjudicaron · {mantencion} · {monto}',
    plantilla_cuerpo_default:
`Hola {nombre_proveedor},

**{nombre_cliente}** te adjudicó la propuesta para **{mantencion}**.

- **Monto:** {monto}
- **Plazo comprometido:** {plazo_dias} días
- **Dirección:** {direccion}

**Datos de contacto del cliente:**
- Email: {email_cliente}
- Teléfono: {telefono_cliente}

Coordina con el cliente la fecha de ejecución. Cuando termines el trabajo, el cliente te calificará desde su portal — el rating se acumula a tu reputación en Vera.

— Equipo Vera`,
  },
  // ── Sprint 15.7 — Documentos: notificaciones bidireccionales ─────────────
  {
    key:        'documento_subido_por_cliente',
    nombre:     'Cliente subió un documento',
    descripcion:'Email a Vera (superadmin) cuando un cliente sube una planilla u otro documento al portal. Disparado por trigger pg_net sobre documentos_cliente.',
    audiencia_default:  ['admin'],
    canales_default:    { email: true, inapp: false },
    frecuencia_default: 'instantaneo',
    icono:      '📤',
    variables: [
      { key: 'destinatario_nombre', desc: 'Nombre del cliente que subió' },
      { key: 'email_cliente',       desc: 'Email del cliente' },
      { key: 'nombre_inmobiliaria', desc: 'Razón social del cliente' },
      { key: 'tipo_documento',      desc: 'Tipo del documento (planilla_propietarios, etc.)' },
      { key: 'nombre_archivo',      desc: 'Nombre del archivo subido' },
      { key: 'fecha',               desc: 'Fecha y hora de la subida' },
    ],
    plantilla_asunto_default: 'Cliente subió documento · {nombre_inmobiliaria}',
    plantilla_cuerpo_default:
`Hola,

**{destinatario_nombre}** ({email_cliente}) subió un documento al portal de **{nombre_inmobiliaria}**:

- **Tipo:** {tipo_documento}
- **Archivo:** {nombre_archivo}
- **Fecha:** {fecha}

Entra al drawer del cliente desde /superadmin para revisar y verificar.

— Vera.ia`,
  },
  {
    key:        'documento_firmado_por_cliente',
    nombre:     'Cliente firmó un documento',
    descripcion:'Email a Vera cuando el cliente firma electrónicamente o sube un documento firmado a mano (DPA o contrato). Disparado por trigger pg_net sobre firmas_electronicas.',
    audiencia_default:  ['admin'],
    canales_default:    { email: true, inapp: false },
    frecuencia_default: 'instantaneo',
    icono:      '✍️',
    variables: [
      { key: 'destinatario_nombre', desc: 'Nombre del firmante' },
      { key: 'nombre_inmobiliaria', desc: 'Razón social del cliente' },
      { key: 'tipo_documento',      desc: 'dpa / contrato_piloto / contrato_servicio' },
      { key: 'metodo_firma',        desc: 'aceptación / firma electrónica / firma manual escaneada' },
      { key: 'rut_firmante',        desc: 'RUT del firmante' },
      { key: 'fecha',               desc: 'Fecha y hora de la firma' },
    ],
    plantilla_asunto_default: 'Cliente firmó {tipo_documento} · {nombre_inmobiliaria}',
    plantilla_cuerpo_default:
`Hola,

**{destinatario_nombre}** firmó electrónicamente **{tipo_documento}** del piloto en **{nombre_inmobiliaria}**.

- **Método:** {metodo_firma}
- **RUT firmante:** {rut_firmante}
- **Fecha:** {fecha}

Entra al drawer del cliente desde /superadmin para revisar el documento firmado.

— Vera.ia`,
  },
  {
    key:        'documento_verificado_por_vera',
    nombre:     'Vera verificó un documento del cliente',
    descripcion:'Email al cliente cuando el equipo de Vera marca un documento como verificado. Si el cliente ya lo había verificado, queda en estado aprobado.',
    audiencia_default:  ['admin'],
    canales_default:    { email: true, inapp: false },
    frecuencia_default: 'instantaneo',
    icono:      '✅',
    variables: [
      { key: 'destinatario_nombre', desc: 'Nombre del cliente' },
      { key: 'nombre_archivo',      desc: 'Nombre del archivo verificado' },
      { key: 'tipo_documento',      desc: 'Tipo del documento' },
      { key: 'fecha',               desc: 'Fecha de la verificación' },
    ],
    plantilla_asunto_default: 'Vera verificó tu documento · {nombre_archivo}',
    plantilla_cuerpo_default:
`Hola {destinatario_nombre},

El equipo de Vera revisó y verificó el documento que subiste:

- **Archivo:** {nombre_archivo}
- **Tipo:** {tipo_documento}
- **Verificado el:** {fecha}

Si tú también lo verificaste, el documento queda en estado **aprobado** automáticamente.

Cualquier consulta, responde a este correo.

— Equipo Vera`,
  },
  {
    key:        'documento_rechazado_por_vera',
    nombre:     'Vera rechazó un documento del cliente',
    descripcion:'Email al cliente cuando el equipo de Vera rechaza un documento e indica el motivo de corrección.',
    audiencia_default:  ['admin'],
    canales_default:    { email: true, inapp: false },
    frecuencia_default: 'instantaneo',
    icono:      '⚠️',
    variables: [
      { key: 'destinatario_nombre', desc: 'Nombre del cliente' },
      { key: 'nombre_archivo',      desc: 'Nombre del archivo rechazado' },
      { key: 'tipo_documento',      desc: 'Tipo del documento' },
      { key: 'motivo_rechazo',      desc: 'Motivo escrito por Vera al rechazar' },
      { key: 'portal_url',          desc: 'URL del portal del cliente con token' },
    ],
    plantilla_asunto_default: 'Vera necesita una corrección · {nombre_archivo}',
    plantilla_cuerpo_default:
`Hola {destinatario_nombre},

El equipo de Vera revisó el documento que subiste y necesita una corrección:

- **Archivo:** {nombre_archivo}
- **Tipo:** {tipo_documento}
- **Motivo:** {motivo_rechazo}

Vuelve a entrar al portal y sube una versión corregida cuando puedas:
{portal_url}

Cualquier duda, responde a este correo.

— Equipo Vera`,
  },
];

// Helpers ────────────────────────────────────────────────────────────────

export function getTipoByKey(key) {
  return NOTIF_TIPOS.find(t => t.key === key) || null;
}

// Aplica config (de notif_config en BD) sobre los defaults del catálogo.
// Devuelve el "tipo efectivo" para usar en pantalla.
export function tipoConConfig(tipo, config) {
  if (!config) return {
    ...tipo,
    activo:              true,
    canales:             tipo.canales_default,
    destinatarios_extra: [],
    frecuencia:          tipo.frecuencia_default,
    plantilla_asunto:    tipo.plantilla_asunto_default,
    plantilla_cuerpo:    tipo.plantilla_cuerpo_default,
  };
  return {
    ...tipo,
    activo:              config.activo,
    canales:             config.canales || tipo.canales_default,
    destinatarios_extra: config.destinatarios_extra || [],
    frecuencia:          config.frecuencia || tipo.frecuencia_default,
    plantilla_asunto:    config.plantilla_asunto ?? tipo.plantilla_asunto_default,
    plantilla_cuerpo:    config.plantilla_cuerpo ?? tipo.plantilla_cuerpo_default,
    regla_condicion:     config.regla_condicion || null,
    horario_envio:       config.horario_envio || null,
    dia_envio:           config.dia_envio ?? null,
  };
}
