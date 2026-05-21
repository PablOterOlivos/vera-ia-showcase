-- ============================================================
-- Vera.ia — Migración Panel de Administración
-- ============================================================
-- Aplicar en Supabase → SQL Editor (modo postgres).
-- Idempotente: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE, etc.
--
-- ⚠ Después de aplicar: el usuario admin debe hacer logout/login
--   para que el JWT nuevo incluya user_role = 'admin'.
-- ============================================================


-- ── 1. Campo rol en ejecutivos ────────────────────────────────────────
ALTER TABLE public.ejecutivos
  ADD COLUMN IF NOT EXISTS rol TEXT NOT NULL DEFAULT 'ejecutivo'
  CONSTRAINT ejecutivos_rol_check CHECK (rol IN ('ejecutivo', 'admin'));

-- ── 2. Soft delete en ejecutivos ──────────────────────────────────────
ALTER TABLE public.ejecutivos
  ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT true;

-- ── 3. El ejecutivo demo pasa a admin ─────────────────────────────────
-- (todos los existentes en dev/demo; en prod, apuntar al email específico)
UPDATE public.ejecutivos SET rol = 'admin';


-- ── 4. Nuevos campos en inmobiliarias ─────────────────────────────────
ALTER TABLE public.inmobiliarias ADD COLUMN IF NOT EXISTS rut            TEXT;
ALTER TABLE public.inmobiliarias ADD COLUMN IF NOT EXISTS direccion      TEXT;
ALTER TABLE public.inmobiliarias ADD COLUMN IF NOT EXISTS ciudad         TEXT;
ALTER TABLE public.inmobiliarias ADD COLUMN IF NOT EXISTS telefono       TEXT;
ALTER TABLE public.inmobiliarias ADD COLUMN IF NOT EXISTS email_contacto TEXT;
ALTER TABLE public.inmobiliarias ADD COLUMN IF NOT EXISTS activo         BOOLEAN NOT NULL DEFAULT true;


-- ── 5. Helper: ¿es el usuario actual un admin? ────────────────────────
-- El claim 'user_role' lo inyecta custom_access_token_hook (rls_jwt_claims.sql).
-- Necesita logout/login después del UPDATE de rol para refrescar el token.
CREATE OR REPLACE FUNCTION public.current_user_is_admin()
RETURNS boolean
LANGUAGE sql STABLE
AS $$
  SELECT coalesce(auth.jwt() ->> 'user_role', 'ejecutivo') = 'admin';
$$;
GRANT EXECUTE ON FUNCTION public.current_user_is_admin() TO authenticated, anon;


-- ── 6. RLS: bypass admin en inmobiliarias ─────────────────────────────
DROP POLICY IF EXISTS "inmobiliarias_self"              ON public.inmobiliarias;
DROP POLICY IF EXISTS "inmobiliarias_tenant_or_admin"   ON public.inmobiliarias;
CREATE POLICY "inmobiliarias_tenant_or_admin" ON public.inmobiliarias
  FOR ALL TO authenticated
  USING      (id = public.current_inmobiliaria_id() OR public.current_user_is_admin())
  WITH CHECK (id = public.current_inmobiliaria_id() OR public.current_user_is_admin());


-- ── 7. RLS: bypass admin en ejecutivos ────────────────────────────────
DROP POLICY IF EXISTS "ejecutivos_same_tenant"          ON public.ejecutivos;
DROP POLICY IF EXISTS "ejecutivos_tenant_or_admin"      ON public.ejecutivos;
CREATE POLICY "ejecutivos_tenant_or_admin" ON public.ejecutivos
  FOR ALL TO authenticated
  USING      (inmobiliaria_id = public.current_inmobiliaria_id() OR public.current_user_is_admin())
  WITH CHECK (inmobiliaria_id = public.current_inmobiliaria_id() OR public.current_user_is_admin());


-- ── 8. RLS: bypass admin en viviendas ─────────────────────────────────
DROP POLICY IF EXISTS "viviendas_same_tenant"           ON public.viviendas;
DROP POLICY IF EXISTS "viviendas_tenant_or_admin"       ON public.viviendas;
CREATE POLICY "viviendas_tenant_or_admin" ON public.viviendas
  FOR ALL TO authenticated
  USING      (inmobiliaria_id = public.current_inmobiliaria_id() OR public.current_user_is_admin())
  WITH CHECK (inmobiliaria_id = public.current_inmobiliaria_id() OR public.current_user_is_admin());


-- ── 9. RLS: bypass admin en propietarios ──────────────────────────────
DROP POLICY IF EXISTS "propietarios_same_tenant"        ON public.propietarios;
DROP POLICY IF EXISTS "propietarios_tenant_or_admin"    ON public.propietarios;
CREATE POLICY "propietarios_tenant_or_admin" ON public.propietarios
  FOR ALL TO authenticated
  USING (
    public.current_user_is_admin()
    OR vivienda_id IN (SELECT id FROM public.viviendas)
  )
  WITH CHECK (
    public.current_user_is_admin()
    OR vivienda_id IN (SELECT id FROM public.viviendas)
  );


-- ── 10. RLS: bypass admin en recordatorios ────────────────────────────
DROP POLICY IF EXISTS "recordatorios_same_tenant"       ON public.recordatorios;
DROP POLICY IF EXISTS "recordatorios_tenant_or_admin"   ON public.recordatorios;
CREATE POLICY "recordatorios_tenant_or_admin" ON public.recordatorios
  FOR ALL TO authenticated
  USING (
    public.current_user_is_admin()
    OR propietario_id IN (SELECT id FROM public.propietarios)
  )
  WITH CHECK (
    public.current_user_is_admin()
    OR propietario_id IN (SELECT id FROM public.propietarios)
  );


-- ── Verificación post-aplicación ──────────────────────────────────────
--
--   SELECT id, nombre_completo, rol, activo FROM public.ejecutivos;
--
--   SELECT column_name, data_type
--     FROM information_schema.columns
--    WHERE table_schema = 'public'
--      AND table_name   = 'inmobiliarias'
--    ORDER BY ordinal_position;
--
--   SELECT policyname, cmd, tablename
--     FROM pg_policies
--    WHERE schemaname = 'public'
--      AND policyname LIKE '%admin%'
--    ORDER BY tablename;
