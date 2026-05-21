-- ============================================================
-- Sprint 6 — Cotización antes de OT
-- Correr en SQL Editor de Supabase: https://supabase.com/dashboard
-- ============================================================

-- 1. Permitir nuevos estados en casos_postventa
ALTER TABLE public.casos_postventa
  DROP CONSTRAINT IF EXISTS casos_postventa_estado_check;

ALTER TABLE public.casos_postventa
  ADD CONSTRAINT casos_postventa_estado_check
  CHECK (estado IN (
    'Abierta',
    'Asignada',
    'Visita programada',
    'En diagnóstico',
    'Cotización pendiente',
    'Cotización rechazada',
    'OT emitida',
    'En ejecución',
    'QC pendiente',
    'QC rechazado',
    'Entrega pendiente',
    'Resuelta',
    'Cerrada',
    'No aplica en terreno',
    'Rechazada'
  ));

-- 2. Columnas para cotización
ALTER TABLE public.casos_postventa
  ADD COLUMN IF NOT EXISTS cotizacion_costo_clp        numeric(12,0),
  ADD COLUMN IF NOT EXISTS cotizacion_detalle          text,
  ADD COLUMN IF NOT EXISTS cotizacion_fecha            timestamptz,
  ADD COLUMN IF NOT EXISTS cotizacion_aprobada         boolean,         -- null = pendiente
  ADD COLUMN IF NOT EXISTS cotizacion_revisada_fecha   timestamptz,
  ADD COLUMN IF NOT EXISTS cotizacion_obs_admin        text;            -- motivo si se rechaza
