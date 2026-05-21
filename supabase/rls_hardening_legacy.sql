-- ============================================================
-- Vera.ia — Endurecer RLS en tablas legacy
-- ============================================================
-- Contexto:
--   Después de rls_jwt_claims.sql las tablas `planos` y
--   `storage.objects` ya filtran por `current_inmobiliaria_id()`.
--
--   Pero las tablas viejas (viviendas, propietarios, solicitudes,
--   ejecutivos, casos_postventa, agenda_supervisores, recordatorios,
--   inmobiliarias, mantencion_tipos) seguían con policies
--   `acceso público … using (true)` del modo demo.
--
--   Esto significaba que cualquiera con la anon key (que está en
--   el bundle público de React) podía leer y escribir datos de
--   TODAS las inmobiliarias. Hoy cerramos eso.
--
-- Requiere:
--   rls_jwt_claims.sql aplicado y el hook `custom_access_token_hook`
--   habilitado en Authentication → Hooks. Si no, queda todo bloqueado.
-- ============================================================

-- ──────────────────────────────────────────────────────────────
-- 1. DROP de todas las policies "acceso público ..." y anteriores
-- ──────────────────────────────────────────────────────────────

-- inmobiliarias
drop policy if exists "acceso público inmobiliarias" on public.inmobiliarias;

-- viviendas
drop policy if exists "acceso público viviendas"    on public.viviendas;

-- propietarios
drop policy if exists "acceso público propietarios" on public.propietarios;

-- solicitudes
drop policy if exists "acceso público solicitudes"                   on public.solicitudes;
drop policy if exists "ejecutivo ve solicitudes de su inmobiliaria"  on public.solicitudes;

-- ejecutivos
drop policy if exists "ejecutivo ve su perfil" on public.ejecutivos;

-- casos_postventa
drop policy if exists "acceso público casos_postventa" on public.casos_postventa;

-- agenda_supervisores
drop policy if exists "acceso público agenda"                       on public.agenda_supervisores;
drop policy if exists "ejecutivo ve agenda de su inmobiliaria"      on public.agenda_supervisores;

-- recordatorios (puede o no tener RLS activo)
-- mantencion_tipos (RLS off hoy)


-- ──────────────────────────────────────────────────────────────
-- 2. Asegurar RLS habilitado en todas
-- ──────────────────────────────────────────────────────────────

alter table public.inmobiliarias       enable row level security;
alter table public.viviendas           enable row level security;
alter table public.propietarios        enable row level security;
alter table public.solicitudes         enable row level security;
alter table public.ejecutivos          enable row level security;
alter table public.casos_postventa     enable row level security;
alter table public.agenda_supervisores enable row level security;
alter table public.recordatorios       enable row level security;
alter table public.mantencion_tipos    enable row level security;


-- ──────────────────────────────────────────────────────────────
-- 3. Policies nuevas: filtran por claim JWT
-- ──────────────────────────────────────────────────────────────
-- Patrón:
--   · Tablas con `inmobiliaria_id` directo → comparan contra
--     public.current_inmobiliaria_id() (helper creado en
--     rls_jwt_claims.sql).
--   · Tablas sin la columna pero con `vivienda_id` → subquery a
--     viviendas. Postgres aplica recursivamente la policy de
--     viviendas, así que el filtro se mantiene.
--   · Tablas con `propietario_id` → subquery a propietarios.

-- inmobiliarias: cada tenant ve sólo su propia fila
create policy "inmobiliarias_self" on public.inmobiliarias
  for all to authenticated
  using      (id = public.current_inmobiliaria_id())
  with check (id = public.current_inmobiliaria_id());

-- viviendas: filtro directo
create policy "viviendas_same_tenant" on public.viviendas
  for all to authenticated
  using      (inmobiliaria_id = public.current_inmobiliaria_id())
  with check (inmobiliaria_id = public.current_inmobiliaria_id());

-- ejecutivos: ve a todos los ejecutivos de su misma inmobiliaria
-- (incluye su propio perfil). Suficiente para el login y para
-- listas de asignación.
create policy "ejecutivos_same_tenant" on public.ejecutivos
  for all to authenticated
  using      (inmobiliaria_id = public.current_inmobiliaria_id())
  with check (inmobiliaria_id = public.current_inmobiliaria_id());

