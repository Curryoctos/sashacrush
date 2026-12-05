-- Chat: voice notes + simple file attachments (gallery / docs).

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS attachment_path text,
  ADD COLUMN IF NOT EXISTS attachment_mime text,
  ADD COLUMN IF NOT EXISTS attachment_name text,
  ADD COLUMN IF NOT EXISTS attachment_bytes bigint;

ALTER TABLE public.chat_messages
  DROP CONSTRAINT IF EXISTS chat_messages_body_or_attachment;

ALTER TABLE public.chat_messages
  ADD CONSTRAINT chat_messages_body_or_attachment
  CHECK (
    char_length(btrim(body)) > 0
    OR attachment_path IS NOT NULL
  );

ALTER TABLE public.chat_messages
  DROP CONSTRAINT IF EXISTS chat_messages_attachment_bytes_nonneg;

ALTER TABLE public.chat_messages
  ADD CONSTRAINT chat_messages_attachment_bytes_nonneg
  CHECK (attachment_bytes IS NULL OR attachment_bytes >= 0);

COMMENT ON COLUMN public.chat_messages.attachment_path IS
  'Private storage path in the chat bucket (voice / image / document).';

-- Private chat media (15MB). Path: {user_id}/{uuid}_{filename}
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'chat',
  'chat',
  false,
  15728640,
  ARRAY[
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
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "chat_storage_portal_select" ON storage.objects;
DROP POLICY IF EXISTS "chat_storage_own_insert" ON storage.objects;
DROP POLICY IF EXISTS "chat_storage_own_update" ON storage.objects;
DROP POLICY IF EXISTS "chat_storage_own_delete" ON storage.objects;

CREATE POLICY "chat_storage_portal_select"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'chat'
    AND public.current_user_role() IN ('admin', 'agent', 'executive', 'seller')
  );

CREATE POLICY "chat_storage_own_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'chat'
    AND public.current_user_role() IN ('admin', 'agent', 'executive', 'seller')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "chat_storage_own_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'chat'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'chat'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "chat_storage_own_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'chat'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.current_user_role() = 'admin'
    )
  );
