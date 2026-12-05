-- Individual (peer) conversations inside existing channels.
-- peer_id NULL  = shared channel thread (legacy behaviour)
-- peer_id set   = direct thread between sender and peer only

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS peer_id uuid REFERENCES public.users (id);

CREATE INDEX IF NOT EXISTS chat_messages_peer_id_idx
  ON public.chat_messages (peer_id)
  WHERE peer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS chat_messages_direct_pair_idx
  ON public.chat_messages (channel, land_id, project_id, sender_id, peer_id)
  WHERE peer_id IS NOT NULL;

COMMENT ON COLUMN public.chat_messages.peer_id IS
  'Direct counterpart. NULL = shared channel thread; set = private 1:1 within channel context.';

ALTER TABLE public.chat_messages
  DROP CONSTRAINT IF EXISTS chat_messages_peer_not_self;

ALTER TABLE public.chat_messages
  ADD CONSTRAINT chat_messages_peer_not_self
  CHECK (peer_id IS NULL OR peer_id <> sender_id);

-- Who may be chosen as a direct peer for this channel/context.
CREATE OR REPLACE FUNCTION public.chat_peer_allowed(
  p_channel text,
  p_land_id uuid,
  p_project_id uuid,
  p_peer_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_role text;
  peer_role text;
  peer_active boolean;
BEGIN
  IF p_peer_id IS NULL OR p_peer_id = auth.uid() THEN
    RETURN false;
  END IF;

  SELECT u.role INTO caller_role
  FROM public.users u
  WHERE u.id = auth.uid()
    AND u.is_active IS TRUE;

  SELECT u.role, u.is_active INTO peer_role, peer_active
  FROM public.users u
  WHERE u.id = p_peer_id;

  IF caller_role IS NULL OR peer_role IS NULL OR peer_active IS NOT TRUE THEN
    RETURN false;
  END IF;

  IF caller_role = 'community' OR peer_role = 'community' THEN
    RETURN false;
  END IF;

  -- Executive leadership: admin ↔ executive only
  IF p_channel = 'executive_channel' THEN
    IF p_land_id IS NOT NULL OR p_project_id IS NOT NULL THEN
      RETURN false;
    END IF;
    RETURN (
      (caller_role = 'admin' AND peer_role = 'executive')
      OR (caller_role = 'executive' AND peer_role = 'admin')
    );
  END IF;

  IF p_channel <> 'seller_channel' THEN
    RETURN false;
  END IF;

  -- Land-owner deal DMs
  IF p_land_id IS NOT NULL AND p_project_id IS NULL THEN
    IF caller_role = 'seller' THEN
      RETURN public.is_seller_of_land(p_land_id)
        AND peer_role IN ('admin', 'agent');
    END IF;

    IF caller_role IN ('admin', 'agent') THEN
      IF peer_role = 'seller' THEN
        RETURN EXISTS (
          SELECT 1
          FROM public.land_records lr
          WHERE lr.id = p_land_id
            AND lr.seller_id = p_peer_id
        );
      END IF;

      -- Admin ↔ Agent (and Admin ↔ Admin for coverage) on a deal
      IF caller_role = 'admin' AND peer_role IN ('admin', 'agent') THEN
        RETURN true;
      END IF;
      IF caller_role = 'agent' AND peer_role = 'admin' THEN
        RETURN true;
      END IF;

      -- Agent ↔ Agent only on projects, not land threads
      RETURN false;
    END IF;

    RETURN false;
  END IF;

  -- Project staff DMs: admin/agent only
  IF p_project_id IS NOT NULL THEN
    IF p_land_id IS NOT NULL THEN
      RETURN false;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = p_project_id) THEN
      RETURN false;
    END IF;
    RETURN caller_role IN ('admin', 'agent')
      AND peer_role IN ('admin', 'agent');
  END IF;

  RETURN false;
END;
$$;

COMMENT ON FUNCTION public.chat_peer_allowed(text, uuid, uuid, uuid) IS
  'Direct-chat eligibility within the role/channel/land/project matrix.';

