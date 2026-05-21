# Vera.ia

> **Postventa inmobiliaria con IA — resuelve reclamos antes de que se conviertan en problemas.**

Vera.ia es un SaaS chileno que automatiza el ciclo de postventa de inmobiliarias y
constructoras: clasifica reportes con IA, asigna especialistas, coordina visitas
técnicas, valida calidad con fotos antes/después y genera informes ejecutivos con
benchmark vs la industria CChC.

🌐 **En producción:** [ia-vera.com](https://ia-vera.com)
📊 **Piloto activo:** 1 cliente · 60 viviendas · 145 casos · arranque junio 2026

---

## El problema

| Dato | Fuente |
|---|---|
| **57%** satisfacción promedio postventa en Chile | CChC 2024 |
| **~45%** tasa de "corresponde garantía" — el resto se rechaza con fricción | PlanOK Q2 2025 |
| **+2 hrs** promedio para resolver un reclamo crítico sin sistema | Cadem 5C 2026 |

La postventa es la última oportunidad de fidelizar — o el primer paso para perder al cliente.

---

## Lo que hace Vera

```
┌──────────────────────────────────────────────────────────────┐
│  PROCESO COMPLETO · 8 FASES                                  │
│                                                               │
│  1. Onboarding  →  2. Activación  →  3. Reporte (IA)  →  ... │
│  ...  →  4. Triaje  →  5. Visita (IA)  →  6. Cierre  →  ...  │
│  ...  →  7. Mantenciones (IA)  →  8. Mejora continua (IA)    │
└──────────────────────────────────────────────────────────────┘
```

Las fases marcadas con `(IA)` usan modelos Claude:

- **Reporte**: `claude-haiku-4-5` clasifica el caso del propietario en 1 de 14
  categorías según LGUC art. 18 y lo asigna al especialista correcto
- **Visita**: `claude-sonnet-4-6 Vision` evalúa las fotos antes/después de la
  reparación y aprueba o rechaza la mantención
- **Mantenciones**: Vera Vision revisa las fotos del propietario cuando ejecuta
  una mantención preventiva del manual CCHC
- **Mejora continua**: `claude-haiku-4-5` analiza el histórico de casos y genera
  recomendaciones ejecutivas para gerencia

---

## Arquitectura

```
┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐
│   React PWA     │  │   Vercel        │  │   Supabase      │
│   (frontend)    │──│   serverless    │──│   Postgres +    │
│                 │  │   functions     │  │   Auth + RLS +  │
└─────────────────┘  └─────────────────┘  │   Storage       │
                            │              └─────────────────┘
                            │
                            ▼
                     ┌─────────────────┐
                     │   Anthropic     │
                     │   Claude API    │
                     │   (Haiku +      │
                     │    Sonnet 4.6)  │
                     └─────────────────┘
```

### Stack

| Capa | Tecnología | Por qué |
|---|---|---|
| **Frontend** | React 18 (CRA) | App web instalable, móvil-first, modo oscuro nativo |
| **Hosting** | Vercel | Deploy en <60s, edge global, Hobby tier alcanza para piloto |
| **Backend** | Vercel serverless functions (Node.js) | Sin servidor que mantener, autoscale |
| **Base de datos** | Supabase Postgres | PostgreSQL real con Row-Level Security multitenant |
| **Auth** | Supabase Auth (magic link) | Sin contraseñas. WebAuthn/Face ID en cliente. |
| **Storage** | Supabase Storage | Fotos antes/después, planos, EETT, documentos del proyecto |
| **IA** | Anthropic Claude 4.5/4.6 | Sonnet Vision para fotos, Haiku para clasificación |
| **Correo** | Resend | Dominio verificado, DKIM/DMARC, plantillas por inmobiliaria |

---

## Perfiles de usuario

Vera tiene 6 roles con interfaces distintas:

| Rol | Dispositivo | Vista principal |
|---|---|---|
| 🏠 **Propietario** | Móvil | KPIs de su vivienda, garantías LGUC, reportar por chat, manual CCHC |
| 🧑‍🔧 **Supervisor** | Móvil | Cola de casos, agenda diaria, validación QC, Vera Asistente |
| 🔨 **Maestro** | Móvil | OTs activas, QR para validar identidad con propietario, fotos |
| 📊 **Gerencia** | Móvil | KPIs ejecutivos, funnel, benchmark CChC, informes IA |
| 👔 **Admin inmobiliaria** | Desktop | Dashboard, casos, cotizaciones, equipo, configuración |
| 🛡 **Superadmin Vera** | Desktop | Métricas SaaS, todos los clientes, compliance dashboard |

---

## Highlights del código

- **Row-Level Security multitenant**: cada inmobiliaria solo ve sus datos.
  Las policies viven en [`supabase/migrations/rls_hardening_legacy.sql`](supabase/migrations/rls_hardening_legacy.sql)
  y [`rls_jwt_claims.sql`](supabase/migrations/rls_jwt_claims.sql).
- **Prompt caching de Anthropic**: los prompts del sistema (SYSTEM_PROMPT) son
  estáticos y se cachean con `cache_control: ephemeral`, reduciendo costo de
  input al 10% en bursts. Ver [`api/clasificar.js`](api/clasificar.js).
- **Funciones SECURITY DEFINER con search_path explícito**: previene
  inyección via search_path en cron jobs. Ver migrations.
- **Service Worker con versionado**: invalida cache al deploy para evitar
  bundles viejos. Ver [`public/service-worker.js`](public/service-worker.js).
- **WebAuthn / Face ID**: el cliente puede autenticarse con biometría.
  La clave privada nunca sale del dispositivo (cumple Ley 21.719 chilena).

---

## Cumplimiento legal

| Norma | Cobertura |
|---|---|
| **LGUC art. 18** | Plazos de garantía nativos en la BD (10 / 5 / 3 años) y evaluación automática por caso |
| **Ley 19.628 Chile** | Política de privacidad firmada, anonimización post-cierre, exportación estructurada |
| **GDPR Art. 17/18** | "Derecho al olvido" y "limitación de procesamiento" desde el portal del cliente con 1 clic |
| **Ley 21.719 Chile** | Datos biométricos nunca salen del dispositivo (WebAuthn) |
| **ISO 27001 + NIS2** | Tablero interno mide cumplimiento contra estándares europeos |

El tablero de seguridad mide en vivo: **87% cumplimiento** (16 controles OK, 1 parcial, 2 pendientes, 1 N/A).

---

## Estructura del repositorio

```
vera-ia-showcase/
├── src/                       # App React (251 archivos)
│   ├── components/
│   │   ├── admin/             # Panel del admin de la inmobiliaria
│   │   ├── cliente/           # Portal del propietario
│   │   ├── gerencia/          # Vista ejecutiva
│   │   ├── maestro/           # App del maestro en terreno
│   │   ├── supervisor/        # Coordinación de cuadrillas
│   │   ├── superadmin/        # Vera.ia superadmin
│   │   └── shared/            # Componentes compartidos
│   └── context/               # React contexts (auth por rol)
├── api/                       # Serverless functions (26 endpoints)
│   ├── clasificar.js          # IA clasifica reportes (Haiku)
│   ├── evaluar-mantencion.js  # IA evalúa fotos antes/después (Vision)
│   ├── premium-sugerencias.js # IA genera informe ejecutivo
│   ├── admin/users.js         # Magic links, gestión de equipos
│   └── _lib/                  # Auth guards, logging, prompt caching
├── supabase/
│   └── migrations/            # Schema + RLS policies
├── public/                    # Estáticos, manifest, service worker
├── prompts/                   # 🔒 IP protegida (placeholders en este mirror)
└── vercel.json                # Config Vercel
```

---

## Modelo de negocio

**SaaS por inmobiliaria — UF 8 / proyecto / mes** (precio de lista) con
descuento por volumen (UF 6-7.5 para 2+ proyectos). Setup fee one-time
UF 15-30. Contrato anual renovable.

| Métrica | Valor |
|---|---|
| **CAC** | USD 800 — ciclo de venta corto |
| **LTV** | USD 4.800 — contrato 12m + churn bajo en B2B |
| **LTV / CAC** | **6×** (benchmark saludable >3×) |
| **Payback** | 4 meses |

**Tamaño de mercado Chile:** 434 inmobiliarias + 182 constructoras → ~1.500
proyectos activos → ~USD 1.7M MRR potencial a captura 100%. **SOM Año 3:
USD 1M ARR** (5% penetración).

---

## Estado del piloto

| Hito | Estado |
|---|---|
| Cliente piloto firmado | ✅ Empresa Constructora del Norte Grande SA |
| Datos operacionales del cliente | ✅ 60 viviendas, 60 propietarios, 8 ejecutivos |
| Onboarding completo | ✅ 6/6 hitos cerrados |
| DPA + contrato piloto firmados | ✅ |
| 8 documentos técnicos cargados | ✅ |
| Magic links del equipo enviados | 🟡 3/8 enviados |
| Arranque oficial | 📅 1 de junio 2026 |
| Decisión piloto → contrato 3 años | 📅 1 de diciembre 2026 |

---

## Equipo

**Pablo Otero** — Founder · `potero@uc.cl`
**Claudio Covacevich** — CEO & Co-founder · `claudio@ia-vera.com`

Construido con Claude Code (asistente de programación de Anthropic) como
co-pilot técnico. El producto fue diseñado y dirigido por founders
no-programadores, demostrando que la era de los SaaS construidos sin equipo
de ingeniería tradicional ya está aquí.

---

## Cómo correr localmente

```bash
# 1. Instalar dependencias
npm install

# 2. Configurar variables de entorno
cp .env.local.example .env.local
# Editar .env.local con tus credenciales de Supabase + Anthropic

# 3. Correr en modo dev
npm start         # frontend React en localhost:3000
vercel dev        # serverless functions en localhost:3000/api/*

# 4. Build de producción
npm run build
```

⚠️ Este mirror **no incluye los prompts del sistema** (carpeta `prompts/`
tiene placeholders). Para acceso al repo completo bajo NDA, contactar
`claudio@ia-vera.com`.

---

## Licencia

Código propietario · todos los derechos reservados © Vera.ia 2026.

Este mirror público se distribuye únicamente con fines de evaluación
para postulaciones (CORFO Eleva tu Startup, fondos pre-semilla, programas
de aceleración). No autorizado para uso comercial.
