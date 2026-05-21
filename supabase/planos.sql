-- ============================================================
-- Módulo: Repositorio de Planos
-- Parte 1 — Backend (tabla + RLS + Storage bucket)
-- ============================================================
--
-- Decisiones de esquema:
--  - proyecto_edificio (text) en vez de proyecto_id: alineado con el campo
--    existente en `viviendas`. Cuando se normalice a una tabla `proyectos`
--    con FK, se migra.
--  - vivienda_id NULL = plano de espacio común del proyecto (los 14 CChC).
--  - subtipo_cchc = slug del catálogo CATALOGO_CCHC (ver src/lib/planosCatalogoCchc.js).
--    Solo tiene sentido cuando tipo = 'cchc' y vivienda_id es NULL.
--  - Un plano puede tener num_paginas y tamano_bytes nullable: se completan al
--    primer render desde el visor.
-- ============================================================

create table if not exists public.planos (
  id uuid primary key default gen_random_uuid(),
  inmobiliaria_id uuid not null references public.inmobiliarias(id) on delete cascade,
  proyecto_edificio text,
  vivienda_id uuid references public.viviendas(id) on delete set null,
  categoria text not null,
  tipo text not null check (tipo in ('cchc','privado')),
  subtipo_cchc text,
  nombre text not null,
  descripcion text,
  version text,
  fecha_entrega date,
  storage_path text not null,
  tamano_bytes bigint,
  num_paginas integer,
  created_at timestamptz default now(),
  created_by uuid references auth.users(id) on delete set null
);

create index if not exists idx_planos_vivienda
  on public.planos(vivienda_id) where vivienda_id is not null;
create index if not exists idx_planos_proyecto_comun
  on public.planos(inmobiliaria_id, proyecto_edificio) where vivienda_id is null;
create index if not exists idx_planos_subtipo
  on public.planos(inmobiliaria_id, proyecto_edificio, subtipo_cchc) where subtipo_cchc is not null;

alter table public.planos enable row level security;

-- ─────────────────────────────────────────────
-- RLS
-- ─────────────────────────────────────────────
-- El resto del schema.sql hoy usa "acceso público" para la demo sin auth.
-- Aquí partimos con RLS estricta por inmobiliaria para no exponer planos
-- (documentos técnicos sensibles) entre clientes cuando la demo pase a multi-tenant.
-- Si durante la demo el panel opera sin auth, se puede agregar temporalmente
-- una policy "acceso público planos" — pero la estricta queda como default.

drop policy if exists "ejecutivos_leen_planos" on public.planos;
create policy "ejecutivos_leen_planos" on public.planos
  for select using (
    inmobiliaria_id in (
      select e.inmobiliaria_id from public.ejecutivos e where e.id = auth.uid()
    )
  );

drop policy if exists "ejecutivos_escriben_planos" on public.planos;
create policy "ejecutivos_escriben_planos" on public.planos
  for all using (
    inmobiliaria_id in (
      select e.inmobiliaria_id from public.ejecutivos e where e.id = auth.uid()
    )
  ) with check (
    inmobiliaria_id in (
      select e.inmobiliaria_id from public.ejecutivos e where e.id = auth.uid()
    )
  );

-- TODO (V2 – auth de propietarios):
-- Cuando exista `propietarios.user_id` (o tabla `usuarios_propietarios`),
-- habilitar esta policy para que cada propietario vea sus planos + los comunes
-- de su proyecto.
--
-- create policy "propietarios_ven_sus_planos" on public.planos
--   for select using (
--     vivienda_id in (
--       select v.id from public.viviendas v
--       join public.propietarios p on p.vivienda_id = v.id
--       where p.user_id = auth.uid()
--     )
--     or (
--       vivienda_id is null
--       and proyecto_edificio in (
--         select v.proyecto_edificio from public.viviendas v
--         join public.propietarios p on p.vivienda_id = v.id
--         where p.user_id = auth.uid()
--       )
--     )
--   );

-- ─────────────────────────────────────────────
-- Storage bucket (crear manualmente en Supabase Dashboard una sola vez)
-- ─────────────────────────────────────────────
-- Nombre: planos · Privado (public = false)
-- Tamaño máximo por archivo: 50 MB
-- MIME types permitidos: application/pdf
--
-- Estructura de paths:
--   {inmobiliaria_id}/{proyecto_edificio_slug}/comunes/{plano_id}.pdf
--   {inmobiliaria_id}/{proyecto_edificio_slug}/vivienda_{id}/{plano_id}.pdf

-- Policies de storage.objects (aplicar después de crear el bucket):

drop policy if exists "ejecutivos_leen_storage_planos" on storage.objects;
create policy "ejecutivos_leen_storage_planos" on storage.objects
  for select using (
    bucket_id = 'planos'
    and (storage.foldername(name))[1] in (
      select e.inmobiliaria_id::text from public.ejecutivos e where e.id = auth.uid()
    )
  );

drop policy if exists "ejecutivos_escriben_storage_planos" on storage.objects;
create policy "ejecutivos_escriben_storage_planos" on storage.objects
  for insert with check (
    bucket_id = 'planos'
    and (storage.foldername(name))[1] in (
      select e.inmobiliaria_id::text from public.ejecutivos e where e.id = auth.uid()
    )
  );

drop policy if exists "ejecutivos_borran_storage_planos" on storage.objects;
create policy "ejecutivos_borran_storage_planos" on storage.objects
  for delete using (
    bucket_id = 'planos'
    and (storage.foldername(name))[1] in (
      select e.inmobiliaria_id::text from public.ejecutivos e where e.id = auth.uid()
    )
  );