REVOKE ALL ON FUNCTION public.chat_peer_allowed(text, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_peer_allowed(text, uuid, uuid, uuid) TO authenticated, service_role;

-- Direct membership: shared (peer null) OR user is a participant
CREATE OR REPLACE FUNCTION public.chat_message_visible(p_peer_id uuid, p_sender_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_peer_id IS NULL
    OR auth.uid() = p_sender_id
    OR auth.uid() = p_peer_id;
$$;

REVOKE ALL ON FUNCTION public.chat_message_visible(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_message_visible(uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Replace chat SELECT/INSERT policies with peer-aware versions
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "chat_messages_admin_select" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_messages_admin_insert" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_messages_agent_select_seller_channel" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_messages_agent_insert_seller_channel" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_messages_executive_select" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_messages_executive_insert" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_messages_seller_select_own_channel" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_messages_seller_insert_own_channel" ON public.chat_messages;

CREATE POLICY "chat_messages_admin_select"
  ON public.chat_messages
  FOR SELECT
  TO authenticated
  USING (
    public.current_user_role() = 'admin'
    AND public.chat_message_visible(peer_id, sender_id)
  );

CREATE POLICY "chat_messages_admin_insert"
  ON public.chat_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_role() = 'admin'
    AND sender_id = auth.uid()
    AND (
      peer_id IS NULL
      OR public.chat_peer_allowed(channel, land_id, project_id, peer_id)
    )
  );

CREATE POLICY "chat_messages_agent_select_seller_channel"
  ON public.chat_messages
  FOR SELECT
  TO authenticated
  USING (
    public.current_user_role() = 'agent'
    AND channel = 'seller_channel'
    AND public.chat_message_visible(peer_id, sender_id)
  );

CREATE POLICY "chat_messages_agent_insert_seller_channel"
  ON public.chat_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_role() = 'agent'
    AND channel = 'seller_channel'
    AND sender_id = auth.uid()
    AND (
      peer_id IS NULL
      OR public.chat_peer_allowed(channel, land_id, project_id, peer_id)
    )
  );

CREATE POLICY "chat_messages_executive_select"
  ON public.chat_messages
  FOR SELECT
  TO authenticated
  USING (
    public.current_user_role() = 'executive'
    AND channel = 'executive_channel'
    AND public.chat_message_visible(peer_id, sender_id)
  );

CREATE POLICY "chat_messages_executive_insert"
  ON public.chat_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_role() = 'executive'
    AND channel = 'executive_channel'
    AND sender_id = auth.uid()
    AND (
      peer_id IS NULL
      OR public.chat_peer_allowed(channel, land_id, project_id, peer_id)
    )
  );

CREATE POLICY "chat_messages_seller_select_own_channel"
  ON public.chat_messages
  FOR SELECT
  TO authenticated
  USING (
    public.current_user_role() = 'seller'
    AND channel = 'seller_channel'
    AND land_id IS NOT NULL
    AND public.is_seller_of_land(land_id)
    AND public.chat_message_visible(peer_id, sender_id)
  );

CREATE POLICY "chat_messages_seller_insert_own_channel"
  ON public.chat_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_role() = 'seller'
    AND channel = 'seller_channel'
    AND land_id IS NOT NULL
    AND public.is_seller_of_land(land_id)
    AND sender_id = auth.uid()
    AND (
      peer_id IS NULL
      OR public.chat_peer_allowed(channel, land_id, project_id, peer_id)
    )
  );

-- Restrictive denies for seller/agent on executive_channel remain in place.

-- Storage: only objects referenced by a visible chat message (RLS applies in EXISTS)
DROP POLICY IF EXISTS "chat_storage_portal_select" ON storage.objects;

CREATE POLICY "chat_storage_select_via_visible_message"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'chat'
    AND EXISTS (
      SELECT 1
      FROM public.chat_messages m
      WHERE m.attachment_path = name
    )
  );
