-- Agents set their own PIN (Josh/Forest 1.4). Admin may only clear a PIN for recovery.

CREATE OR REPLACE FUNCTION public.set_agent_pin(p_user_id uuid, p_pin text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  -- Self-service only — admin cannot invent a PIN for the agent.
  IF auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Only the agent can set their own PIN' USING ERRCODE = '42501';
  END IF;

  IF public.current_user_role() <> 'agent' THEN
    RAISE EXCEPTION 'Only agents can set a quick PIN' USING ERRCODE = '42501';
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

CREATE OR REPLACE FUNCTION public.clear_agent_pin(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.current_user_role() <> 'admin' AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = p_user_id AND u.role = 'agent'
  ) THEN
    RAISE EXCEPTION 'Agent not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.users
  SET agent_pin_hash = NULL,
      updated_at = now()
  WHERE id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.own_agent_has_pin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = auth.uid()
      AND u.role = 'agent'
      AND u.agent_pin_hash IS NOT NULL
  );
$$;

REVOKE ALL ON FUNCTION public.clear_agent_pin(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.own_agent_has_pin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_agent_pin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.own_agent_has_pin() TO authenticated;

COMMENT ON FUNCTION public.set_agent_pin(uuid, text) IS
  'Agent self-service only — sets own quick PIN from Account → Quick PIN.';
COMMENT ON FUNCTION public.clear_agent_pin(uuid) IS
  'Clear agent PIN so they can set a new one (self or admin recovery).';
