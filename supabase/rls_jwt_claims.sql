-- ============================================================
-- Vera.ia — RLS multi-tenant vía JWT custom claims
-- ============================================================
-- Contexto:
--   Hasta hoy las policies de `planos` hacían un subselect a `ejecutivos`
--   por cada check de RLS:
--       inmobiliaria_id in (select e.inmobiliaria_id
--                           from public.ejecutivos e
--                           where e.id = auth.uid())
--   Funciona, pero pega `ejecutivos` en cada query y no escala.
--
--   Este archivo migra a un patrón más rápido: se inyecta `inmobiliaria_id`
--   como custom claim dentro del JWT al momento de emitir el token
--   (Auth Hook "custom_access_token"), y las policies leen ese claim
--   directamente. Cero joins en la hot path.
--
-- Cómo aplicarlo:
--   1. Correr este SQL completo en Supabase → SQL Editor (modo postgres).
--   2. Dashboard → Authentication → Hooks → Customize Access Token →
--      seleccionar `public.custom_access_token_hook` y activar.
--   3. Los tokens emitidos DESPUÉS del paso 2 ya traen el claim. Los
--      ejecutivos actualmente loggeados deben hacer logout/login para
--      refrescar el token (o esperar al próximo refresh automático).
--
-- Rollback:
--   El bloque final de este archivo tiene el rollback comentado. Si hay
--   que volver atrás: desactivar el hook en Dashboard, y correr ese bloque.
-- ============================================================


-- ──────────────────────────────────────────────────────────────
-- 1. Auth Hook: inyecta inmobiliaria_id en el JWT
-- ──────────────────────────────────────────────────────────────
-- Supabase espera una función con firma fija:
--   (event jsonb) → jsonb
-- `event.user_id` es el auth.uid del usuario que está por recibir token.
-- `event.claims` son los claims del JWT que Supabase va a firmar.
-- Devolvemos el event con `claims` extendido.

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user_id       uuid := (event ->> 'user_id')::uuid;
  v_inmobiliaria  uuid;
  v_rol           text;
  v_claims        jsonb;
begin
  -- Buscamos al ejecutivo. Convención actual: ejecutivos.id = auth.uid().
  -- Si en el futuro se usa ejecutivos.user_id, se agrega el OR.
  select e.inmobiliaria_id, coalesce(e.rol, 'ejecutivo')
    into v_inmobiliaria, v_rol
  from public.ejecutivos e
  where e.id = v_user_id
  limit 1;

  v_claims := event -> 'claims';

  if v_inmobiliaria is not null then
    v_claims := jsonb_set(v_claims, '{inmobiliaria_id}', to_jsonb(v_inmobiliaria::text));
    v_claims := jsonb_set(v_claims, '{user_role}',       to_jsonb(v_rol));
  else
    -- Usuario sin ejecutivo asociado (ej: propietario futuro, o admin interno).
    -- Se deja el claim nulo; las policies descartan ese caso.
    v_claims := jsonb_set(v_claims, '{inmobiliaria_id}', 'null'::jsonb);
    v_claims := jsonb_set(v_claims, '{user_role}',       '"anon"'::jsonb);
  end if;

  return jsonb_set(event, '{claims}', v_claims);
end;
$$;

-- Supabase Auth corre el hook con el rol `supabase_auth_admin`.
-- Necesita execute en la función y select en ejecutivos.
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from authenticated, anon, public;

grant select on public.ejecutivos to supabase_auth_admin;
grant usage  on schema public     to supabase_auth_admin;


-- ──────────────────────────────────────────────────────────────
-- 2. Helper: leer inmobiliaria_id desde el JWT de la sesión actual
-- ──────────────────────────────────────────────────────────────
-- Evita repetir la misma expresión en cada policy. `stable` permite
-- al planner cachear el resultado dentro de la query.

create or replace function public.current_inmobiliaria_id()
returns uuid
language sql
stable
as $$
  select nullif(auth.jwt() ->> 'inmobiliaria_id', '')::uuid;
$$;

grant execute on function public.current_inmobiliaria_id() to authenticated, anon;


-- ──────────────────────────────────────────────────────────────
-- 3. Policies nuevas: tabla `planos`
-- ──────────────────────────────────────────────────────────────

drop policy if exists "ejecutivos_leen_planos"    on public.planos;
drop policy if exists "ejecutivos_escriben_planos" on public.planos;

create policy "planos_select_same_tenant" on public.planos
  for select
  using (inmobiliaria_id = public.current_inmobiliaria_id());

create policy "planos_write_same_tenant" on public.planos
  for all
  using      (inmobiliaria_id = public.current_inmobiliaria_id())
  with check (inmobiliaria_id = public.current_inmobiliaria_id());


