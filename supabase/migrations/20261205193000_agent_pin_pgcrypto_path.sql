-- crypt/gen_salt live in extensions on hosted Supabase; search_path=public alone breaks PIN set/verify.

CREATE OR REPLACE FUNCTION public.set_agent_pin(p_user_id uuid, p_pin text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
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

CREATE OR REPLACE FUNCTION public.verify_agent_pin(p_email text, p_pin text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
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
