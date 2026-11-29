-- Eligible chat contacts without requiring an Edge Function.
-- Uses chat_peer_allowed under the caller's auth.uid().

CREATE OR REPLACE FUNCTION public.list_chat_contacts(
  p_channel text,
  p_land_id uuid DEFAULT NULL,
  p_project_id uuid DEFAULT NULL,
  p_query text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  email text,
  full_name text,
  role text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_role text;
  needle text := lower(trim(coalesce(p_query, '')));
BEGIN
  SELECT u.role INTO caller_role
  FROM public.users u
  WHERE u.id = auth.uid()
    AND u.is_active IS TRUE;

  IF caller_role IS NULL OR caller_role = 'community' THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_channel IS DISTINCT FROM 'seller_channel'
     AND p_channel IS DISTINCT FROM 'executive_channel' THEN
    RAISE EXCEPTION 'channel is required' USING ERRCODE = '22023';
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
    IF caller_role NOT IN ('admin', 'agent') THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  ELSIF p_land_id IS NOT NULL THEN
    IF caller_role NOT IN ('admin', 'agent', 'seller') THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'landId or projectId is required for seller_channel'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    u.id,
    u.email::text,
    u.full_name::text,
    u.role::text
  FROM public.users u
  WHERE u.is_active IS TRUE
    AND u.id <> auth.uid()
    AND u.role <> 'community'
    AND (
      needle = ''
      OR lower(coalesce(u.full_name, '')) LIKE '%' || needle || '%'
      OR lower(u.email) LIKE '%' || needle || '%'
      OR lower(u.role::text) LIKE '%' || needle || '%'
    )
    AND public.chat_peer_allowed(p_channel, p_land_id, p_project_id, u.id)
  ORDER BY u.full_name NULLS LAST, u.email
  LIMIT 200;
END;
$$;

COMMENT ON FUNCTION public.list_chat_contacts(text, uuid, uuid, text) IS
  'Returns peers the caller may message in the given channel/context.';

REVOKE ALL ON FUNCTION public.list_chat_contacts(text, uuid, uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_chat_contacts(text, uuid, uuid, text)
  TO authenticated, service_role;
