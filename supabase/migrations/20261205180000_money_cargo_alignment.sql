-- Align cargo with projects/payments; gate cargo advances on assignee approval;
-- deal-scope agent payment/receipt reads; CHECK payments.status.

-- ---------------------------------------------------------------------------
-- Cargo ↔ project / payment
-- ---------------------------------------------------------------------------
ALTER TABLE public.cargo_shipments
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects (id) ON DELETE SET NULL;

ALTER TABLE public.cargo_shipments
  ADD COLUMN IF NOT EXISTS payment_id uuid REFERENCES public.payments (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS cargo_shipments_project_id_idx
  ON public.cargo_shipments (project_id);

CREATE INDEX IF NOT EXISTS cargo_shipments_payment_id_idx
  ON public.cargo_shipments (payment_id);

COMMENT ON COLUMN public.cargo_shipments.project_id IS
  'Optional funding/ops project (often type cargo_import) this shipment belongs to.';
COMMENT ON COLUMN public.cargo_shipments.payment_id IS
  'Optional outbound payment that funded this shipment.';

-- ---------------------------------------------------------------------------
-- Gate status advance when an assignee exists: current stage must be approved.
-- Unassigned shipments can still be advanced by admin (solo ops).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_cargo_advance_requires_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
    AND NEW.status IS DISTINCT FROM OLD.status
    AND OLD.assignee_id IS NOT NULL
  THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.cargo_approvals a
      WHERE a.shipment_id = OLD.id
        AND a.stage = OLD.status
    ) THEN
      RAISE EXCEPTION
        'Assigned collaborator must approve the % stage before advancing',
        OLD.status
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cargo_shipments_require_approval_before_advance
  ON public.cargo_shipments;
CREATE TRIGGER cargo_shipments_require_approval_before_advance
  BEFORE UPDATE OF status ON public.cargo_shipments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_cargo_advance_requires_approval();

-- ---------------------------------------------------------------------------
-- payments.status convention → CHECK (allow existing rows to stay valid)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'payments_status_check'
      AND conrelid = 'public.payments'::regclass
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_status_check
      CHECK (status IN ('pending', 'pending_manual', 'confirmed', 'failed'));
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- Agent payment / receipt SELECT: deal-scoped (invested, docs, or participant)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "payments_admin_agent_select" ON public.payments;
DROP POLICY IF EXISTS "payments_admin_select" ON public.payments;
DROP POLICY IF EXISTS "payments_agent_select_related" ON public.payments;

CREATE POLICY "payments_admin_select"
  ON public.payments
  FOR SELECT
  TO authenticated
  USING (public.current_user_role() = 'admin');

CREATE POLICY "payments_agent_select_related"
  ON public.payments
  FOR SELECT
  TO authenticated
  USING (
    public.current_user_role() = 'agent'
    AND (
      (
        land_id IS NOT NULL
        AND (
          EXISTS (
            SELECT 1 FROM public.investments i
            WHERE i.land_id = payments.land_id
              AND i.agent_id = auth.uid()
          )
          OR EXISTS (
            SELECT 1 FROM public.documents d
            WHERE d.land_id = payments.land_id
              AND (d.uploader_id = auth.uid() OR d.assigned_to = auth.uid())
          )
        )
      )
      OR (
        project_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.project_participants pp
          WHERE pp.project_id = payments.project_id
            AND pp.user_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS "receipts_admin_agent_select" ON public.receipts;
DROP POLICY IF EXISTS "receipts_admin_select" ON public.receipts;
DROP POLICY IF EXISTS "receipts_agent_select_related" ON public.receipts;

CREATE POLICY "receipts_admin_select"
  ON public.receipts
  FOR SELECT
  TO authenticated
  USING (public.current_user_role() = 'admin');

CREATE POLICY "receipts_agent_select_related"
  ON public.receipts
  FOR SELECT
  TO authenticated
  USING (
    public.current_user_role() = 'agent'
    AND (
      (
        land_id IS NOT NULL
        AND (
          EXISTS (
            SELECT 1 FROM public.investments i
            WHERE i.land_id = receipts.land_id
              AND i.agent_id = auth.uid()
          )
          OR EXISTS (
            SELECT 1 FROM public.documents d
            WHERE d.land_id = receipts.land_id
              AND (d.uploader_id = auth.uid() OR d.assigned_to = auth.uid())
          )
        )
      )
      OR EXISTS (
        SELECT 1
        FROM public.payments p
        WHERE p.id = receipts.payment_id
          AND p.project_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.project_participants pp
            WHERE pp.project_id = p.project_id
              AND pp.user_id = auth.uid()
          )
      )
    )
  );
