// api/_lib/notif-tipos.js
// Espejo CommonJS del catálogo de tipos de notificación.
//
// 🔁 Mantener en sync con `src/lib/notifTipos.js` (frontend ESM). Si
// agregás/cambiás un tipo en uno, replicalo en el otro.
//
// Solo replicamos lo que el backend necesita: plantillas default y la
// lista de variables soportadas (para validar). El resto (audiencia,
// canales, frecuencia) lo maneja el frontend / la config en BD.

const NOTIF_TIPOS = {
  recordatorio_mantencion: {
    plantilla_asunto:
      'Vera te recuerda: {mantencion} en tu vivienda',
    plantilla_cuerpo:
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
  invitacion_ejecutivo: {
    plantilla_asunto: 'Tu acceso a Vera - {nombre_inmobiliaria}',
    // FROM corto y sin Unicode evita la mayoría de los filtros de spam de iCloud/Outlook.
    // Para este tipo concreto no usamos el FROM dinámico de la inmobiliaria (que sería
    // "Empresa X - Postventa <...>") porque el destinatario es interno del equipo, no
    // un cliente final, y queremos que se vea claramente que viene de Vera.
    from_override: 'Vera <hola@ia-vera.com>',
    plantilla_cuerpo:
`Hola {nombre},

{nombre_admin} te creó una cuenta en Vera para {nombre_inmobiliaria} como {rol}.

Para activarla, abre este enlace en los próximos 60 minutos:

{magic_link}

El enlace es de un solo uso. Una vez adentro puedes configurar tu contraseña personal desde "Mi cuenta".

Si tienes dudas, responde este correo.

— Equipo Vera`,
  },
  ot_emitida: {
    plantilla_asunto: 'Nueva OT asignada · {ot_numero}',
    plantilla_cuerpo:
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
  cotizacion_aprobada: {
    plantilla_asunto: 'Cotización aprobada · {folio}',
    plantilla_cuerpo:
`Hola {nombre_supervisor},

La cotización del caso **{folio}** ({partida}) fue aprobada por **{monto}**.

{observaciones}

Ya puedes generar la OT y asignar al maestro.

— Vera.ia`,
  },
  cotizacion_rechazada: {
    plantilla_asunto: 'Cotización rechazada · {folio} — necesita ajuste',
    plantilla_cuerpo:
`Hola {nombre_supervisor},

El admin rechazó la cotización del caso **{folio}** ({partida}).

**Motivo:** {observaciones}

Por favor revisa los puntos indicados y envía una nueva cotización.

— Vera.ia`,
  },
  qc_rechazado: {
    plantilla_asunto: 'QC rechazado · {folio} — necesita corrección',
    plantilla_cuerpo:
`Hola {nombre_maestro},

El supervisor rechazó el control de calidad del caso **{folio}**.

**Observaciones:** {observaciones}

Corrige los puntos indicados y vuelve a reportar término cuando esté listo.

— Vera.ia`,
  },
  caso_critico_nuevo: {
    plantilla_asunto: '🚨 Caso CRÍTICO · {folio} · {partida}',
    plantilla_cuerpo:
`Entró un caso **CRÍTICO** que requiere atención inmediata:

- **Folio:** {folio}
- **Partida:** {partida}
- **Vivienda:** {codigo_vivienda}
- **Propietario:** {nombre_propietario}

**Reportado:** {descripcion}

Asigná un supervisor y agendá visita en las próximas 24 horas.

— Vera.ia`,
  },
  visita_programada: {
    plantilla_asunto: 'Visita técnica agendada · {fecha_visita}',
    plantilla_cuerpo:
`Hola {nombre_cliente},

Te confirmamos la visita técnica para el caso **{folio}**.

- **Fecha:** {fecha_visita}
- **A cargo de:** {nombre_supervisor}

Si necesitas reagendar, puedes hacerlo desde tu portal en ia-vera.com/cliente.

— Vera.ia`,
  },
  // ── Sprint 15.4 — Saludo introductorio (construye reputación de inbox) ──
  // Email simple texto plano, sin links, sin emojis. Se manda ANTES del
  // email con materiales para que filtros de Gmail/iCloud aprendan que el
  // remitente es legítimo. Una vez que el destinatario lee este email, los
  // siguientes (incluido materiales_onboarding) caen mejor en inbox.
  saludo_bienvenida: {
    plantilla_asunto: 'Saludos desde Vera',
    plantilla_cuerpo:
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
  materiales_onboarding: {
    plantilla_asunto: 'Documentos para arrancar con Vera',
    plantilla_cuerpo:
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
  // ── Sprint 14.6 — Marketplace follow-up ──────────────────────────────────
  propuesta_nueva_cliente: {
    plantilla_asunto: 'Nueva propuesta para {mantencion} · {monto}',
    plantilla_cuerpo:
`Hola {nombre_cliente},

**{nombre_proveedor}** envió una propuesta para tu solicitud de **{mantencion}**.

- **Monto:** {monto}
- **Plazo:** {plazo_dias} días
- **Garantía:** {garantia_meses} meses
- **Rating del proveedor:** {rating_proveedor} / 5

Ingresa a tu portal para comparar todas las propuestas y adjudicar a la que más te convenga: ia-vera.com/cliente

— Equipo Vera`,
  },
  propuesta_adjudicada_proveedor: {
    plantilla_asunto: '🏆 Te adjudicaron · {mantencion} · {monto}',
    plantilla_cuerpo:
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
  // ── Sprint 15.7 — Documentos del cliente: notificaciones bidireccionales ──
  documento_subido_por_cliente: {
    plantilla_asunto: 'Cliente subió documento · {nombre_inmobiliaria}',
    plantilla_cuerpo:
`Hola,

**{destinatario_nombre}** ({email_cliente}) subió un documento al portal de **{nombre_inmobiliaria}**:

- **Tipo:** {tipo_documento}
- **Archivo:** {nombre_archivo}
- **Fecha:** {fecha}

Entra al drawer del cliente desde /superadmin para revisar y verificar.

— Vera.ia`,
  },
  documento_firmado_por_cliente: {
    plantilla_asunto: 'Cliente firmó {tipo_documento} · {nombre_inmobiliaria}',
    plantilla_cuerpo:
`Hola,

**{destinatario_nombre}** firmó electrónicamente **{tipo_documento}** del piloto en **{nombre_inmobiliaria}**.

- **Método:** {metodo_firma}
- **RUT firmante:** {rut_firmante}
- **Fecha:** {fecha}

Entra al drawer del cliente desde /superadmin para revisar el documento firmado.

— Vera.ia`,
  },
  documento_verificado_por_vera: {
    plantilla_asunto: 'Vera aprobó tu documento · {nombre_archivo}',
    plantilla_cuerpo:
`Hola {destinatario_nombre},

Solo te avisamos: el equipo de Vera revisó tu documento y quedó aprobado.

- **Archivo:** {nombre_archivo}
- **Tipo:** {tipo_documento}
- **Aprobado el:** {fecha}

**No necesitas hacer nada más con este documento.** Si lo subiste o lo firmaste, ya está cerrado de ambos lados.

Cualquier consulta, responde a este correo.

— Equipo Vera`,
  },
  documento_rechazado_por_vera: {
    plantilla_asunto: 'Vera necesita una corrección · {nombre_archivo}',
    plantilla_cuerpo:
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
};

module.exports = { NOTIF_TIPOS };
