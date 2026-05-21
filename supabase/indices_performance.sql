-- ──────────────────────────────────────────────────────────────────────────
-- Índices recomendados para performance
-- Pegar en Supabase SQL Editor y Run (idempotente: CREATE INDEX IF NOT EXISTS)
-- ──────────────────────────────────────────────────────────────────────────

-- Scoring de mantenciones — Mantenciones.jsx, Dashboard.jsx, scoring.js
-- Consulta típica:
--   SELECT estado, ... FROM recordatorios
--    WHERE vivienda_id IN (...) AND fecha_programada <= CURRENT_DATE
CREATE INDEX IF NOT EXISTS idx_recordatorios_vivienda_fecha
  ON recordatorios(vivienda_id, fecha_programada);

-- Badge del sidebar — contarCriticosSinAsignar()
CREATE INDEX IF NOT EXISTS idx_casos_prioridad_estado
  ON casos_postventa(prioridad, estado) WHERE especialista_asignado IS NULL;
CREATE INDEX IF NOT EXISTS idx_solicitudes_prioridad_estado
  ON solicitudes(prioridad, estado) WHERE asignado_a IS NULL;

-- Dashboard / Panel de gestión — queries ordenadas por fecha_ingreso
CREATE INDEX IF NOT EXISTS idx_casos_fecha_ingreso
  ON casos_postventa(fecha_ingreso DESC);
CREATE INDEX IF NOT EXISTS idx_solicitudes_fecha_ingreso
  ON solicitudes(fecha_ingreso DESC);

-- CodigosRojos + v_codigos_rojos — joins por vivienda y agenda
CREATE INDEX IF NOT EXISTS idx_casos_vivienda
  ON casos_postventa(vivienda_id);
CREATE INDEX IF NOT EXISTS idx_solicitudes_vivienda
  ON solicitudes(vivienda_id);
CREATE INDEX IF NOT EXISTS idx_agenda_solicitud_estado
  ON agenda_supervisores(solicitud_id, estado);

-- Verificación — corre este SELECT para listar todos los índices creados:
-- SELECT indexname, tablename FROM pg_indexes
--  WHERE schemaname = 'public' AND indexname LIKE 'idx_%'
--  ORDER BY tablename, indexname;
