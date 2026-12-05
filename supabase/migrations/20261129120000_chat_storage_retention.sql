-- Chat attachment storage traffic controls:
-- 1) Tighten bucket object size
-- 2) SQL helpers to list expired / orphaned objects for cleanup jobs

UPDATE storage.buckets
SET
  file_size_limit = 10485760, -- 10 MB hard ceiling
  allowed_mime_types = ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'audio/webm',
    'audio/ogg',
    'audio/mpeg',
    'audio/mp4',
    'audio/wav',
    'audio/x-wav',
    'audio/mp3'
  ]
WHERE id = 'chat';

CREATE OR REPLACE FUNCTION public.list_expired_chat_attachments(p_retention_days integer DEFAULT 90)
RETURNS TABLE (
  message_id uuid,
  attachment_path text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    m.id,
    m.attachment_path,
    m.created_at
  FROM public.chat_messages m
  WHERE m.attachment_path IS NOT NULL
    AND m.created_at < (now() - make_interval(days => greatest(p_retention_days, 1)))
  ORDER BY m.created_at ASC
  LIMIT 500;
$$;

COMMENT ON FUNCTION public.list_expired_chat_attachments(integer) IS
  'Chat storage retention: attachment paths older than N days (default 90).';

CREATE OR REPLACE FUNCTION public.clear_chat_attachment_refs(p_paths text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  updated_count integer;
BEGIN
  IF p_paths IS NULL OR array_length(p_paths, 1) IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.chat_messages
  SET
    attachment_path = NULL,
    attachment_mime = NULL,
    attachment_name = NULL,
    attachment_bytes = NULL
  WHERE attachment_path = ANY (p_paths);

  GET DIAGNOSTICS updated_count = ROW_COUNT;
  RETURN updated_count;
END;
$$;

COMMENT ON FUNCTION public.clear_chat_attachment_refs(text[]) IS
  'Null out chat attachment metadata after storage objects are deleted.';

REVOKE ALL ON FUNCTION public.list_expired_chat_attachments(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clear_chat_attachment_refs(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_expired_chat_attachments(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.clear_chat_attachment_refs(text[]) TO service_role;
