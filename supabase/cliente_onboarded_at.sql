-- ============================================================
-- Vera.ia — Bandera de onboarding del cliente (Sprint 8)
-- ============================================================
--
-- Trigger del modal de bienvenida en el panel cliente.
-- - NULL → todavía no vio la bienvenida → mostrar modal
-- - timestamptz → ya la cerró → no volver a mostrar
--
-- El backend lo setea cuando el cliente cierra el modal con "Entendido"
-- (POST /api/cliente/accion {tipo:'completar_onboarding'}).

ALTER TABLE clientes
  ADD COLUMN IF NOT EXISTS onboarded_at timestamptz NULL;
