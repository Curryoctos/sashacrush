-- Go-live trust boundaries:
-- 1) Stripe contribution / investment confirms = service_role only
-- 2) Crypto ledger confirm + amount_usd = service_role only
-- 3) Company capital shortfall enforced on payment insert/update

-- ─── 1. Contribution confirms: Stripe + crypto via service_role ─────────────

CREATE OR REPLACE FUNCTION public.prevent_client_gated_contribution_confirm()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NEW.status = 'confirmed'
     AND NEW.method IN ('stripe', 'crypto')
     AND COALESCE(auth.role(), '') IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION
      '% contributions must be confirmed via the verified gateway or edge path',
      initcap(NEW.method);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS project_contributions_crypto_confirm_guard
  ON public.project_contributions;
DROP TRIGGER IF EXISTS project_contributions_gated_confirm_guard
  ON public.project_contributions;

CREATE TRIGGER project_contributions_gated_confirm_guard
  BEFORE UPDATE ON public.project_contributions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_client_gated_contribution_confirm();

DROP FUNCTION IF EXISTS public.prevent_client_crypto_contribution_confirm();

-- ─── 2. Stripe investment confirms = service_role / webhook only ────────────

CREATE OR REPLACE FUNCTION public.enforce_investment_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  contributor_role text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT role INTO contributor_role FROM public.users WHERE id = NEW.agent_id;
    IF contributor_role IS DISTINCT FROM 'agent' THEN
      RAISE EXCEPTION 'agent_id must reference a user with role agent';
    END IF;
    IF NEW.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'new investments must start as pending';
    END IF;
    NEW.reference := btrim(NEW.reference);
    IF NEW.reference = '' THEN
      RAISE EXCEPTION 'reference is required';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.agent_id IS DISTINCT FROM NEW.agent_id THEN
    RAISE EXCEPTION 'agent_id cannot be changed';
  END IF;

  IF OLD.amount_usd IS DISTINCT FROM NEW.amount_usd
     OR OLD.amount_ugx IS DISTINCT FROM NEW.amount_ugx
     OR OLD.rate_used IS DISTINCT FROM NEW.rate_used
     OR OLD.method IS DISTINCT FROM NEW.method
     OR OLD.reference IS DISTINCT FROM NEW.reference THEN
    IF OLD.status IS DISTINCT FROM 'pending' OR NEW.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'investment details can only change while pending';
    END IF;
  END IF;

  IF OLD.status IS DISTINCT FROM NEW.status THEN
    -- Paid Stripe webhook may recover a premature agent cancel.
    IF OLD.status = 'rejected'
       AND NEW.status = 'confirmed'
       AND OLD.method = 'stripe'
       AND coalesce(auth.role(), '') = 'service_role' THEN
      NEW.confirmed_by := COALESCE(NEW.confirmed_by, auth.uid());
      NEW.confirmed_at := COALESCE(NEW.confirmed_at, now());
      NEW.rejection_reason := NULL;
      NEW.updated_at := now();
      RETURN NEW;
    END IF;

    IF OLD.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'only pending investments can change status';
    END IF;
    IF NEW.status NOT IN ('confirmed', 'rejected') THEN
      RAISE EXCEPTION 'pending investments may only move to confirmed or rejected';
    END IF;

    -- Stripe confirms only via verified webhook (service_role).
    IF NEW.status = 'confirmed'
       AND OLD.method = 'stripe'
       AND coalesce(auth.role(), '') IS DISTINCT FROM 'service_role' THEN
      RAISE EXCEPTION
        'Stripe investments confirm automatically via webhook. Manual confirm is not allowed.';
    END IF;

    -- Block cancel/reject once Stripe has recorded a PaymentIntent (funds may be captured).
    IF NEW.status = 'rejected'
       AND OLD.method = 'stripe'
       AND OLD.stripe_payment_intent_id IS NOT NULL THEN
      RAISE EXCEPTION
        'Cannot reject a Stripe investment after a payment intent was recorded'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.status = 'confirmed' THEN
      NEW.confirmed_by := COALESCE(NEW.confirmed_by, auth.uid());
      NEW.confirmed_at := COALESCE(NEW.confirmed_at, now());
      NEW.rejection_reason := NULL;
    ELSIF NEW.status = 'rejected' THEN
      NEW.confirmed_by := NULL;
      NEW.confirmed_at := NULL;
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ─── 3. Crypto ledger: confirmed capital credits only via service_role ───────

