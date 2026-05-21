-- ============================================================
-- Vera.ia — Respaldos de mantenciones validadas (Sprint 8.2)
-- ============================================================
--
-- Cuando el cliente marca una mantención como hecha desde su panel
-- (/cliente/mantenciones), tiene que subir 4 cosas para que el sistema
-- la considere "validada":
--
--   1. Foto antes  (foto_antes_url)
--   2. Foto después (foto_despues_url)
--   3. Nombre del maestro que ejecutó (maestro_nombre)
--   4. RUT del maestro (maestro_rut)
--
-- Sin los 4, el endpoint /api/cliente/accion {tipo:'completar_mantencion'}
-- rechaza el POST con 400. La idea es que la inmobiliaria tenga
-- trazabilidad de quién hizo qué + evidencia visual.

ALTER TABLE recordatorios
  ADD COLUMN IF NOT EXISTS foto_antes_url   text,
  ADD COLUMN IF NOT EXISTS foto_despues_url text,
  ADD COLUMN IF NOT EXISTS maestro_nombre   text,
  ADD COLUMN IF NOT EXISTS maestro_rut      text;

-- Bucket de Storage para guardar las fotos. Público porque las URLs llevan
-- el UUID del recordatorio (path: <recordatorio_id>/antes.jpg, /despues.jpg)
-- y no es factible enumerarlos. Si más adelante hay un requisito de
-- privacidad estricta, migramos a signed URLs con expiración corta.
INSERT INTO storage.buckets (id, name, public)
VALUES ('recordatorios-respaldos', 'recordatorios-respaldos', true)
ON CONFLICT (id) DO NOTHING;
