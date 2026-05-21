// Árbol de decisión — Postventa CCHC
// Fuente legal: LGUC Art. 18 — plazos de garantía
//   10 años: elementos estructurales (desde recepción DOM)
//    5 años: elementos constructivos e instalaciones (desde recepción DOM)
//    3 años: terminaciones (desde inscripción CBR)
// Fuente de mantención: Manual de Uso y Mantención CCHC

// ── Especialistas y sus partidas ──────────────────────────────────────────────

// NOTA emails: en modo sandbox de Resend solo se entrega a superotero@gmail.com.
// Cuando se verifique un dominio propio, cambiar estos emails por los reales
// de los supervisores.
export const ESPECIALISTAS = {
  'Técnico Ana Ruiz': {
    especialidad: 'terminaciones',
    email: 'superotero@gmail.com',
    partidas: ['Pinturas', 'Cerámicas', 'Alfombras', 'Pisos',
               'Papel mural', 'Muebles', 'Barnices', 'Enchapes',
               'Revestimientos interiores', 'Cielos', 'Puertas',
               'Quincallería', 'Fragüe', 'pintura', 'pisos',
               'puertas', 'quincalleria', 'muebles_empotrados',
               'cielos_revestimientos'],
    color: '#378ADD', bg: '#E6F1FB', txt: '#0c447c',
  },
  'Técnico Juan Pérez': {
    especialidad: 'instalaciones',
    email: 'superotero@gmail.com',
    partidas: ['Sanitario', 'Gasfitería', 'Grifería', 'Eléctrico',
               'Gas', 'Calefón', 'Calefacción', 'Citofón',
               'Red agua potable', 'Alcantarillado', 'Panel solar',
               'Extracción forzada', 'Portón automático',
               'sanitario', 'electrico', 'gas'],
    color: '#7F77DD', bg: '#EEEDFE', txt: '#3C3489',
  },
  'Ing. Carlos Mora': {
    especialidad: 'estructural',
    email: 'superotero@gmail.com',
    partidas: ['Radier', 'Estructura', 'Muros', 'Cimientos',
               'Humedad', 'Techumbre', 'Fisuras', 'Filtraciones',
               'Impermeabilización', 'Aislación', 'Otro',
               'estructura', 'techumbre_estructura', 'techumbre_cubierta',
               'impermeabilizacion', 'ventanas', 'fuera_de_casos'],
    color: '#639922', bg: '#EAF3DE', txt: '#27500a',
  },
};

export function getEspecialistaPorPartida(partida) {
  if (!partida) return 'Ing. Carlos Mora';
  for (const [nombre, data] of Object.entries(ESPECIALISTAS)) {
    if (data.partidas.some((p) =>
      partida.toLowerCase().includes(p.toLowerCase()) ||
      p.toLowerCase().includes(partida.toLowerCase())
    )) {
      return nombre;
    }
  }
  return 'Ing. Carlos Mora';
}

export const RUTA_DESDE_CLASIFICACION = {
  estructura:             'falla_estructura',
  techumbre_estructura:   'falla_techumbre_estructura',
  techumbre_cubierta:     'falla_techumbre_cubierta',
  impermeabilizacion:     'falla_impermeabilizacion',
  ventanas:               'falla_ventanas',
  sanitario:              'falla_sanitario',
  electrico:              'falla_electrico',
  gas:                    'falla_gas',
  pintura:                'falla_pintura',
  pisos:                  'falla_pisos',
  puertas:                'falla_puertas',
  quincalleria:           'falla_quincalleria',
  muebles_empotrados:     'falla_muebles_empotrados',
  cielos_revestimientos:  'falla_cielos_revestimientos',
  fuera_de_casos:         'fuera_demo',
};

