-- ============================================================
-- Notificaciones in-app + datos de perfil editables
-- Correr en SQL Editor de Supabase: https://supabase.com/dashboard
-- ============================================================

-- 1. Columnas adicionales en ejecutivos para perfil completo
ALTER TABLE public.ejecutivos
  ADD COLUMN IF NOT EXISTS telefono   text,
  ADD COLUMN IF NOT EXISTS direccion  text,
  ADD COLUMN IF NOT EXISTS notas_perfil text;

-- 2. Tabla de notificaciones in-app
CREATE TABLE IF NOT EXISTS public.notificaciones (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  destinatario_id uuid NOT NULL REFERENCES public.ejecutivos(id) ON DELETE CASCADE,
  tipo            text NOT NULL,         -- 'cotizacion_aprobada' | 'cotizacion_rechazada' | 'caso_asignado' | etc.
  titulo          text NOT NULL,
  cuerpo          text,
  link            text,                  -- ej. '/casos/PV-0102' o referencia interna
  caso_id         uuid REFERENCES public.casos_postventa(id) ON DELETE SET NULL,
  leida           boolean NOT NULL DEFAULT false,
  leida_at        timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notificaciones_dest_no_leidas
  ON public.notificaciones (destinatario_id, leida, created_at DESC);

-- 3. RLS — cada usuario solo ve sus notificaciones
ALTER TABLE public.notificaciones ENABLE ROW LEVEL SECURITY;

CREATE POLICY "user reads own notifications" ON public.notificaciones
  FOR SELECT TO authenticated
  USING (destinatario_id = auth.uid());

CREATE POLICY "user updates own notifications (mark read)" ON public.notificaciones
  FOR UPDATE TO authenticated
  USING (destinatario_id = auth.uid())
  WITH CHECK (destinatario_id = auth.uid());

-- Solo service_role puede INSERT (lo hacen los endpoints serverless con SRK)

-- 4. Triggers automáticos: cuando una cotización se aprueba/rechaza, notificar al supervisor
CREATE OR REPLACE FUNCTION public.fn_notificar_cambio_cotizacion()
RETURNS TRIGGER AS $$
BEGIN
  -- Solo si cambió cotizacion_aprobada de NULL a TRUE/FALSE y hay supervisor
  IF (NEW.cotizacion_aprobada IS NOT NULL
      AND (OLD.cotizacion_aprobada IS NULL OR OLD.cotizacion_aprobada IS DISTINCT FROM NEW.cotizacion_aprobada)
      AND NEW.supervisor_id IS NOT NULL) THEN

    IF NEW.cotizacion_aprobada = true THEN
      INSERT INTO public.notificaciones (destinatario_id, tipo, titulo, cuerpo, caso_id)
      VALUES (
        NEW.supervisor_id,
        'cotizacion_aprobada',
        'Cotización aprobada',
        'Tu cotización del caso ' || NEW.folio || ' fue aprobada por admin. Ya puedes generar la OT.',
        NEW.id
      );
    ELSE
      INSERT INTO public.notificaciones (destinatario_id, tipo, titulo, cuerpo, caso_id)
      VALUES (
        NEW.supervisor_id,
        'cotizacion_rechazada',
        'Cotización rechazada',
        'Admin rechazó la cotización del caso ' || NEW.folio ||
          COALESCE('. Motivo: ' || NEW.cotizacion_obs_admin, '') ||
          '. Modifica y reenvía cuando estés listo.',
        NEW.id
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_notificar_cotizacion ON public.casos_postventa;
CREATE TRIGGER trg_notificar_cotizacion
  AFTER UPDATE OF cotizacion_aprobada ON public.casos_postventa
  FOR EACH ROW EXECUTE FUNCTION public.fn_notificar_cambio_cotizacion();

-- 5. Trigger: cuando se asigna trabajador a un caso, notificar al maestro
CREATE OR REPLACE FUNCTION public.fn_notificar_asignacion_maestro()
RETURNS TRIGGER AS $$
DECLARE
  v_ejec_id uuid;
BEGIN
  -- Solo si trabajador_id pasó de NULL a algo (o cambió)
  IF NEW.trabajador_id IS NOT NULL
     AND (OLD.trabajador_id IS NULL OR OLD.trabajador_id IS DISTINCT FROM NEW.trabajador_id) THEN
    -- Buscar al ejecutivo (rol maestro) vinculado a ese trabajador
    SELECT id INTO v_ejec_id FROM public.ejecutivos WHERE trabajador_id = NEW.trabajador_id LIMIT 1;
    IF v_ejec_id IS NOT NULL THEN
      INSERT INTO public.notificaciones (destinatario_id, tipo, titulo, cuerpo, caso_id)
      VALUES (
        v_ejec_id,
        'caso_asignado',
        'Te asignaron un caso',
        'Se te asignó el caso ' || NEW.folio || ' (' || COALESCE(NEW.partida, '—') || ').',
        NEW.id
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_notificar_asignacion ON public.casos_postventa;
CREATE TRIGGER trg_notificar_asignacion
  AFTER UPDATE OF trabajador_id ON public.casos_postventa
  FOR EACH ROW EXECUTE FUNCTION public.fn_notificar_asignacion_maestro();

-- 6. Trigger: QC aprobado/rechazado → notificar al maestro
CREATE OR REPLACE FUNCTION public.fn_notificar_qc()
RETURNS TRIGGER AS $$
DECLARE
  v_ejec_id uuid;
BEGIN
  IF NEW.qc_aprobado IS NOT NULL
     AND (OLD.qc_aprobado IS NULL OR OLD.qc_aprobado IS DISTINCT FROM NEW.qc_aprobado)
     AND NEW.trabajador_id IS NOT NULL THEN
    SELECT id INTO v_ejec_id FROM public.ejecutivos WHERE trabajador_id = NEW.trabajador_id LIMIT 1;
    IF v_ejec_id IS NOT NULL THEN
      IF NEW.qc_aprobado = true THEN
        INSERT INTO public.notificaciones (destinatario_id, tipo, titulo, cuerpo, caso_id)
        VALUES (v_ejec_id, 'qc_aprobado', 'QC aprobado',
          'El supervisor aprobó tu trabajo en el caso ' || NEW.folio || '. Buen trabajo.', NEW.id);
      ELSE
        INSERT INTO public.notificaciones (destinatario_id, tipo, titulo, cuerpo, caso_id)
        VALUES (v_ejec_id, 'qc_rechazado', 'QC rechazado',
          'Hay observaciones en tu trabajo del caso ' || NEW.folio || '. ' ||
          COALESCE('Observaciones: ' || NEW.observaciones_qc, 'Revisa el caso para detalles.'),
          NEW.id);
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_notificar_qc ON public.casos_postventa;
CREATE TRIGGER trg_notificar_qc
  AFTER UPDATE OF qc_aprobado ON public.casos_postventa
  FOR EACH ROW EXECUTE FUNCTION public.fn_notificar_qc();
