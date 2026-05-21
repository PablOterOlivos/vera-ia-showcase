-- ============================================================
-- Facturación por tier y monitoreo de consumo Claude
-- Correr en SQL Editor de Supabase: https://supabase.com/dashboard
-- ============================================================

-- 1. Tabla de planes/tiers de cobro
CREATE TABLE IF NOT EXISTS public.planes_consumo (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre              text NOT NULL UNIQUE,
  max_proyectos       integer,             -- NULL = sin límite
  max_unidades        integer,             -- NULL = sin límite
  precio_usd_mensual  numeric(10,2) NOT NULL,
  descripcion         text,
  activo              boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now()
);

-- Seeds iniciales (editables después en el panel admin)
INSERT INTO public.planes_consumo (nombre, max_proyectos, max_unidades, precio_usd_mensual, descripcion)
VALUES
  ('Starter',    3,     100,   50.00,  'Hasta 3 proyectos / 100 unidades'),
  ('Pro',        10,    500,   200.00, 'Hasta 10 proyectos / 500 unidades'),
  ('Enterprise', NULL,  NULL,  600.00, 'Sin límite. Precio referencia, puede cotizarse')
ON CONFLICT (nombre) DO NOTHING;

-- 2. Vincular inmobiliaria → plan
ALTER TABLE public.inmobiliarias
  ADD COLUMN IF NOT EXISTS plan_id uuid REFERENCES public.planes_consumo(id);

-- 3. Tabla de tipo de cambio mensual (admin lo setea cada mes)
CREATE TABLE IF NOT EXISTS public.tipo_cambio_mensual (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  anio        integer NOT NULL,
  mes         integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  usd_a_clp   numeric(10,2) NOT NULL,
  notas       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (anio, mes)
);

-- Seed con valor tentativo del mes en curso (editable)
INSERT INTO public.tipo_cambio_mensual (anio, mes, usd_a_clp, notas)
VALUES (EXTRACT(YEAR FROM now())::int, EXTRACT(MONTH FROM now())::int, 950.00, 'Valor tentativo, editar')
ON CONFLICT (anio, mes) DO NOTHING;

-- 4. Tabla de consumo de tokens (monitoreo interno, no facturación)
CREATE TABLE IF NOT EXISTS public.consumo_tokens (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inmobiliaria_id uuid REFERENCES public.inmobiliarias(id) ON DELETE SET NULL,
  endpoint        text NOT NULL,           -- 'vera-reply' | 'clasificar' | 'premium-sugerencias'
  modelo          text NOT NULL,           -- 'claude-sonnet-4-5' | 'claude-haiku-4-5-20251001' | etc.
  input_tokens    integer NOT NULL DEFAULT 0,
  output_tokens   integer NOT NULL DEFAULT 0,
  costo_usd       numeric(10,6) NOT NULL DEFAULT 0,
  caso_id         uuid REFERENCES public.casos_postventa(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_consumo_tokens_inm_fecha
  ON public.consumo_tokens (inmobiliaria_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_consumo_tokens_fecha
  ON public.consumo_tokens (created_at DESC);

-- 5. RLS — solo admins pueden ver/escribir (server-side usa service_role que bypassea RLS)
ALTER TABLE public.planes_consumo         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tipo_cambio_mensual    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consumo_tokens         ENABLE ROW LEVEL SECURITY;

-- Policy: admins (rol='admin' en ejecutivos) pueden todo
CREATE POLICY admin_all_planes          ON public.planes_consumo
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM ejecutivos WHERE id = auth.uid() AND rol = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM ejecutivos WHERE id = auth.uid() AND rol = 'admin'));

CREATE POLICY admin_all_tipo_cambio     ON public.tipo_cambio_mensual
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM ejecutivos WHERE id = auth.uid() AND rol = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM ejecutivos WHERE id = auth.uid() AND rol = 'admin'));

CREATE POLICY admin_read_consumo        ON public.consumo_tokens
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM ejecutivos WHERE id = auth.uid() AND rol = 'admin'));

-- Tip: asignar a las inmobiliarias existentes el plan Starter por default (editable después)
UPDATE public.inmobiliarias
SET plan_id = (SELECT id FROM planes_consumo WHERE nombre = 'Starter')
WHERE plan_id IS NULL;
