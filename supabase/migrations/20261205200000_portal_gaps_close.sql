-- Close remaining Forest portal gaps: temp password expiry, land overview photo,
-- channel meetings, executive receipt reads.

-- 1.5 Admin-assisted reset: temp password expires
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS temp_password_expires_at timestamptz;

COMMENT ON COLUMN public.users.temp_password_expires_at IS
  'When a one-time admin temp password stops working if not changed.';

-- 2.3 Dedicated overview / counter-frame cover on land photos
ALTER TABLE public.photos
  ADD COLUMN IF NOT EXISTS is_overview boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS photos_one_overview_per_land
  ON public.photos (land_id)
  WHERE is_overview IS TRUE AND land_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.set_land_overview_photo(p_photo_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_land uuid;
BEGIN
  IF public.current_user_role() NOT IN ('admin', 'agent') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT p.land_id INTO v_land
  FROM public.photos p
  WHERE p.id = p_photo_id;

  IF v_land IS NULL THEN
    RAISE EXCEPTION 'Photo not found or not attached to a land deal' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.photos
  SET is_overview = false
  WHERE land_id = v_land
    AND is_overview IS TRUE
    AND id IS DISTINCT FROM p_photo_id;

  UPDATE public.photos
  SET is_overview = true
  WHERE id = p_photo_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_land_overview_photo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_land_overview_photo(uuid) TO authenticated;

-- 3.4 Meetings under chat channels
CREATE TABLE IF NOT EXISTS public.chat_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel text NOT NULL CHECK (channel IN ('seller_channel', 'executive_channel')),
  land_id uuid REFERENCES public.land_records (id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects (id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES public.chat_conversations (id) ON DELETE CASCADE,
  title text NOT NULL,
  room_key text NOT NULL,
  scheduled_at timestamptz,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'live', 'ended')),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_meetings_scope_idx
  ON public.chat_meetings (channel, land_id, project_id, scheduled_at DESC);

ALTER TABLE public.chat_meetings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chat_meetings_select" ON public.chat_meetings;
CREATE POLICY "chat_meetings_select"
  ON public.chat_meetings
  FOR SELECT
  TO authenticated
  USING (
    public.current_user_role() = 'admin'
    OR (
      public.current_user_role() = 'executive'
      AND channel = 'executive_channel'
    )
    OR (
      public.current_user_role() = 'agent'
      AND channel = 'seller_channel'
    )
    OR (
      public.current_user_role() = 'seller'
      AND channel = 'seller_channel'
      AND land_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.land_records lr
        WHERE lr.id = chat_meetings.land_id
          AND lr.seller_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "chat_meetings_insert" ON public.chat_meetings;
CREATE POLICY "chat_meetings_insert"
  ON public.chat_meetings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND (
      public.current_user_role() = 'admin'
      OR (
        public.current_user_role() = 'executive'
        AND channel = 'executive_channel'
      )
      OR (
        public.current_user_role() = 'agent'
        AND channel = 'seller_channel'
      )
      OR (
        public.current_user_role() = 'seller'
        AND channel = 'seller_channel'
        AND land_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.land_records lr
          WHERE lr.id = land_id
            AND lr.seller_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS "chat_meetings_update" ON public.chat_meetings;
CREATE POLICY "chat_meetings_update"
  ON public.chat_meetings
  FOR UPDATE
  TO authenticated
  USING (
    public.current_user_role() = 'admin'
    OR created_by = auth.uid()
  )
  WITH CHECK (
    public.current_user_role() = 'admin'
    OR created_by = auth.uid()
  );

-- Clear expiry when the user finishes forced password change
CREATE OR REPLACE FUNCTION public.clear_own_must_reset_password()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.users
  SET must_reset_password = false,
      temp_password_expires_at = NULL,
      updated_at = now()
  WHERE id = auth.uid();
END;
$$;

-- 4.1 Executives can open monthly payment receipts in analytics
DROP POLICY IF EXISTS "receipts_executive_select" ON public.receipts;
CREATE POLICY "receipts_executive_select"
  ON public.receipts
  FOR SELECT
  TO authenticated
  USING (public.current_user_role() = 'executive');

DROP POLICY IF EXISTS "receipts_storage_executive_read" ON storage.objects;
CREATE POLICY "receipts_storage_executive_read"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'receipts'
    AND public.current_user_role() = 'executive'
  );