-- propietarios: vía vivienda_id → viviendas (policy recursiva)
create policy "propietarios_same_tenant" on public.propietarios
  for all to authenticated
  using (
    vivienda_id in (select id from public.viviendas)
  )
  with check (
    vivienda_id in (select id from public.viviendas)
  );

-- solicitudes: vía vivienda_id
create policy "solicitudes_same_tenant" on public.solicitudes
  for all to authenticated
  using (
    vivienda_id in (select id from public.viviendas)
  )
  with check (
    vivienda_id in (select id from public.viviendas)
  );

-- casos_postventa: vía vivienda_id
create policy "casos_postventa_same_tenant" on public.casos_postventa
  for all to authenticated
  using (
    vivienda_id in (select id from public.viviendas)
  )
  with check (
    vivienda_id in (select id from public.viviendas)
  );

-- agenda_supervisores: vía propietario → vivienda
-- (la policy de propietarios ya filtra por inmobiliaria)
create policy "agenda_same_tenant" on public.agenda_supervisores
  for all to authenticated
  using (
    propietario_id in (select id from public.propietarios)
  )
  with check (
    propietario_id in (select id from public.propietarios)
  );

-- recordatorios: vía propietario → vivienda
create policy "recordatorios_same_tenant" on public.recordatorios
  for all to authenticated
  using (
    propietario_id in (select id from public.propietarios)
  )
  with check (
    propietario_id in (select id from public.propietarios)
  );

-- mantencion_tipos: catálogo shared (no tiene inmobiliaria_id).
-- Lectura permitida a cualquier autenticado. Escritura bloqueada
-- desde RLS (sólo service_role o postgres pueden modificar).
create policy "mantencion_tipos_read_all" on public.mantencion_tipos
  for select to authenticated
  using (true);


-- ──────────────────────────────────────────────────────────────
-- 4. Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- Listar policies activas en todas las tablas relevantes:
--
--   select tablename, policyname, cmd, roles
--   from pg_policies
--   where schemaname = 'public'
--     and tablename in (
--       'inmobiliarias','viviendas','propietarios','solicitudes',
--       'ejecutivos','casos_postventa','agenda_supervisores',
--       'recordatorios','mantencion_tipos','planos'
--     )
--   order by tablename, policyname;
--
-- Contar filas visibles como el rol `authenticated` actual:
--
--   select count(*) from public.viviendas;    -- debe ser > 0 si estás logueado
--   select count(*) from public.propietarios; -- idem
--
-- Simular rol anon (debería dar 0):
--
--   set local role anon;
--   select count(*) from public.viviendas;
--   reset role;


-- ──────────────────────────────────────────────────────────────
-- ROLLBACK (no correr salvo que haga falta volver atrás)
-- ──────────────────────────────────────────────────────────────
-- drop policy if exists "inmobiliarias_self"            on public.inmobiliarias;
-- drop policy if exists "viviendas_same_tenant"         on public.viviendas;
-- drop policy if exists "ejecutivos_same_tenant"        on public.ejecutivos;
-- drop policy if exists "propietarios_same_tenant"      on public.propietarios;
-- drop policy if exists "solicitudes_same_tenant"       on public.solicitudes;
-- drop policy if exists "casos_postventa_same_tenant"   on public.casos_postventa;
-- drop policy if exists "agenda_same_tenant"            on public.agenda_supervisores;
-- drop policy if exists "recordatorios_same_tenant"     on public.recordatorios;
-- drop policy if exists "mantencion_tipos_read_all"     on public.mantencion_tipos;
--
-- create policy "acceso público inmobiliarias" on public.inmobiliarias for all using (true);
-- create policy "acceso público viviendas"     on public.viviendas     for all using (true);
-- create policy "acceso público propietarios"  on public.propietarios  for all using (true);
-- create policy "acceso público solicitudes"   on public.solicitudes   for all using (true);
-- create policy "acceso público casos_postventa" on public.casos_postventa for all using (true);
-- create policy "acceso público agenda"        on public.agenda_supervisores for all using (true);
-- alter table public.mantencion_tipos disable row level security;
-- alter table public.recordatorios    disable row level security;
