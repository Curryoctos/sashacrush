-- Promote legacy peer_id direct threads into membership conversations
-- and attach historical messages so they remain reachable in the UI.

DO $$
DECLARE
  r record;
  conv_id uuid;
BEGIN
  FOR r IN
    SELECT DISTINCT
      m.channel,
      m.land_id,
      m.project_id,
      LEAST(m.sender_id, m.peer_id) AS user_a,
      GREATEST(m.sender_id, m.peer_id) AS user_b
    FROM public.chat_messages m
    WHERE m.peer_id IS NOT NULL
      AND m.conversation_id IS NULL
  LOOP
    SELECT c.id INTO conv_id
    FROM public.chat_conversations c
    WHERE c.channel = r.channel
      AND c.land_id IS NOT DISTINCT FROM r.land_id
      AND c.project_id IS NOT DISTINCT FROM r.project_id
      AND c.kind = 'direct'
      AND EXISTS (
        SELECT 1 FROM public.chat_conversation_members m1
        WHERE m1.conversation_id = c.id AND m1.user_id = r.user_a
      )
      AND EXISTS (
        SELECT 1 FROM public.chat_conversation_members m2
        WHERE m2.conversation_id = c.id AND m2.user_id = r.user_b
      )
      AND (
        SELECT count(*) FROM public.chat_conversation_members mx
        WHERE mx.conversation_id = c.id AND mx.access_level = 'participant'
      ) = 2
    LIMIT 1;

    IF conv_id IS NULL THEN
      INSERT INTO public.chat_conversations (
        channel, land_id, project_id, kind, title, created_by
      )
      VALUES (
        r.channel, r.land_id, r.project_id, 'direct', NULL, r.user_a
      )
      RETURNING id INTO conv_id;

      INSERT INTO public.chat_conversation_members (
        conversation_id, user_id, access_level, added_by
      )
      VALUES
        (conv_id, r.user_a, 'participant', r.user_a),
        (conv_id, r.user_b, 'participant', r.user_a);
    END IF;

    UPDATE public.chat_messages m
    SET conversation_id = conv_id,
        peer_id = NULL
    WHERE m.conversation_id IS NULL
      AND m.peer_id IS NOT NULL
      AND m.channel = r.channel
      AND m.land_id IS NOT DISTINCT FROM r.land_id
      AND m.project_id IS NOT DISTINCT FROM r.project_id
      AND (
        (m.sender_id = r.user_a AND m.peer_id = r.user_b)
        OR (m.sender_id = r.user_b AND m.peer_id = r.user_a)
      );
  END LOOP;
END;
$$;
