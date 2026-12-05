-- Explicit conversation membership for direct + group threads.
-- Legacy rows keep working: conversation_id NULL uses peer_id / shared rules.
-- Private/group access requires membership — role alone is not enough.

CREATE TABLE IF NOT EXISTS public.chat_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel text NOT NULL CHECK (channel IN ('seller_channel', 'executive_channel')),
  land_id uuid REFERENCES public.land_records (id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('direct', 'group')),
  title text,
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_conversations_scope_check CHECK (
    (
      channel = 'executive_channel'
      AND land_id IS NULL
      AND project_id IS NULL
    )
    OR (
      channel = 'seller_channel'
      AND (
        (land_id IS NOT NULL AND project_id IS NULL)
        OR (land_id IS NULL AND project_id IS NOT NULL)
      )
    )
  ),
  CONSTRAINT chat_conversations_title_for_group CHECK (
    kind = 'direct' OR length(trim(coalesce(title, ''))) > 0
  )
);

CREATE INDEX IF NOT EXISTS chat_conversations_scope_idx
  ON public.chat_conversations (channel, land_id, project_id);

CREATE TABLE IF NOT EXISTS public.chat_conversation_members (
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  -- participant: read + send; oversight: read only (explicit admin watchers)
  access_level text NOT NULL DEFAULT 'participant'
    CHECK (access_level IN ('participant', 'oversight')),
  added_by uuid REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS chat_conversation_members_user_idx
  ON public.chat_conversation_members (user_id);

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS conversation_id uuid
    REFERENCES public.chat_conversations (id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS chat_messages_conversation_id_idx
  ON public.chat_messages (conversation_id)
  WHERE conversation_id IS NOT NULL;

COMMENT ON COLUMN public.chat_messages.conversation_id IS
  'Membership-scoped thread. NULL = legacy shared/peer_id rules.';

ALTER TABLE public.chat_messages
  DROP CONSTRAINT IF EXISTS chat_messages_thread_shape;

ALTER TABLE public.chat_messages
  ADD CONSTRAINT chat_messages_thread_shape
  CHECK (
    conversation_id IS NULL
    OR peer_id IS NULL
  );

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.chat_member_allowed(
  p_channel text,
  p_land_id uuid,
  p_project_id uuid,
  p_member_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_role text;
  member_role text;
  member_active boolean;
BEGIN
  IF p_member_id IS NULL OR p_member_id = auth.uid() THEN
    RETURN false;
  END IF;

  SELECT u.role INTO caller_role
  FROM public.users u
  WHERE u.id = auth.uid()
    AND u.is_active IS TRUE;

  SELECT u.role, u.is_active INTO member_role, member_active
  FROM public.users u
  WHERE u.id = p_member_id;

  IF caller_role IS NULL OR member_role IS NULL OR member_active IS NOT TRUE THEN
    RETURN false;
  END IF;

  IF caller_role = 'community' OR member_role = 'community' THEN
    RETURN false;
  END IF;

  -- Executive groups may include multiple admins/executives (not only opposite pairs).
  IF p_channel = 'executive_channel' THEN
    IF p_land_id IS NOT NULL OR p_project_id IS NOT NULL THEN
      RETURN false;
    END IF;
    RETURN caller_role IN ('admin', 'executive')
      AND member_role IN ('admin', 'executive');
  END IF;

  -- Land / project: reuse direct-peer matrix.
  RETURN public.chat_peer_allowed(p_channel, p_land_id, p_project_id, p_member_id);
END;
$$;

REVOKE ALL ON FUNCTION public.chat_member_allowed(text, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_member_allowed(text, uuid, uuid, uuid)
  TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.chat_is_conversation_member(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.chat_conversation_members m
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.chat_can_send_in_conversation(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.chat_conversation_members m
    WHERE m.conversation_id = p_conversation_id
      AND m.user_id = auth.uid()
      AND m.access_level = 'participant'
  );
$$;

CREATE OR REPLACE FUNCTION public.chat_can_access_message(
  p_conversation_id uuid,
  p_peer_id uuid,
  p_sender_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_conversation_id IS NOT NULL THEN
      public.chat_is_conversation_member(p_conversation_id)
    ELSE
      public.chat_message_visible(p_peer_id, p_sender_id)
  END;
$$;

REVOKE ALL ON FUNCTION public.chat_is_conversation_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_can_send_in_conversation(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_can_access_message(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_is_conversation_member(uuid)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.chat_can_send_in_conversation(uuid)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.chat_can_access_message(uuid, uuid, uuid)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RLS: conversations + members
-- ---------------------------------------------------------------------------

ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_conversation_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chat_conversations_select_member" ON public.chat_conversations;
CREATE POLICY "chat_conversations_select_member"
  ON public.chat_conversations
  FOR SELECT
  TO authenticated
  USING (public.chat_is_conversation_member(id));

DROP POLICY IF EXISTS "chat_conversation_members_select_member" ON public.chat_conversation_members;
CREATE POLICY "chat_conversation_members_select_member"
  ON public.chat_conversation_members
  FOR SELECT
  TO authenticated
  USING (public.chat_is_conversation_member(conversation_id));

-- No direct client inserts into these tables — use RPCs only.
REVOKE INSERT, UPDATE, DELETE ON public.chat_conversations FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.chat_conversation_members FROM authenticated;
GRANT SELECT ON public.chat_conversations TO authenticated;
GRANT SELECT ON public.chat_conversation_members TO authenticated;
GRANT ALL ON public.chat_conversations TO service_role;
GRANT ALL ON public.chat_conversation_members TO service_role;

-- ---------------------------------------------------------------------------
-- Replace message policies with membership-aware versions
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
    AND public.chat_can_access_message(conversation_id, peer_id, sender_id)
  );

CREATE POLICY "chat_messages_admin_insert"
  ON public.chat_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_role() = 'admin'
    AND sender_id = auth.uid()
    AND (
      (
        conversation_id IS NOT NULL
        AND peer_id IS NULL
        AND public.chat_can_send_in_conversation(conversation_id)
      )
      OR (
        conversation_id IS NULL
        AND (
          peer_id IS NULL
          OR public.chat_peer_allowed(channel, land_id, project_id, peer_id)
        )
      )
    )
  );

CREATE POLICY "chat_messages_agent_select_seller_channel"
  ON public.chat_messages
  FOR SELECT
  TO authenticated
  USING (
    public.current_user_role() = 'agent'
    AND channel = 'seller_channel'
    AND public.chat_can_access_message(conversation_id, peer_id, sender_id)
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
      (
        conversation_id IS NOT NULL
        AND peer_id IS NULL
        AND public.chat_can_send_in_conversation(conversation_id)
      )
      OR (
        conversation_id IS NULL
        AND (
          peer_id IS NULL
          OR public.chat_peer_allowed(channel, land_id, project_id, peer_id)
        )
      )
    )
  );

CREATE POLICY "chat_messages_executive_select"
  ON public.chat_messages
  FOR SELECT
  TO authenticated
  USING (
    public.current_user_role() = 'executive'
    AND channel = 'executive_channel'
    AND public.chat_can_access_message(conversation_id, peer_id, sender_id)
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
      (
        conversation_id IS NOT NULL
        AND peer_id IS NULL
        AND public.chat_can_send_in_conversation(conversation_id)
      )
      OR (
        conversation_id IS NULL
        AND (
          peer_id IS NULL
          OR public.chat_peer_allowed(channel, land_id, project_id, peer_id)
        )
      )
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
    AND public.chat_can_access_message(conversation_id, peer_id, sender_id)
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
      (
        conversation_id IS NOT NULL
        AND peer_id IS NULL
        AND public.chat_can_send_in_conversation(conversation_id)
      )
      OR (
        conversation_id IS NULL
        AND (
          peer_id IS NULL
          OR public.chat_peer_allowed(channel, land_id, project_id, peer_id)
        )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- RPCs: list / create conversations
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.list_chat_conversations(
  p_channel text,
  p_land_id uuid DEFAULT NULL,
  p_project_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  channel text,
  land_id uuid,
  project_id uuid,
  kind text,
  title text,
  created_at timestamptz,
  member_count integer,
  member_names text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_role text;
BEGIN
  SELECT u.role INTO caller_role
  FROM public.users u
  WHERE u.id = auth.uid() AND u.is_active IS TRUE;

  IF caller_role IS NULL OR caller_role = 'community' THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_channel = 'executive_channel' THEN
    IF caller_role NOT IN ('admin', 'executive') THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  ELSIF p_project_id IS NOT NULL THEN
    IF caller_role NOT IN ('admin', 'agent') THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  ELSIF p_land_id IS NOT NULL THEN
    IF caller_role = 'seller' AND NOT public.is_seller_of_land(p_land_id) THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
    IF caller_role NOT IN ('admin', 'agent', 'seller') THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'land or project scope required for seller_channel'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    c.id,
    c.channel,
    c.land_id,
    c.project_id,
    c.kind,
    c.title,
    c.created_at,
    (
      SELECT count(*)::integer
      FROM public.chat_conversation_members m
      WHERE m.conversation_id = c.id
        AND m.access_level = 'participant'
    ) AS member_count,
    (
      SELECT string_agg(
        coalesce(nullif(trim(u.full_name), ''), u.email),
        ', '
        ORDER BY coalesce(u.full_name, u.email)
      )
      FROM public.chat_conversation_members m
      JOIN public.users u ON u.id = m.user_id
      WHERE m.conversation_id = c.id
        AND m.access_level = 'participant'
        AND m.user_id <> auth.uid()
    ) AS member_names
  FROM public.chat_conversations c
  WHERE c.channel = p_channel
    AND c.land_id IS NOT DISTINCT FROM p_land_id
    AND c.project_id IS NOT DISTINCT FROM p_project_id
    AND public.chat_is_conversation_member(c.id)
  ORDER BY c.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_chat_conversation(
  p_channel text,
  p_land_id uuid,
  p_project_id uuid,
  p_kind text,
  p_member_ids uuid[],
  p_title text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id uuid := auth.uid();
  caller_role text;
  conv_id uuid;
  member_id uuid;
  unique_members uuid[];
  existing_id uuid;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT u.role INTO caller_role
  FROM public.users u
  WHERE u.id = caller_id AND u.is_active IS TRUE;

  IF caller_role IS NULL OR caller_role = 'community' THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_kind NOT IN ('direct', 'group') THEN
    RAISE EXCEPTION 'Invalid conversation kind' USING ERRCODE = '22023';
  END IF;

  IF p_channel = 'executive_channel' THEN
    IF p_land_id IS NOT NULL OR p_project_id IS NOT NULL THEN
      RAISE EXCEPTION 'Executive chat cannot be land/project scoped'
        USING ERRCODE = '22023';
    END IF;
    IF caller_role NOT IN ('admin', 'executive') THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  ELSIF p_project_id IS NOT NULL THEN
    IF p_land_id IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid scope' USING ERRCODE = '22023';
    END IF;
    IF caller_role NOT IN ('admin', 'agent') THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  ELSIF p_land_id IS NOT NULL THEN
    IF caller_role = 'seller' AND NOT public.is_seller_of_land(p_land_id) THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
    IF caller_role NOT IN ('admin', 'agent', 'seller') THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'land or project scope required' USING ERRCODE = '22023';
  END IF;

  SELECT array_agg(DISTINCT x)
  INTO unique_members
  FROM unnest(coalesce(p_member_ids, ARRAY[]::uuid[])) AS x
  WHERE x IS NOT NULL AND x <> caller_id;

  IF unique_members IS NULL OR array_length(unique_members, 1) IS NULL THEN
    RAISE EXCEPTION 'At least one other participant is required'
      USING ERRCODE = '22023';
  END IF;

  IF p_kind = 'direct' AND array_length(unique_members, 1) <> 1 THEN
    RAISE EXCEPTION 'Direct conversations require exactly one peer'
      USING ERRCODE = '22023';
  END IF;

  IF p_kind = 'group' AND array_length(unique_members, 1) < 1 THEN
    RAISE EXCEPTION 'Group conversations require participants'
      USING ERRCODE = '22023';
  END IF;

  IF p_kind = 'group' AND length(trim(coalesce(p_title, ''))) = 0 THEN
    RAISE EXCEPTION 'Group title is required' USING ERRCODE = '22023';
  END IF;

  FOREACH member_id IN ARRAY unique_members LOOP
    IF NOT public.chat_member_allowed(p_channel, p_land_id, p_project_id, member_id) THEN
      RAISE EXCEPTION 'Participant is not allowed in this channel'
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  -- Reuse existing direct thread with the same pair in this scope.
  IF p_kind = 'direct' THEN
    SELECT c.id INTO existing_id
    FROM public.chat_conversations c
    WHERE c.channel = p_channel
      AND c.land_id IS NOT DISTINCT FROM p_land_id
      AND c.project_id IS NOT DISTINCT FROM p_project_id
      AND c.kind = 'direct'
      AND EXISTS (
        SELECT 1 FROM public.chat_conversation_members m
        WHERE m.conversation_id = c.id AND m.user_id = caller_id
      )
      AND EXISTS (
        SELECT 1 FROM public.chat_conversation_members m
        WHERE m.conversation_id = c.id AND m.user_id = unique_members[1]
      )
      AND (
        SELECT count(*) FROM public.chat_conversation_members m
        WHERE m.conversation_id = c.id AND m.access_level = 'participant'
      ) = 2
    LIMIT 1;

    IF existing_id IS NOT NULL THEN
      RETURN existing_id;
    END IF;
  END IF;

  INSERT INTO public.chat_conversations (
    channel, land_id, project_id, kind, title, created_by
  )
  VALUES (
    p_channel,
    p_land_id,
    p_project_id,
    p_kind,
    CASE WHEN p_kind = 'group' THEN trim(p_title) ELSE NULL END,
    caller_id
  )
  RETURNING id INTO conv_id;

  INSERT INTO public.chat_conversation_members (
    conversation_id, user_id, access_level, added_by
  )
  VALUES (conv_id, caller_id, 'participant', caller_id);

  FOREACH member_id IN ARRAY unique_members LOOP
    INSERT INTO public.chat_conversation_members (
      conversation_id, user_id, access_level, added_by
    )
    VALUES (conv_id, member_id, 'participant', caller_id);
  END LOOP;

  RETURN conv_id;
END;
$$;

REVOKE ALL ON FUNCTION public.list_chat_conversations(text, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_chat_conversation(text, uuid, uuid, text, uuid[], text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_chat_conversations(text, uuid, uuid)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_chat_conversation(text, uuid, uuid, text, uuid[], text)
  TO authenticated, service_role;
