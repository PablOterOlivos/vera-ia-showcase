-- ── Vera.ia · Migración: columnas adicionales en viviendas ──────────────
-- Ejecutar en Supabase SQL Editor o Management API.
-- Todas las sentencias son idempotentes (ADD COLUMN IF NOT EXISTS).
--
-- Añade: ciudad, tipo, piso
-- Estos campos se usan en el Módulo 2 (Admin Proyectos y Viviendas).

-- Nota: tipo_vivienda ya existía en el esquema original.
-- Solo añadimos ciudad y piso (idempotente).
ALTER TABLE public.viviendas
  ADD COLUMN IF NOT EXISTS ciudad TEXT,
  ADD COLUMN IF NOT EXISTS piso   INTEGER;

COMMENT ON COLUMN public.viviendas.ciudad        IS 'Ciudad donde se ubica la vivienda';
COMMENT ON COLUMN public.viviendas.tipo_vivienda IS 'Tipo de unidad: depto, casa, oficina, bodega, estacionamiento, local, otro';
COMMENT ON COLUMN public.viviendas.piso          IS 'Número de piso (null = no aplica)';