-- ──────────────────────────────────────────────────────────────
-- 4. Policies nuevas: storage.objects (bucket 'planos')
-- ──────────────────────────────────────────────────────────────
-- El path de cada objeto empieza con el inmobiliaria_id:
--   {inmobiliaria_id}/{proyecto_edificio_slug}/…
-- El claim del JWT se compara contra ese primer segmento (foldername[1]).

drop policy if exists "ejecutivos_leen_storage_planos"    on storage.objects;
drop policy if exists "ejecutivos_escriben_storage_planos" on storage.objects;
drop policy if exists "ejecutivos_borran_storage_planos"   on storage.objects;

create policy "storage_planos_select_same_tenant" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'planos'
    and (storage.foldername(name))[1] = (auth.jwt() ->> 'inmobiliaria_id')
  );

create policy "storage_planos_insert_same_tenant" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'planos'
    and (storage.foldername(name))[1] = (auth.jwt() ->> 'inmobiliaria_id')
  );

create policy "storage_planos_delete_same_tenant" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'planos'
    and (storage.foldername(name))[1] = (auth.jwt() ->> 'inmobiliaria_id')
  );


-- ──────────────────────────────────────────────────────────────
-- 5. (Opcional) Apagar el modo demo en las tablas viejas
-- ──────────────────────────────────────────────────────────────
-- Estas tablas hoy están wide-open por el modo demo:
--   inmobiliarias, viviendas, propietarios, solicitudes
-- Cuando migres a auth real, descomentar el bloque de abajo.
-- Nota: `inmobiliarias` no lleva `inmobiliaria_id` (es la propia tabla
-- tenant), se filtra por `id`.

-- drop policy if exists "acceso público inmobiliarias" on public.inmobiliarias;
-- drop policy if exists "acceso público viviendas"    on public.viviendas;
-- drop policy if exists "acceso público propietarios" on public.propietarios;
-- drop policy if exists "acceso público solicitudes"  on public.solicitudes;

-- create policy "inmobiliarias_self" on public.inmobiliarias
--   for all
--   using      (id = public.current_inmobiliaria_id())
--   with check (id = public.current_inmobiliaria_id());

-- create policy "viviendas_same_tenant" on public.viviendas
--   for all
--   using      (inmobiliaria_id = public.current_inmobiliaria_id())
--   with check (inmobiliaria_id = public.current_inmobiliaria_id());

-- Propietarios y solicitudes no llevan inmobiliaria_id directo —
-- se resuelve vía vivienda. Una opción es:
-- create policy "propietarios_same_tenant" on public.propietarios
--   for all
--   using (
--     vivienda_id in (
--       select id from public.viviendas
--       where inmobiliaria_id = public.current_inmobiliaria_id()
--     )
--   );
-- (análoga para solicitudes)


-- ──────────────────────────────────────────────────────────────
-- 6. Verificación rápida post-migración
-- ──────────────────────────────────────────────────────────────
-- Después de activar el hook y hacer logout/login, correr esto
-- como el usuario autenticado (desde el cliente) y debe devolver
-- el UUID de su inmobiliaria:
--
--   select public.current_inmobiliaria_id();
--
-- Y listar políticas activas en planos:
--
--   select policyname, cmd
--   from pg_policies
--   where schemaname = 'public' and tablename = 'planos';


-- ──────────────────────────────────────────────────────────────
-- ROLLBACK (no correr salvo que haga falta volver atrás)
-- ──────────────────────────────────────────────────────────────
-- drop policy if exists "planos_select_same_tenant" on public.planos;
-- drop policy if exists "planos_write_same_tenant"  on public.planos;
-- drop policy if exists "storage_planos_select_same_tenant" on storage.objects;
-- drop policy if exists "storage_planos_insert_same_tenant" on storage.objects;
-- drop policy if exists "storage_planos_delete_same_tenant" on storage.objects;
--
-- -- Restaurar las policies con subselect a ejecutivos:
-- create policy "ejecutivos_leen_planos" on public.planos
--   for select using (
--     inmobiliaria_id in (
--       select e.inmobiliaria_id from public.ejecutivos e where e.id = auth.uid()
--     )
--   );
-- create policy "ejecutivos_escriben_planos" on public.planos
--   for all
--   using      (inmobiliaria_id in (select e.inmobiliaria_id from public.ejecutivos e where e.id = auth.uid()))
--   with check (inmobiliaria_id in (select e.inmobiliaria_id from public.ejecutivos e where e.id = auth.uid()));
-- -- (análogas para storage.objects)
--
-- drop function if exists public.current_inmobiliaria_id();
-- drop function if exists public.custom_access_token_hook(jsonb);
