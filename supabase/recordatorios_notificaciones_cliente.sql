-- ============================================================
-- Vera.ia — Anti-spam para notificaciones de mantención (Sprint 9)
-- ============================================================
--
-- El cron diario (api/recordatorio-cron.js) escanea recordatorios de
-- mantención y manda email al cliente:
--   - 7 días antes de fecha_programada → preview ("se viene")
--   - El día de fecha_programada       → alarma ("hoy te toca")
--
-- Estos timestamps marcan cuándo se mandó cada email para evitar
-- duplicados en corridas sucesivas del cron.

ALTER TABLE recordatorios
  ADD COLUMN IF NOT EXISTS notificado_preview_at timestamptz,
  ADD COLUMN IF NOT EXISTS notificado_dia_at      timestamptz;