export const arbol = {

  // ═══════════════════════════════════════════════════════════════════════════
  // NODOS COMPARTIDOS
  // ═══════════════════════════════════════════════════════════════════════════

  no_aplica_modificaciones: {
    tipo: 'fin',
    resultado: 'NO',
    titulo: 'No aplica a garantía de postventa',
    justificacion: 'Las modificaciones, ampliaciones o intervenciones realizadas post-entrega sin permiso municipal anulan la garantía en el área afectada (LGUC Art. 18, inc. 3).',
    capa2: [
      { tipo: 'G', label: 'Cómo regularizar modificaciones en tu vivienda' },
    ],
  },

  no_aplica_uso: {
    tipo: 'fin',
    resultado: 'NO',
    titulo: 'No aplica a garantía de postventa',
    justificacion: 'El daño corresponde a uso inadecuado, negligencia o condiciones imprevistas imputables al propietario. La garantía cubre defectos de construcción, no daños por mal uso.',
    capa2: [
      { tipo: 'G', label: 'Manual de uso y mantención CCHC' },
    ],
  },

  no_aplica_mantencion: {
    tipo: 'fin',
    resultado: 'NO',
    titulo: 'No aplica a garantía de postventa',
    justificacion: 'La garantía no cubre daños atribuibles a falta de mantención preventiva indicada en el Manual CCHC. El propietario tiene la obligación de realizar la mantención periódica.',
    capa2: [
      { tipo: 'G', label: 'Manual de uso y mantención CCHC' },
      { tipo: 'R', label: 'Activar recordatorios de mantención preventiva' },
    ],
  },

  eval_tecnica: {
    tipo: 'fin',
    resultado: 'EVAL',
    titulo: 'Requiere evaluación técnica en terreno',
    justificacion: 'El problema puede tener distintas causas (algunas cubiertas por garantía y otras no). Se requiere una visita técnica para determinar el origen y la responsabilidad.',
    capa2: [],
  },

  aplica_10_anos: {
    tipo: 'fin',
    resultado: 'SI',
    titulo: 'Tu solicitud aplica a garantía de postventa',
    justificacion: 'Defecto en elemento estructural sin modificaciones post-entrega, dentro del plazo de 10 años (LGUC Art. 18, letra a).',
    capa2: [
      { tipo: 'P', label: 'Plano de estructura de tu vivienda' },
    ],
  },

  aplica_5_anos: {
    tipo: 'fin',
    resultado: 'SI',
    titulo: 'Tu solicitud aplica a garantía de postventa',
    justificacion: 'Defecto en elemento constructivo o instalación sin causa imputable al propietario, dentro del plazo de 5 años (LGUC Art. 18, letra b).',
    capa2: [
      { tipo: 'P', label: 'Plano de instalaciones de tu vivienda' },
    ],
  },

  aplica_3_anos: {
    tipo: 'fin',
    resultado: 'SI',
    titulo: 'Tu solicitud aplica a garantía de postventa',
    justificacion: 'Defecto en terminaciones sin causa imputable al propietario, dentro del plazo de 3 años desde inscripción CBR (LGUC Art. 18, letra c).',
    capa2: [
      { tipo: 'F', label: 'Especificación de terminaciones de tu vivienda' },
    ],
  },

  fuera_plazo_10: {
    tipo: 'fin',
    resultado: 'NO',
    titulo: 'Fuera del plazo de garantía legal',
    justificacion: 'Han transcurrido más de 10 años desde la recepción municipal (DOM). El plazo legal para elementos estructurales ha vencido (LGUC Art. 18, letra a).',
    capa2: [
      { tipo: 'S', label: 'Encuentra un especialista estructural certificado' },
    ],
  },

  fuera_plazo_5: {
    tipo: 'fin',
    resultado: 'NO',
    titulo: 'Fuera del plazo de garantía legal',
    justificacion: 'Han transcurrido más de 5 años desde la recepción municipal (DOM). El plazo legal para instalaciones y elementos constructivos ha vencido (LGUC Art. 18, letra b).',
    capa2: [
      { tipo: 'S', label: 'Encuentra un especialista certificado en tu zona' },
    ],
  },

  fuera_plazo_3: {
    tipo: 'fin',
    resultado: 'NO',
    titulo: 'Fuera del plazo de garantía legal',
    justificacion: 'Han transcurrido más de 3 años desde la inscripción en el Conservador de Bienes Raíces (CBR). El plazo legal para terminaciones ha vencido (LGUC Art. 18, letra c).',
    capa2: [
      { tipo: 'S', label: 'Encuentra un especialista certificado en tu zona' },
    ],
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: ESTRUCTURA — 10 años desde recepción DOM
  // ═══════════════════════════════════════════════════════════════════════════

  falla_estructura: {
    tipo: 'info',
    titulo: 'Falla detectada: elemento estructural',
    desc: 'Los elementos estructurales (cimientos, muros soportantes, losas, vigas, pilares) están cubiertos por garantía de 10 años desde la Recepción Municipal (DOM).',
    plazo: 10,
    siguiente: 'mod_estructura',
  },

  mod_estructura: {
    tipo: 'yn',
    pregunta: '¿Se realizaron modificaciones estructurales (demoliciones, ampliaciones, perforaciones en muros o losas) después de la entrega sin permiso municipal?',
    ayuda: 'Cualquier intervención no autorizada en la estructura invalida la garantía en el área afectada según LGUC Art. 18.',
    si: 'no_aplica_modificaciones',
    no: 'fecha_dom_estructura',
    si_label: 'Sí, se realizaron',
    no_label: 'No se realizaron',
  },

  fecha_dom_estructura: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue la Recepción Municipal (DOM) de tu vivienda?',
    desc: 'Si no recuerdas la fecha exacta, ingresa la fecha aproximada de entrega. El plazo legal es de 10 años para elementos estructurales.',
    plazo: 10,
    aplica: 'aplica_10_anos',
    no_aplica: 'fuera_plazo_10',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: ESTRUCTURA DE TECHUMBRE — 10 años desde recepción DOM
  // ═══════════════════════════════════════════════════════════════════════════

  falla_techumbre_estructura: {
    tipo: 'info',
    titulo: 'Falla detectada: estructura de techumbre',
    desc: 'La estructura portante del techo (cerchas, tijerales, costaneras) forma parte de los elementos estructurales cubiertos por 10 años desde la Recepción Municipal (DOM).',
    plazo: 10,
    siguiente: 'mod_techumbre_estructura',
  },

  mod_techumbre_estructura: {
    tipo: 'yn',
    pregunta: '¿Se realizaron trabajos o modificaciones en la estructura del techo después de la entrega (sobreáticos, antenas fijas, ductos)?',
    ayuda: 'Intervenciones no autorizadas en la estructura portante del techo pueden invalidar la garantía.',
    si: 'no_aplica_modificaciones',
    no: 'fecha_dom_techumbre_e',
    si_label: 'Sí, se realizaron',
    no_label: 'No se realizaron',
  },

  fecha_dom_techumbre_e: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue la Recepción Municipal (DOM) de tu vivienda?',
    desc: 'El plazo legal es de 10 años para la estructura de techumbre.',
    plazo: 10,
    aplica: 'aplica_10_anos',
    no_aplica: 'fuera_plazo_10',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: CUBIERTA DE TECHUMBRE — 5 años desde recepción DOM
  // ═══════════════════════════════════════════════════════════════════════════

  falla_techumbre_cubierta: {
    tipo: 'info',
    titulo: 'Falla detectada: cubierta de techumbre',
    desc: 'La cubierta del techo (tejas, membrana, zinc, canaletas) es un elemento constructivo con garantía de 5 años desde la Recepción Municipal (DOM).',
    plazo: 5,
    siguiente: 'mod_techumbre_cubierta',
  },

  mod_techumbre_cubierta: {
    tipo: 'yn',
    pregunta: '¿Se realizaron trabajos en la cubierta del techo después de la entrega (perforaciones, paneles solares, luminarios u otros accesorios)?',
    ayuda: 'Cualquier perforación o modificación en la cubierta puede ser la causa de filtraciones y anular la garantía.',
    si: 'no_aplica_modificaciones',
    no: 'mant_techumbre',
    si_label: 'Sí, se realizaron',
    no_label: 'No se realizaron',
  },

  mant_techumbre: {
    tipo: 'yn',
    pregunta: '¿Se realizó la limpieza y revisión anual de canaletas y bajadas de agua lluvia indicada en el Manual CCHC?',
    ayuda: 'El Manual recomienda limpiar canaletas y revisarlas al menos una vez al año, especialmente antes del invierno.',
    si: 'fecha_dom_techumbre_c',
    no: 'no_aplica_mantencion',
    si_label: 'Sí, la realicé',
    no_label: 'No la realicé',
  },

  fecha_dom_techumbre_c: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue la Recepción Municipal (DOM) de tu vivienda?',
    desc: 'El plazo legal es de 5 años para la cubierta de techumbre.',
    plazo: 5,
    aplica: 'aplica_5_anos',
    no_aplica: 'fuera_plazo_5',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: IMPERMEABILIZACIÓN — 5 años desde recepción DOM
  // ═══════════════════════════════════════════════════════════════════════════

  falla_impermeabilizacion: {
    tipo: 'info',
    titulo: 'Falla detectada: impermeabilización',
    desc: 'La impermeabilización de muros exteriores, subsuelo y sellos perimetrales tiene garantía de 5 años desde la Recepción Municipal (DOM).',
    plazo: 5,
    siguiente: 'mod_impermeabilizacion',
  },

  mod_impermeabilizacion: {
    tipo: 'yn',
    pregunta: '¿Se realizaron excavaciones, jardinería con riego excesivo o construcciones adosadas al muro exterior después de la entrega?',
    ayuda: 'Las modificaciones en el entorno del muro o subsuelo pueden generar humedad y no estar cubiertas por garantía.',
    si: 'eval_tecnica',
    no: 'fecha_dom_impermeabilizacion',
    si_label: 'Sí, se realizaron',
    no_label: 'No se realizaron',
  },

  fecha_dom_impermeabilizacion: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue la Recepción Municipal (DOM) de tu vivienda?',
    desc: 'El plazo legal es de 5 años para impermeabilizaciones.',
    plazo: 5,
    aplica: 'aplica_5_anos',
    no_aplica: 'fuera_plazo_5',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: VENTANAS — 5 años desde recepción DOM
  // ═══════════════════════════════════════════════════════════════════════════

  falla_ventanas: {
    tipo: 'info',
    titulo: 'Falla detectada: ventanas',
    desc: 'Las ventanas y sus componentes (marcos, termopaneles, sellos, mecanismos) tienen garantía de 5 años desde la Recepción Municipal (DOM).',
    plazo: 5,
    siguiente: 'danio_ventanas',
  },

  danio_ventanas: {
    tipo: 'yn',
    pregunta: '¿El vidrio está roto o el marco tiene daños físicos por golpe, impacto o accidente?',
    ayuda: 'Los daños causados por impactos o accidentes no son cubiertos por la garantía de construcción.',
    si: 'no_aplica_uso',
    no: 'mod_ventanas',
    si_label: 'Sí, hay daño físico',
    no_label: 'No hay daño físico',
  },

  mod_ventanas: {
    tipo: 'yn',
    pregunta: '¿Se reemplazaron, modificaron o intervino la ventana o su marco después de la entrega?',
    ayuda: 'El reemplazo de vidrios o modificación de marcos por terceros puede anular la garantía.',
    si: 'no_aplica_modificaciones',
    no: 'fecha_dom_ventanas',
    si_label: 'Sí, fue intervenida',
    no_label: 'No fue intervenida',
  },

  fecha_dom_ventanas: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue la Recepción Municipal (DOM) de tu vivienda?',
    desc: 'El plazo legal es de 5 años para ventanas y sus componentes.',
    plazo: 5,
    aplica: 'aplica_5_anos',
    no_aplica: 'fuera_plazo_5',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: SANITARIO — 5 años desde recepción DOM
  // ═══════════════════════════════════════════════════════════════════════════

  falla_sanitario: {
    tipo: 'info',
    titulo: 'Falla detectada: instalación sanitaria',
    desc: 'Las redes de agua potable, desagüe y alcantarillado tienen garantía de 5 años desde la Recepción Municipal (DOM).',
    plazo: 5,
    siguiente: 'mod_sanitario',
  },

  mod_sanitario: {
    tipo: 'yn',
    pregunta: '¿Se realizaron modificaciones en la red sanitaria (ampliaciones de baño, traslado de artefactos, nuevas conexiones) después de la entrega?',
    ayuda: 'Intervenciones en la red sanitaria sin autorización pueden invalidar la garantía en el tramo modificado.',
    si: 'no_aplica_modificaciones',
    no: 'mant_sanitario',
    si_label: 'Sí, se realizaron',
    no_label: 'No se realizaron',
  },

  mant_sanitario: {
    tipo: 'yn',
    pregunta: '¿Se realizó la revisión anual de sellos de cañerías indicada en el Manual de Mantención CCHC?',
    ayuda: 'El Manual recomienda revisar anualmente los sellos de uniones de cañerías para prevenir filtraciones.',
    si: 'fecha_dom_sanitario',
    no: 'no_aplica_mantencion',
    si_label: 'Sí, la realicé',
    no_label: 'No la realicé',
  },

  fecha_dom_sanitario: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue la Recepción Municipal (DOM) de tu vivienda?',
    desc: 'El plazo legal es de 5 años para instalaciones sanitarias.',
    plazo: 5,
    aplica: 'aplica_5_anos',
    no_aplica: 'fuera_plazo_5',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: ELÉCTRICO — 5 años desde recepción DOM
  // ═══════════════════════════════════════════════════════════════════════════

  falla_electrico: {
    tipo: 'info',
    titulo: 'Falla detectada: instalación eléctrica',
    desc: 'Las redes eléctricas, tablero, enchufes e interruptores tienen garantía de 5 años desde la Recepción Municipal (DOM).',
    plazo: 5,
    siguiente: 'mod_electrico',
  },

  mod_electrico: {
    tipo: 'yn',
    pregunta: '¿Se realizaron modificaciones o ampliaciones en la instalación eléctrica después de la entrega (nuevos circuitos, enchufes, tablero ampliado)?',
    ayuda: 'Las intervenciones en la instalación eléctrica deben ser realizadas por electricistas certificados. Modificaciones sin autorización anulan la garantía.',
    si: 'no_aplica_modificaciones',
    no: 'sobrecarga_electrico',
    si_label: 'Sí, se realizaron',
    no_label: 'No se realizaron',
  },

  sobrecarga_electrico: {
    tipo: 'yn',
    pregunta: '¿Se conectaron equipos de alto consumo (horno eléctrico, calefón, aire acondicionado) sin verificar la capacidad del circuito?',
    ayuda: 'La sobrecarga de circuitos por equipos de alto consumo es responsabilidad del propietario y no está cubierta por garantía.',
    si: 'no_aplica_uso',
    no: 'fecha_dom_electrico',
    si_label: 'Sí, se conectaron',
    no_label: 'No se conectaron',
  },

  fecha_dom_electrico: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue la Recepción Municipal (DOM) de tu vivienda?',
    desc: 'El plazo legal es de 5 años para instalaciones eléctricas.',
    plazo: 5,
    aplica: 'aplica_5_anos',
    no_aplica: 'fuera_plazo_5',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: GAS — 5 años desde recepción DOM
  // ═══════════════════════════════════════════════════════════════════════════

  falla_gas: {
    tipo: 'info',
    titulo: 'Falla detectada: instalación de gas',
    desc: 'Las redes de gas interior, llaves de paso y artefactos a gas empotrados tienen garantía de 5 años desde la Recepción Municipal (DOM).',
    plazo: 5,
    siguiente: 'mod_gas',
  },

  mod_gas: {
    tipo: 'yn',
    pregunta: '¿Se realizaron modificaciones en la instalación de gas después de la entrega (traslado de artefactos, nuevas conexiones, cambio de ductos)?',
    ayuda: 'Las modificaciones en la red de gas solo pueden realizarse por instaladores certificados SEC. Cambios no autorizados anulan la garantía.',
    si: 'no_aplica_modificaciones',
    no: 'fecha_dom_gas',
    si_label: 'Sí, se realizaron',
    no_label: 'No se realizaron',
  },

  fecha_dom_gas: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue la Recepción Municipal (DOM) de tu vivienda?',
    desc: 'El plazo legal es de 5 años para instalaciones de gas.',
    plazo: 5,
    aplica: 'aplica_5_anos',
    no_aplica: 'fuera_plazo_5',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: PINTURA — 3 años desde inscripción CBR
  // ═══════════════════════════════════════════════════════════════════════════

  falla_pintura: {
    tipo: 'info',
    titulo: 'Falla detectada: pintura',
    desc: 'Las pinturas interiores, exteriores y barnices son terminaciones con garantía de 3 años desde la inscripción en el Conservador de Bienes Raíces (CBR).',
    plazo: 3,
    siguiente: 'humedad_pintura',
  },

  humedad_pintura: {
    tipo: 'yn',
    pregunta: '¿Las manchas o el deterioro aparecen principalmente en zonas húmedas (baño, cocina, lavandería) o en esquinas de muros exteriores?',
    ayuda: 'Las manchas en zonas húmedas pueden ser condensación (responsabilidad del propietario) o filtraciones (responsabilidad de la constructora). Se requiere evaluación.',
    si: 'eval_tecnica',
    no: 'productos_pintura',
    si_label: 'Sí, en zonas húmedas',
    no_label: 'No, en otras zonas',
  },

  productos_pintura: {
    tipo: 'yn',
    pregunta: '¿Se aplicaron productos agresivos sobre las superficies pintadas (cloro, solventes, abrasivos, limpiadores industriales)?',
    ayuda: 'El Manual CCHC indica limpiar superficies pintadas solo con paño húmedo o productos neutros. El uso de productos agresivos daña la pintura y no está cubierto.',
    si: 'no_aplica_uso',
    no: 'fecha_cbr_pintura',
    si_label: 'Sí, se aplicaron',
    no_label: 'No se aplicaron',
  },

  fecha_cbr_pintura: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue inscrita tu vivienda en el Conservador de Bienes Raíces (CBR)?',
    desc: 'Para las terminaciones el plazo de 3 años se cuenta desde la inscripción CBR. Si no recuerdas la fecha exacta, usa la fecha de entrega de llaves.',
    plazo: 3,
    aplica: 'aplica_3_anos',
    no_aplica: 'fuera_plazo_3',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: PISOS — 3 años desde inscripción CBR
  // ═══════════════════════════════════════════════════════════════════════════

  falla_pisos: {
    tipo: 'info',
    titulo: 'Falla detectada: pisos',
    desc: 'Los pisos (flotante, cerámico, porcelanato, alfombra) son terminaciones con garantía de 3 años desde la inscripción en el CBR.',
    plazo: 3,
    siguiente: 'mod_pisos',
  },

  mod_pisos: {
    tipo: 'yn',
    pregunta: '¿Se modificaron, reemplazaron o ampliaron los pisos después de la entrega?',
    ayuda: 'La intervención de los pisos originales por terceros puede anular la garantía en el área modificada.',
    si: 'no_aplica_modificaciones',
    no: 'uso_pisos',
    si_label: 'Sí, fueron modificados',
    no_label: 'No fueron modificados',
  },

  uso_pisos: {
    tipo: 'yn',
    pregunta: '¿El piso fue expuesto a humedad excesiva, inundaciones, o productos químicos no recomendados?',
    ayuda: 'El Manual CCHC indica no mojar piso flotante ni usar productos abrasivos. Los daños por humedad o productos inadecuados no están cubiertos.',
    si: 'no_aplica_uso',
    no: 'tipo_falla_pisos',
    si_label: 'Sí, estuvo expuesto',
    no_label: 'No estuvo expuesto',
  },

  tipo_falla_pisos: {
    tipo: 'sel',
    pregunta: '¿Qué describe mejor el problema con el piso?',
    opciones: [
      { label: 'Piezas sueltas, levantadas, separadas o con crujidos', siguiente: 'fecha_cbr_pisos' },
      { label: 'Desnivel, hundimiento o deformación visible', siguiente: 'piso_desnivel' },
      { label: 'Manchas, decoloración o deterioro de la superficie', siguiente: 'eval_tecnica' },
    ],
  },

  piso_desnivel: {
    tipo: 'fin',
    resultado: 'SI',
    titulo: 'Desnivel en piso — solicitud prioritaria',
    justificacion: 'El desnivel o hundimiento del piso puede indicar un defecto estructural del radier. Se registra como caso prioritario dentro del plazo de garantía (LGUC Art. 18).',
    capa2: [
      { tipo: 'P', label: 'Plano de estructura y radier de tu vivienda' },
    ],
  },

  fecha_cbr_pisos: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue inscrita tu vivienda en el Conservador de Bienes Raíces (CBR)?',
    desc: 'El plazo legal es de 3 años para terminaciones de pisos.',
    plazo: 3,
    aplica: 'aplica_3_anos',
    no_aplica: 'fuera_plazo_3',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: PUERTAS — 3 años desde inscripción CBR
  // ═══════════════════════════════════════════════════════════════════════════

  falla_puertas: {
    tipo: 'info',
    titulo: 'Falla detectada: puertas',
    desc: 'Las puertas interiores y exteriores, marcos y umbrales son terminaciones con garantía de 3 años desde la inscripción en el CBR.',
    plazo: 3,
    siguiente: 'danio_puertas',
  },

  danio_puertas: {
    tipo: 'yn',
    pregunta: '¿La puerta tiene daños físicos visibles por golpes, impactos, humedad excesiva o vandalismo?',
    ayuda: 'Los daños causados por mal uso, golpes o negligencia no están cubiertos por la garantía.',
    si: 'no_aplica_uso',
    no: 'mod_puertas',
    si_label: 'Sí, hay daño físico',
    no_label: 'No hay daño físico',
  },

  mod_puertas: {
    tipo: 'yn',
    pregunta: '¿Se reemplazó, modificó o intervino la puerta o su marco después de la entrega?',
    si: 'no_aplica_modificaciones',
    no: 'fecha_cbr_puertas',
    si_label: 'Sí, fue modificada',
    no_label: 'No fue modificada',
  },

  fecha_cbr_puertas: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue inscrita tu vivienda en el Conservador de Bienes Raíces (CBR)?',
    desc: 'El plazo legal es de 3 años para puertas y marcos.',
    plazo: 3,
    aplica: 'aplica_3_anos',
    no_aplica: 'fuera_plazo_3',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: QUINCALLERÍA — 3 años desde inscripción CBR
  // ═══════════════════════════════════════════════════════════════════════════

  falla_quincalleria: {
    tipo: 'info',
    titulo: 'Falla detectada: quincallería',
    desc: 'Las chapas, cerraduras, bisagras, manillas y herrajes son terminaciones con garantía de 3 años desde la inscripción en el CBR.',
    plazo: 3,
    siguiente: 'mant_quincalleria',
  },

  mant_quincalleria: {
    tipo: 'yn',
    pregunta: '¿Se realizó la lubricación periódica de bisagras, cerraduras y manillas indicada en el Manual CCHC?',
    ayuda: 'El Manual recomienda lubricar bisagras y cerraduras al menos una vez al año con aceite o lubricante apropiado para evitar oxidación y desgaste.',
    si: 'fecha_cbr_quincalleria',
    no: 'no_aplica_mantencion',
    si_label: 'Sí, la realicé',
    no_label: 'No la realicé',
  },

  fecha_cbr_quincalleria: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue inscrita tu vivienda en el Conservador de Bienes Raíces (CBR)?',
    desc: 'El plazo legal es de 3 años para quincallería.',
    plazo: 3,
    aplica: 'aplica_3_anos',
    no_aplica: 'fuera_plazo_3',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: MUEBLES EMPOTRADOS — 3 años desde inscripción CBR
  // ═══════════════════════════════════════════════════════════════════════════

  falla_muebles_empotrados: {
    tipo: 'info',
    titulo: 'Falla detectada: muebles empotrados',
    desc: 'Los muebles de cocina, closets empotrados y muebles de baño fijos son terminaciones con garantía de 3 años desde la inscripción en el CBR.',
    plazo: 3,
    siguiente: 'mod_muebles',
  },

  mod_muebles: {
    tipo: 'yn',
    pregunta: '¿Se modificaron, desinstalaron o remodelaron los muebles empotrados después de la entrega?',
    si: 'no_aplica_modificaciones',
    no: 'uso_muebles',
    si_label: 'Sí, fueron modificados',
    no_label: 'No fueron modificados',
  },

  uso_muebles: {
    tipo: 'yn',
    pregunta: '¿Los muebles fueron expuestos a humedad excesiva o sobrecarga (más peso del recomendado por el fabricante)?',
    ayuda: 'Los muebles de cocina en zonas húmedas deben ventilarse correctamente. La sobrecarga de estantes o mal uso daña los muebles y no está cubierto.',
    si: 'no_aplica_uso',
    no: 'fecha_cbr_muebles',
    si_label: 'Sí, estuvo expuesto',
    no_label: 'No estuvo expuesto',
  },

  fecha_cbr_muebles: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue inscrita tu vivienda en el Conservador de Bienes Raíces (CBR)?',
    desc: 'El plazo legal es de 3 años para muebles empotrados y adosados.',
    plazo: 3,
    aplica: 'aplica_3_anos',
    no_aplica: 'fuera_plazo_3',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // CASO: CIELOS Y REVESTIMIENTOS — 3 años desde inscripción CBR
  // ═══════════════════════════════════════════════════════════════════════════

  falla_cielos_revestimientos: {
    tipo: 'info',
    titulo: 'Falla detectada: cielos y revestimientos',
    desc: 'Los cielos rasos, planchas de yeso, molduras y revestimientos de muros interiores son terminaciones con garantía de 3 años desde la inscripción en el CBR.',
    plazo: 3,
    siguiente: 'mod_cielos',
  },

  mod_cielos: {
    tipo: 'yn',
    pregunta: '¿Se realizaron trabajos en cielos o revestimientos después de la entrega (luminarias empotradas, cableado, perforaciones)?',
    si: 'no_aplica_modificaciones',
    no: 'humedad_cielos',
    si_label: 'Sí, se realizaron',
    no_label: 'No se realizaron',
  },

  humedad_cielos: {
    tipo: 'yn',
    pregunta: '¿El daño en cielos o revestimientos aparece en zonas húmedas, bajo baños de pisos superiores o cerca de muros exteriores?',
    ayuda: 'Los daños por humedad en cielos pueden indicar filtraciones desde el exterior o desde instalaciones superiores. Se requiere evaluar el origen.',
    si: 'eval_tecnica',
    no: 'fecha_cbr_cielos',
    si_label: 'Sí, en zonas húmedas',
    no_label: 'No, en otras zonas',
  },

  fecha_cbr_cielos: {
    tipo: 'fecha',
    pregunta: '¿Cuándo fue inscrita tu vivienda en el Conservador de Bienes Raíces (CBR)?',
    desc: 'El plazo legal es de 3 años para cielos y revestimientos interiores.',
    plazo: 3,
    aplica: 'aplica_3_anos',
    no_aplica: 'fuera_plazo_3',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // FUERA DE COBERTURA
  // ═══════════════════════════════════════════════════════════════════════════

  fuera_demo: {
    tipo: 'fuera',
    titulo: 'Problema no clasificado en garantías LGUC Art. 18',
    desc: 'El sistema cubre los elementos y plazos definidos por la Ley General de Urbanismo y Construcción (estructura, instalaciones y terminaciones). Este problema no corresponde a ninguna de las categorías de garantía legal o requiere evaluación presencial.',
  },
};
