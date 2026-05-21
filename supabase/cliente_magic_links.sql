-- ============================================================
-- Vera.ia — Magic links para login de clientes (propietarios)
-- Sprint 7 · PR 1 — backend de autenticación cliente
-- ============================================================
--
-- Flujo:
--   1. Cliente ingresa RUT en /cliente/login
--   2. /api/cliente/solicitar-link valida RUT en tabla `clientes` y genera
--      una fila en `cliente_magic_links` con token único + expires_at = now+15min
--   3. Resend manda email al `clientes.email` con link tipo
--      https://ia-vera.com/cliente/auth?t=<token>
--   4. Al consumir, /api/cliente/verificar-token marca used_at = now() y
--      retorna un JWT firmado con CLIENTE_JWT_SECRET (exp 30 días).
--
-- Seguridad:
--   - RLS bloquea TODO acceso desde el browser. Solo el service role
--     (endpoints serverless con SUPABASE_SERVICE_ROLE_KEY) puede leer/escribir.
--   - Tokens son single-use (used_at) y expiran en 15 min.
--   - Se guardan IPs y user agent para auditoría.

create table if not exists cliente_magic_links (
  token         text primary key,
  cliente_id    uuid not null references clientes(id) on delete cascade,
  expires_at    timestamptz not null,
  used_at       timestamptz,
  created_at    timestamptz not null default now(),
  -- Auditoría
  ip_solicitud  inet,
  ip_consumo    inet,
  user_agent    text
);

-- Índice para limpieza periódica de tokens expirados/no usados
create index if not exists cliente_magic_links_expires_idx
  on cliente_magic_links(expires_at)
  where used_at is null;

-- Índice para lookup rápido por cliente (si queremos rate-limit por cliente)
create index if not exists cliente_magic_links_cliente_id_idx
  on cliente_magic_links(cliente_id, created_at desc);

-- RLS: bloqueado por default. Solo service role (bypassa RLS) puede tocar.
alter table cliente_magic_links enable row level security;

-- No creamos ninguna policy: sin policies, los roles `anon` y `authenticated`
-- no pueden ni leer ni escribir. Solo el service role bypasses RLS.
