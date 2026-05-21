-- Sprint 12 — Validación QR del maestro al cliente.
--
-- Cada caso de postventa lleva un token UUID estable que se codifica en un QR
-- mostrado al maestro en su portal. Cuando el cliente escanea el QR con la
-- cámara nativa, abre /cliente/validar/<token>; el backend cruza el token
-- contra la sesión del cliente y devuelve datos del maestro asignado.
--
-- DEFAULT gen_random_uuid() backfill todas las filas existentes con un token
-- único. UNIQUE garantiza que no colisionen y crea index implícito (search por
-- token es O(log n)). NOT NULL bloquea casos sin token en escrituras futuras.

ALTER TABLE casos_postventa
  ADD COLUMN validation_token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid();