CREATE OR REPLACE FUNCTION public.enforce_transactions_crypto_verify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF coalesce(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'submitted' THEN
      RAISE EXCEPTION
        'Client crypto ledger rows must start as submitted; confirm via verify-crypto-deposit';
        USING ERRCODE = '23514';
    END IF;
    IF NEW.amount_usd IS NOT NULL OR NEW.verified_at IS NOT NULL THEN
      RAISE EXCEPTION
        'Client cannot set verified capital amounts on crypto ledger inserts'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.status = 'confirmed'
     OR NEW.verified_at IS NOT NULL
     OR (NEW.amount_usd IS NOT NULL AND NEW.amount_usd IS DISTINCT FROM OLD.amount_usd)
     OR (NEW.verified_crypto_amount IS NOT NULL
         AND NEW.verified_crypto_amount IS DISTINCT FROM OLD.verified_crypto_amount) THEN
    RAISE EXCEPTION
      'Crypto ledger verification must go through verify-crypto-deposit (service_role)'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS transactions_crypto_verify_guard ON public.transactions_crypto;
CREATE TRIGGER transactions_crypto_verify_guard
  BEFORE INSERT OR UPDATE ON public.transactions_crypto
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_transactions_crypto_verify();

-- ─── 4. Company capital shortfall on payment create / amount change ─────────

CREATE OR REPLACE FUNCTION public.enforce_payment_amount_cap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  budget_total numeric;
  allocated numeric;
  remaining numeric;
  raised numeric;
  open_disbursed numeric;
  capital_available numeric;
BEGIN
  IF NEW.project_id IS NULL THEN
    RAISE EXCEPTION 'Payment requires a project_id'
      USING ERRCODE = '23502';
  END IF;

  IF NEW.amount_usd IS NULL OR NEW.amount_usd <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be positive'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.disbursement_reason IS NULL
     OR char_length(btrim(NEW.disbursement_reason)) < 3 THEN
    RAISE EXCEPTION 'Disbursement reason is required (at least 3 characters)'
      USING ERRCODE = '23514';
  END IF;

  SELECT funding_goal_usd INTO budget_total
  FROM public.projects
  WHERE id = NEW.project_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found for payment'
      USING ERRCODE = '23503';
  END IF;

  -- Company capital: confirmed investments + verified crypto deposits
  -- minus non-failed payments (open commitments cannot exceed capital).
  IF NEW.status IS DISTINCT FROM 'failed'
     AND (TG_OP = 'INSERT'
          OR NEW.amount_usd IS DISTINCT FROM OLD.amount_usd
          OR NEW.status IS DISTINCT FROM OLD.status) THEN
    SELECT coalesce(SUM(amount_usd), 0) INTO raised
    FROM (
      SELECT amount_usd FROM public.investments WHERE status = 'confirmed'
      UNION ALL
      SELECT amount_usd
      FROM public.transactions_crypto
      WHERE purpose = 'treasury_deposit'
        AND status = 'confirmed'
        AND amount_usd IS NOT NULL
    ) capital_in;

    SELECT coalesce(SUM(amount_usd), 0) INTO open_disbursed
    FROM public.payments
    WHERE status IS DISTINCT FROM 'failed'
      AND (TG_OP = 'INSERT' OR id IS DISTINCT FROM NEW.id);

    capital_available := raised - open_disbursed;

    IF NEW.amount_usd > capital_available THEN
      RAISE EXCEPTION
        'Payment of % USD exceeds company capital available (% USD). Raise capital or reduce the amount.',
        NEW.amount_usd,
        greatest(capital_available, 0)
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- No project funding goal → capital check above is enough.
  IF budget_total IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.amount_usd > budget_total THEN
    RAISE EXCEPTION
      'Payment of % USD exceeds project funding goal of % USD',
      NEW.amount_usd,
      budget_total
      USING ERRCODE = '23514';
  END IF;

  SELECT coalesce(SUM(amount_usd), 0) INTO allocated
  FROM public.payments
  WHERE project_id = NEW.project_id
    AND status IS DISTINCT FROM 'failed'
    AND (TG_OP = 'INSERT' OR id IS DISTINCT FROM NEW.id);

  remaining := budget_total - allocated;

  IF NEW.amount_usd > remaining THEN
    RAISE EXCEPTION
      'Payment of % USD exceeds remaining project budget of % USD',
      NEW.amount_usd,
      remaining
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;
