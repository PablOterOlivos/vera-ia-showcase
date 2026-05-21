-- ============================================================
-- Vera.ia — Índices para el chain de RLS multi-tenant
-- ============================================================
-- Contexto:
--   Las policies de rls_hardening_legacy.sql usan subqueries en cascada
--   para tablas que no tienen inmobiliaria_id directo:
--
--     propietarios.vivienda_id        → viviendas (filtra por inmobiliaria_id)
--     solicitudes.vivienda_id          → viviendas
--     casos_postventa.vivienda_id      → viviendas
--     agenda_supervisores.propietario_id → propietarios → viviendas
--     recordatorios.propietario_id     → propietarios → viviendas
--
--   Sin índices en las columnas de join, cada query paga un seq scan del
--   otro tenant y se nota con >1 tenant o miles de filas. Con índices,
--   Postgres hace semi-join en milisegundos.
--
-- Idempotente: CREATE INDEX IF NOT EXISTS.
-- ============================================================

-- Base de la cadena: viviendas filtra por tenant
CREATE INDEX IF NOT EXISTS idx_viviendas_inmobiliaria
  ON public.viviendas(inmobiliaria_id);

-- propietarios → viviendas (usado por agenda_supervisores y recordatorios
-- que atraviesan propietarios antes de llegar a vivienda)
CREATE INDEX IF NOT EXISTS idx_propietarios_vivienda
  ON public.propietarios(vivienda_id);

-- agenda_supervisores.propietario_id → propietarios
CREATE INDEX IF NOT EXISTS idx_agenda_propietario
  ON public.agenda_supervisores(propietario_id);

-- recordatorios.propietario_id → propietarios
CREATE INDEX IF NOT EXISTS idx_recordatorios_propietario
  ON public.recordatorios(propietario_id);

-- ejecutivos: el auth hook busca por id (PK, ya indexado) pero algunas
-- views listan ejecutivos del mismo tenant.
CREATE INDEX IF NOT EXISTS idx_ejecutivos_inmobiliaria
  ON public.ejecutivos(inmobiliaria_id);


-- ──────────────────────────────────────────────────────────────
-- Verificación post-aplicación
-- ──────────────────────────────────────────────────────────────
-- Listar los índices creados por este archivo:
--
--   select tablename, indexname
--   from pg_indexes
--   where schemaname = 'public'
--     and indexname in (
--       'idx_viviendas_inmobiliaria',
--       'idx_propietarios_vivienda',
--       'idx_agenda_propietario',
--       'idx_recordatorios_propietario',
--       'idx_ejecutivos_inmobiliaria'
--     )
--   order by tablename;
--
-- Probar el plan de una query con RLS chain (debería usar Index Scan,
-- no Seq Scan):
--
--   explain (analyze, buffers)
--   select * from public.agenda_supervisores limit 100;
