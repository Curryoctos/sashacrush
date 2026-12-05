-- Portal update requests (Forest → Julius): seller analytics, forced password reset flag,
-- agent PIN hash, and app-wide brand theme controlled by admin.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS must_reset_password boolean NOT NULL DEFAULT false;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS agent_pin_hash text;

COMMENT ON COLUMN public.users.must_reset_password IS
  'When true, next successful sign-in must complete /set-password before portal access.';
COMMENT ON COLUMN public.users.agent_pin_hash IS
  'Optional bcrypt PIN for agent quick sign-in (password still works).';

CREATE TABLE IF NOT EXISTS public.app_brand_theme (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  brand_hex text NOT NULL DEFAULT '#12512e',
  accent_hex text NOT NULL DEFAULT '#1c1917',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.users (id)
);

INSERT INTO public.app_brand_theme (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.app_brand_theme ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "app_brand_theme_select_all" ON public.app_brand_theme;
CREATE POLICY "app_brand_theme_select_all"
  ON public.app_brand_theme
  FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "app_brand_theme_admin_update" ON public.app_brand_theme;
CREATE POLICY "app_brand_theme_admin_update"
  ON public.app_brand_theme
  FOR UPDATE
  TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

GRANT SELECT ON public.app_brand_theme TO anon, authenticated;
GRANT UPDATE ON public.app_brand_theme TO authenticated;

-- Sellers may read analytics limited to their own lands (same shape as staff).
CREATE OR REPLACE FUNCTION public.analytics_portfolio_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  role text := public.current_user_role();
  result jsonb;
  seller_filter uuid := NULL;
BEGIN
  IF role IS NULL OR role NOT IN ('admin', 'executive', 'agent', 'seller') THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF role = 'seller' THEN
    seller_filter := auth.uid();
  END IF;

  SELECT jsonb_build_object(
    'deals', COALESCE((
      SELECT jsonb_agg(row_to_json(d) ORDER BY d.title)
      FROM (
        SELECT
          lr.id AS land_id,
          lr.title,
          lr.status,
          lr.total_value_usd::float8 AS total_value_usd,
          lr.created_at,
          COALESCE(SUM(p.amount_usd) FILTER (WHERE p.status = 'confirmed'), 0)::float8 AS paid_usd,
          COALESCE(
            SUM(p.amount_usd) FILTER (WHERE p.status IN ('pending', 'pending_manual')),
            0
          )::float8 AS pending_usd,
          MAX(p.created_at) AS last_payment_at,
          (
            SELECT COUNT(*)::int
            FROM public.photos ph
            WHERE ph.land_id = lr.id
          ) AS photo_count
        FROM public.land_records lr
        LEFT JOIN public.payments p ON p.land_id = lr.id
        WHERE lr.status IS DISTINCT FROM 'archived'
          AND (seller_filter IS NULL OR lr.seller_id = seller_filter)
        GROUP BY lr.id, lr.title, lr.status, lr.total_value_usd, lr.created_at
      ) d
    ), '[]'::jsonb),
    'payments_monthly', COALESCE((
      SELECT jsonb_agg(row_to_json(m) ORDER BY m.month)
      FROM (
        SELECT
          to_char(date_trunc('month', p.created_at), 'YYYY-MM') AS month,
          COALESCE(SUM(p.amount_usd) FILTER (WHERE p.status = 'confirmed'), 0)::float8 AS paid_usd,
          COUNT(*)::int AS payment_count
        FROM public.payments p
        JOIN public.land_records lr ON lr.id = p.land_id
        WHERE p.created_at >= (date_trunc('month', now()) - interval '11 months')
          AND (seller_filter IS NULL OR lr.seller_id = seller_filter)
        GROUP BY date_trunc('month', p.created_at)
      ) m
    ), '[]'::jsonb),
    'photos_monthly', COALESCE((
      SELECT jsonb_agg(row_to_json(m) ORDER BY m.month)
      FROM (
        SELECT
          to_char(date_trunc('month', ph.captured_at), 'YYYY-MM') AS month,
          COUNT(*)::int AS photo_count
        FROM public.photos ph
        JOIN public.land_records lr ON lr.id = ph.land_id
        WHERE ph.captured_at >= (date_trunc('month', now()) - interval '11 months')
          AND (seller_filter IS NULL OR lr.seller_id = seller_filter)
        GROUP BY date_trunc('month', ph.captured_at)
      ) m
    ), '[]'::jsonb),
    'documents', COALESCE((
      SELECT jsonb_build_object(
        'draft', COUNT(*) FILTER (WHERE d.status = 'draft'),
        'sent', COUNT(*) FILTER (WHERE d.status = 'sent'),
        'signed', COUNT(*) FILTER (WHERE d.status = 'signed'),
        'archived', COUNT(*) FILTER (WHERE d.status = 'archived')
      )
      FROM public.documents d
      JOIN public.land_records lr ON lr.id = d.land_id
      WHERE d.land_id IS NOT NULL
        AND (seller_filter IS NULL OR lr.seller_id = seller_filter)
    ), jsonb_build_object('draft', 0, 'sent', 0, 'signed', 0, 'archived', 0))
  )
  INTO result;

  RETURN result;
END;
$$;

COMMENT ON FUNCTION public.analytics_portfolio_snapshot() IS
  'Portfolio analytics for staff; sellers see only their own lands (read-only).';
CREATE OR REPLACE FUNCTION public.set_agent_pin(p_user_id uuid, p_pin text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.current_user_role() <> 'admin' AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_pin IS NULL OR length(trim(p_pin)) < 4 OR length(trim(p_pin)) > 12 THEN
    RAISE EXCEPTION 'PIN must be 4–12 characters' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = p_user_id AND u.role = 'agent' AND u.is_active IS TRUE
  ) THEN
    RAISE EXCEPTION 'Agent not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.users
  SET agent_pin_hash = crypt(trim(p_pin), gen_salt('bf')),
      updated_at = now()
  WHERE id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_agent_pin(p_email text, p_pin text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid;
BEGIN
  SELECT u.id INTO uid
  FROM public.users u
  WHERE lower(u.email) = lower(trim(p_email))
    AND u.role = 'agent'
    AND u.is_active IS TRUE
    AND u.agent_pin_hash IS NOT NULL
    AND u.agent_pin_hash = crypt(trim(p_pin), u.agent_pin_hash);

  RETURN uid;
END;
$$;

REVOKE ALL ON FUNCTION public.set_agent_pin(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_agent_pin(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_agent_pin(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_agent_pin(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.clear_own_must_reset_password()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.users
  SET must_reset_password = false,
      updated_at = now()
  WHERE id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.clear_own_must_reset_password() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_own_must_reset_password() TO authenticated;
