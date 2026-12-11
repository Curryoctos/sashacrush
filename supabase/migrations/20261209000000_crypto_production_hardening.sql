-- Crypto production hardening:
-- treasury deposits credit company capital (not seller payouts);
-- on-chain verification metadata; public contribution tx hash gate.

ALTER TABLE public.transactions_crypto
  ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'treasury_deposit'
    CHECK (purpose IN ('treasury_deposit', 'seller_payout')),
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS amount_usd numeric
    CHECK (amount_usd IS NULL OR amount_usd >= 0),
  ADD COLUMN IF NOT EXISTS amount_ugx numeric
    CHECK (amount_ugx IS NULL OR amount_ugx >= 0),
  ADD COLUMN IF NOT EXISTS to_address text,
  ADD COLUMN IF NOT EXISTS note text,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirmations integer
    CHECK (confirmations IS NULL OR confirmations >= 0),
  ADD COLUMN IF NOT EXISTS verified_crypto_amount numeric
    CHECK (verified_crypto_amount IS NULL OR verified_crypto_amount > 0);

COMMENT ON COLUMN public.transactions_crypto.purpose IS
  'treasury_deposit credits company capital; seller_payout is legacy/rare and must be on-chain verified before payment confirm.';

CREATE INDEX IF NOT EXISTS transactions_crypto_project_id_idx
  ON public.transactions_crypto (project_id);

CREATE INDEX IF NOT EXISTS transactions_crypto_purpose_status_idx
  ON public.transactions_crypto (purpose, status, created_at DESC);

-- Public crypto contributions must carry a tx hash before admin can raise funding.
ALTER TABLE public.project_contributions
  ADD COLUMN IF NOT EXISTS crypto_tx_hash text;

COMMENT ON COLUMN public.project_contributions.crypto_tx_hash IS
  'Ethereum tx hash for crypto method contributions; required before confirm.';

CREATE UNIQUE INDEX IF NOT EXISTS project_contributions_crypto_tx_hash_unique
  ON public.project_contributions (crypto_tx_hash)
  WHERE crypto_tx_hash IS NOT NULL;

-- Force crypto contribution confirms through the edge function (service_role).
CREATE OR REPLACE FUNCTION public.prevent_client_crypto_contribution_confirm()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NEW.status = 'confirmed'
     AND NEW.method = 'crypto'
     AND COALESCE(auth.role(), '') IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION
      'Crypto contributions must be confirmed via confirm-crypto-contribution (on-chain verify)';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS project_contributions_crypto_confirm_guard
  ON public.project_contributions;
CREATE TRIGGER project_contributions_crypto_confirm_guard
  BEFORE UPDATE ON public.project_contributions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_client_crypto_contribution_confirm();
