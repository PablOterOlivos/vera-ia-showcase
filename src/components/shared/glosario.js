// src/components/shared/glosario.js
//
// Diccionario central de siglas y términos en inglés que se usan en la
// plataforma. Mantenerlo aquí evita explicaciones inconsistentes entre
// paneles. Las claves son siempre en minúscula.
//
// Uso:
//   import InfoTip from '../shared/InfoTip';
//   <InfoTip term="sla" />
//   <InfoTip term="csat" extra="Aplica solo al periodo seleccionado." />

export const GLOSARIO = {
  // ── Postventa / operaciones ───────────────────────────────────────────
  sla:
    'SLA (Service Level Agreement) — Acuerdo de Nivel de Servicio. % de casos ' +
    'cerrados dentro del plazo comprometido según prioridad: Crítica 3 días, ' +
    'Alta 7, Media 15, Baja 30. Objetivo del negocio: ≥ 80%.',
  csat:
    'CSAT (Customer Satisfaction Score) — Índice de Satisfacción del Cliente. ' +
    'Nota promedio que el propietario le pone al servicio postventa al cierre ' +
    'del caso. Escala de 1 a 5.',
  nps:
    'NPS (Net Promoter Score) — Índice de Recomendación Neta. Mide qué tan ' +
    'probable es que el cliente recomiende la inmobiliaria a un conocido. ' +
    'Escala de –100 a +100; sobre 50 es excelente.',
  qc:
    'QC (Quality Control) — Control de Calidad. Revisión que el supervisor ' +
    'le hace al trabajo del maestro antes de cerrar el caso. "QC OK" = ' +
    'aprobado sin re-trabajo.',
  ot:
    'OT (Orden de Trabajo) — Documento que formaliza el trabajo asignado a ' +
    'un maestro: qué hay que hacer, cuándo, en qué vivienda y con qué ' +
    'materiales.',
  kpi:
    'KPI (Key Performance Indicator) — Indicador Clave de Desempeño. Métrica ' +
    'que se mide periódicamente para saber si el equipo está cumpliendo sus ' +
    'objetivos.',
  reincidencia:
    '% de viviendas con 2 o más casos sobre el total de viviendas con casos. ' +
    'Indica problemas estructurales: cuando supera 20%, hay algo de fondo ' +
    'más allá de la postventa puntual.',
  evalsup:
    'Evaluación interna — nota promedio que el cierre del caso le pone al ' +
    'supervisor por la gestión integral. Escala de 1 a 5.',
  evalmae:
    'Evaluación supervisor — nota promedio que el supervisor le pone al ' +
    'maestro por la calidad del trabajo en obra. Escala de 1 a 5.',

  // ── Negocio / SaaS (admin, gerencia, superadmin) ──────────────────────
  mrr:
    'MRR (Monthly Recurring Revenue) — Ingreso Recurrente Mensual. Suma de ' +
    'todas las suscripciones activas normalizadas a un mes.',
  arr:
    'ARR (Annual Recurring Revenue) — Ingreso Recurrente Anual. Es el MRR ' +
    'multiplicado por 12, una proyección de los ingresos recurrentes a un año.',
  arpu:
    'ARPU (Average Revenue Per User) — Ingreso Promedio por Cliente. MRR ' +
    'dividido por la cantidad de inmobiliarias pagando.',
  churn:
    'Churn — Tasa de Cancelación. % de clientes que dejan el servicio en un ' +
    'período. Sobre 5% mensual es señal de problema serio.',
  ltv:
    'LTV (Lifetime Value) — Valor de Vida del Cliente. Cuánto ingreso ' +
    'esperas recibir de un cliente promedio durante toda su relación contigo.',
  cac:
    'CAC (Customer Acquisition Cost) — Costo de Adquisición de Cliente. ' +
    'Cuánto te cuesta en marketing y ventas conseguir un cliente nuevo.',
  trial:
    'Trial — Período de prueba. Tiempo gratis durante el cual el cliente ' +
    'puede usar la plataforma antes de empezar a pagar.',

  // ── Producto / SaaS (UX y operación) ──────────────────────────────────
  saas:
    'SaaS (Software as a Service) — Software como Servicio. Modelo de venta ' +
    'donde el cliente paga una suscripción mensual o anual para usar la ' +
    'plataforma online, en vez de comprar una licencia perpetua.',
  onboarding:
    'Onboarding — Proceso de incorporación inicial de un cliente nuevo: ' +
    'crear la cuenta, configurar el primer admin, cargar proyectos y ' +
    'propietarios, y dejarlo operativo para que use la plataforma.',
  wizard:
    'Wizard — Asistente paso a paso. UI que guía al usuario por una serie ' +
    'de pasos ordenados (1, 2, 3...) para completar una tarea compleja sin ' +
    'perderse en el camino.',
  magiclink:
    'Magic link — Enlace mágico. URL única que se envía por email y, al ' +
    'hacer click, autentica al usuario directamente sin necesidad de ' +
    'contraseña. Más seguro que enviar passwords en plaintext.',
  csv:
    'CSV (Comma-Separated Values) — Valores Separados por Comas. Formato ' +
    'de archivo de texto plano para tablas; cada línea es una fila y las ' +
    'columnas se separan con comas. Excel y Google Sheets lo abren nativo.',
  dashboard:
    'Dashboard — Panel de control. Vista resumen con los indicadores y ' +
    'datos más importantes para tomar decisiones rápidas, sin tener que ' +
    'navegar por todas las pantallas del sistema.',
  superadmin:
    'Superadmin — Rol con acceso total al sistema. Es el dueño de Vera y ' +
    'puede ver/gestionar todas las inmobiliarias y constructoras clientes ' +
    'desde un solo panel.',
  admin:
    'Admin — Rol del cliente que administra la cuenta de su empresa. Tiene ' +
    'acceso a todos los proyectos, casos, equipo y configuración de su ' +
    'inmobiliaria o constructora. Solo hay un admin por cuenta.',
  log:
    'Log — Registro técnico de eventos. Lista cronológica de las acciones ' +
    'que ocurrieron en el sistema (logins, errores, llamadas a la IA, etc.) ' +
    'útil para soporte y auditoría.',
  prompt:
    'Prompt — Instrucción que se le da a la IA. Es el texto base que define ' +
    'el comportamiento de Vera: tono, alcance, qué puede hacer y qué no. ' +
    'Cambiar el prompt cambia cómo responde el modelo.',
  webauthn:
    'WebAuthn (Web Authentication) — Estándar para login con biométricos: ' +
    'huella, Face ID, Touch ID o llaves físicas. Más seguro que password y ' +
    'el dato biométrico nunca sale del dispositivo.',
  push:
    'Push notification — Notificación push. Mensaje que llega al dispositivo ' +
    'aunque la app no esté abierta (como las notificaciones del celular). ' +
    'Útil para alertar de un evento crítico en tiempo real.',
  storage:
    'Storage — Almacenamiento de archivos en la nube. Donde se guardan ' +
    'fotos, planos, contratos y otros documentos del sistema.',
  backup:
    'Backup — Respaldo. Copia de seguridad de los datos por si algo sale ' +
    'mal y hay que volver atrás.',
  tokens:
    'Tokens — Unidades de texto que consume la IA. Cada palabra o trozo de ' +
    'palabra cuenta como uno o varios tokens; se cobra por miles de tokens ' +
    'de entrada (input) y de salida (output) que procesa el modelo.',
  endpoint:
    'Endpoint — URL específica de la API donde se hace una petición. Cada ' +
    'función del sistema (login, enviar email, consultar IA) tiene su propio ' +
    'endpoint con un nombre técnico, p.ej. /api/vera-reply.',
  api:
    'API (Application Programming Interface) — Interfaz de Programación. ' +
    'Conjunto de endpoints que el frontend usa para hablar con el servidor.',
  rls:
    'RLS (Row-Level Security) — Seguridad a Nivel de Fila. Reglas en la base ' +
    'de datos que controlan qué filas puede ver/modificar cada usuario según ' +
    'su rol e inmobiliaria. Garantiza que un cliente nunca vea data de otro.',

  // ── Regulación chilena ────────────────────────────────────────────────
  cchc:
    'CChC (Cámara Chilena de la Construcción) — Gremio que agrupa a las ' +
    'empresas constructoras e inmobiliarias chilenas. Publica el manual de ' +
    'estándares de calidad de viviendas.',
  lguc:
    'LGUC (Ley General de Urbanismo y Construcciones) — Marco legal que ' +
    'rige la construcción y urbanismo en Chile. Define plazos y obligaciones ' +
    'de postventa de las inmobiliarias.',
  oguc:
    'OGUC (Ordenanza General de Urbanismo y Construcciones) — Reglamento ' +
    'que detalla cómo aplicar la LGUC en obras y proyectos.',
};
