-- ──────────────────────────────────────────────────────────────────────────
-- View: v_codigos_rojos
-- Fuente única de verdad para el dashboard de emergencias (CodigosRojos.jsx).
-- Replica la lógica client-side de calcularRiesgo() en SQL para que:
--   1. Varios clientes vean el MISMO número.
--   2. Podamos auditar desde SQL (SELECT * FROM v_codigos_rojos WHERE ...).
--   3. Habilitar alertas server-side (Resend + cron) sin duplicar JS.
-- ──────────────────────────────────────────────────────────────────────────

-- Mapa de pesos por tipo de falla (equivalente al objeto FALLAS en JS)
CREATE OR REPLACE FUNCTION peso_falla(partida TEXT) RETURNS INT AS $$
BEGIN
  RETURN CASE partida
    WHEN 'Filtración' THEN 40
    WHEN 'Fisuras'    THEN 38
    WHEN 'Fuga'       THEN 38
    WHEN 'Estructura' THEN 35
    WHEN 'Gas'        THEN 35
    WHEN 'Radier'     THEN 30
    WHEN 'Eléctrico'  THEN 30
    WHEN 'Humedad'    THEN 25
    WHEN 'Sanitario'  THEN 20
    ELSE 0
  END;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- Estados cerrados
CREATE OR REPLACE FUNCTION es_cerrado(estado TEXT) RETURNS BOOLEAN AS $$
BEGIN
  RETURN estado IN ('Cerrada', 'Resuelta', 'Rechazada');
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- View principal: un row por vivienda con score y metadata
CREATE OR REPLACE VIEW v_codigos_rojos AS
WITH casos_base AS (
  -- Fuente preferida: casos_postventa; fallback a solicitudes si está vacía
  SELECT id, vivienda_id, estado, partida, impacto_funcional, fecha_ingreso,
         especialista_asignado::TEXT AS asignado
    FROM casos_postventa
  UNION ALL
  SELECT s.id, s.vivienda_id, s.estado, s.partida, NULL::TEXT, s.fecha_ingreso,
         s.asignado_a::TEXT
    FROM solicitudes s
   WHERE NOT EXISTS (SELECT 1 FROM casos_postventa c WHERE c.vivienda_id = s.vivienda_id)
),
agenda_activa AS (
  SELECT DISTINCT solicitud_id
    FROM agenda_supervisores
   WHERE estado IN ('Confirmado', 'Reservado')
),
por_vivienda AS (
  SELECT
    v.id AS vivienda_id,
    v.codigo_vivienda,
    v.direccion,
    p.nombre_completo AS propietario,
    -- Factor 1: máx peso por tipo de falla entre casos abiertos
    COALESCE(MAX(CASE WHEN NOT es_cerrado(c.estado) THEN peso_falla(c.partida) END), 0)
      AS f1_falla,
    -- Bonus por impacto_funcional
    COALESCE(MAX(CASE WHEN NOT es_cerrado(c.estado)
                       AND c.impacto_funcional = 'Riesgo seguridad' THEN 10
                      WHEN NOT es_cerrado(c.estado)
                       AND c.impacto_funcional = 'Afecta uso del espacio' THEN 5
                      ELSE 0 END), 0) AS f1_bonus,
    -- Factor 2: suma de pesos por días abierto
    COALESCE(SUM(
      CASE WHEN NOT es_cerrado(c.estado) THEN
        CASE WHEN (CURRENT_DATE - c.fecha_ingreso::DATE) > 30 THEN 30
             WHEN (CURRENT_DATE - c.fecha_ingreso::DATE) > 15 THEN 20
             WHEN (CURRENT_DATE - c.fecha_ingreso::DATE) > 10 THEN 15
             WHEN (CURRENT_DATE - c.fecha_ingreso::DATE) > 5  THEN 8
             ELSE 0 END
      ELSE 0 END
    ), 0) AS f2_dias,
    -- Factor 3: reincidencia histórica (incluye cerrados)
    CASE WHEN COUNT(c.id) >= 5 THEN 20
         WHEN COUNT(c.id) >= 3 THEN 15
         WHEN COUNT(c.id) >= 2 THEN 8
         ELSE 0 END AS f3_reincidencia,
    -- Factor 4: +10 si hay abiertos sin visita programada
    CASE WHEN COUNT(CASE WHEN NOT es_cerrado(c.estado) THEN 1 END) > 0
          AND NOT EXISTS (
            SELECT 1 FROM casos_base cb
             JOIN agenda_activa aa ON aa.solicitud_id = cb.id
            WHERE cb.vivienda_id = v.id
              AND NOT es_cerrado(cb.estado)
          )
         THEN 10 ELSE 0 END AS f4_sin_visita,
    COUNT(c.id) AS total_casos,
    COUNT(CASE WHEN NOT es_cerrado(c.estado) THEN 1 END) AS casos_abiertos,
    MAX(CASE WHEN NOT es_cerrado(c.estado)
             THEN (CURRENT_DATE - c.fecha_ingreso::DATE) END) AS dias_max_abierto
  FROM viviendas v
  LEFT JOIN propietarios p ON p.vivienda_id = v.id
  LEFT JOIN casos_base c ON c.vivienda_id = v.id
  GROUP BY v.id, v.codigo_vivienda, v.direccion, p.nombre_completo
)
SELECT
  vivienda_id, codigo_vivienda, direccion, propietario,
  total_casos, casos_abiertos, dias_max_abierto,
  LEAST(f1_falla + f1_bonus + f2_dias + f3_reincidencia + f4_sin_visita, 100)
    AS score,
  CASE
    WHEN LEAST(f1_falla + f1_bonus + f2_dias + f3_reincidencia + f4_sin_visita, 100) >= 70
      THEN 'rojo'
    WHEN LEAST(f1_falla + f1_bonus + f2_dias + f3_reincidencia + f4_sin_visita, 100) >= 40
      THEN 'amarillo'
    ELSE 'normal'
  END AS nivel
FROM por_vivienda
WHERE (f1_falla + f1_bonus + f2_dias + f3_reincidencia + f4_sin_visita) > 0
ORDER BY score DESC;

-- Índices recomendados para performance
CREATE INDEX IF NOT EXISTS idx_casos_vivienda_estado
  ON casos_postventa(vivienda_id, estado);
CREATE INDEX IF NOT EXISTS idx_solicitudes_vivienda_estado
  ON solicitudes(vivienda_id, estado);
CREATE INDEX IF NOT EXISTS idx_agenda_solicitud_estado
  ON agenda_supervisores(solicitud_id, estado);

-- Uso desde el cliente:
--   const { data } = await supabase.from('v_codigos_rojos').select('*');
-- Devuelve filas ya scoreadas. El fallback client-side sigue vigente en
-- CodigosRojos.jsx si la view aún no está creada en este entorno.
