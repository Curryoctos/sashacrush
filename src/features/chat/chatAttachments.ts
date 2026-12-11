export const CHAT_BUCKET = 'chat'
/** Hard ceiling for any single object (matches storage bucket). */
export const CHAT_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024
/** Soft daily upload budget per sender (attachments only). */
export const CHAT_DAILY_UPLOAD_BUDGET_BYTES = 100 * 1024 * 1024
/** Attachment files older than this are eligible for cleanup. */
export const CHAT_ATTACHMENT_RETENTION_DAYS = 90
export const SIGNED_URL_TTL_SEC = 3600
/** Cap voice notes so traffic stays predictable. */
export const CHAT_VOICE_MAX_SECONDS = 180

const IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
])

const DOC_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
])

const AUDIO_TYPES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/x-wav',
  'audio/mp3',
])

const KIND_LIMITS: Record<'image' | 'document' | 'audio', number> = {
  image: 5 * 1024 * 1024,
  audio: 5 * 1024 * 1024,
  document: 10 * 1024 * 1024,
}

export type ChatAttachmentKind = 'image' | 'document' | 'audio' | 'other'

export function chatAttachmentKind(mime: string | null | undefined): ChatAttachmentKind {
  if (!mime) return 'other'
  if (IMAGE_TYPES.has(mime) || mime.startsWith('image/')) return 'image'
  if (AUDIO_TYPES.has(mime) || mime.startsWith('audio/')) return 'audio'
  if (DOC_TYPES.has(mime)) return 'document'
  return 'other'
}

export function chatAttachmentLimitBytes(kind: ChatAttachmentKind): number {
  if (kind === 'other') return CHAT_ATTACHMENT_MAX_BYTES
  return KIND_LIMITS[kind]
}

export function formatChatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function validateChatAttachment(file: File): string | null {
  if (file.size <= 0) {
    return 'That file is empty.'
  }
  const mime = file.type || 'application/octet-stream'
  const kind = chatAttachmentKind(mime)
  if (kind === 'other') {
    return 'Unsupported file type. Use an image, PDF/Word doc, or voice note.'
  }
  const limit = chatAttachmentLimitBytes(kind)
  if (file.size > limit) {
    const label =
      kind === 'image' ? 'Photos' : kind === 'audio' ? 'Voice notes' : 'Documents'
    return `${label} must be ${formatChatBytes(limit)} or smaller.`
  }
  if (file.size > CHAT_ATTACHMENT_MAX_BYTES) {
    return `Attachments must be ${formatChatBytes(CHAT_ATTACHMENT_MAX_BYTES)} or smaller.`
  }
  return null
}

function safeFileName(name: string): string {
  const base = name.replace(/[^\w.\-()+ ]+/g, '_').trim() || 'file'
  return base.slice(0, 120)
}

/** Shrink gallery photos before upload to cut storage/bandwidth. */
export async function prepareChatAttachment(file: File): Promise<File> {
  const kind = chatAttachmentKind(file.type)
  if (kind !== 'image' || file.type === 'image/gif') {
    return file
  }

  try {
    const bitmap = await createImageBitmap(file)
    const maxEdge = 1600
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))

    if (scale >= 0.98 && file.size <= 1.5 * 1024 * 1024) {
      bitmap.close()
      return file
    }

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      bitmap.close()
      return file
    }
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), 'image/jpeg', 0.82)
    })
    if (!blob || blob.size >= file.size) {
      return file
    }

    const base = file.name.replace(/\.[^.]+$/, '') || 'photo'
    return new File([blob], `${base}.jpg`, { type: 'image/jpeg' })
  } catch {
    return file
  }
}

export async function getChatUploadUsageToday(userId: string): Promise<number> {
  const { supabase } = await import('@/lib/supabase')
  const start = new Date()
  start.setHours(0, 0, 0, 0)

  const { data, error } = await supabase
    .from('chat_messages')
    .select('attachment_bytes')
    .eq('sender_id', userId)
    .not('attachment_path', 'is', null)
    .gte('created_at', start.toISOString())

  if (error) {
    throw new Error(error.message || 'Could not check upload budget.')
  }

  return (data ?? []).reduce((sum, row) => sum + Number(row.attachment_bytes ?? 0), 0)
}

export async function assertChatUploadBudget(
  userId: string,
  nextBytes: number,
): Promise<void> {
  const used = await getChatUploadUsageToday(userId)
  if (used + nextBytes > CHAT_DAILY_UPLOAD_BUDGET_BYTES) {
    throw new Error(
      `Daily chat upload limit reached (${formatChatBytes(CHAT_DAILY_UPLOAD_BUDGET_BYTES)}). Try again tomorrow.`,
    )
  }
}

export async function uploadChatAttachment(
  userId: string,
  file: File,
): Promise<{ path: string; mime: string; name: string; bytes: number }> {
  const prepared = await prepareChatAttachment(file)
  const validationError = validateChatAttachment(prepared)
  if (validationError) {
    throw new Error(validationError)
  }

  await assertChatUploadBudget(userId, prepared.size)

  const mime = prepared.type || 'application/octet-stream'
  const objectName = `${crypto.randomUUID()}_${safeFileName(prepared.name)}`
  const path = `${userId}/${objectName}`

  const { supabase } = await import('@/lib/supabase')
  const { error } = await supabase.storage.from(CHAT_BUCKET).upload(path, prepared, {
    contentType: mime,
    upsert: false,
  })

  if (error) {
    throw new Error(error.message || 'Could not upload attachment.')
  }

  return {
    path,
    mime,
    name: prepared.name || objectName,
    bytes: prepared.size,
  }
}

export async function createChatAttachmentUrl(path: string): Promise<string | null> {
  const { supabase } = await import('@/lib/supabase')
  const { data, error } = await supabase.storage
    .from(CHAT_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SEC)

  if (error || !data?.signedUrl) {
    return null
  }
  return data.signedUrl
}

/** Prefer a MediaRecorder mime type the browser actually supports. */
export function pickVoiceRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ]
  return candidates.find((type) => MediaRecorder.isTypeSupported(type))
}

export function voiceNoteFileName(mime: string): string {
  if (mime.includes('ogg')) return `voice-${Date.now()}.ogg`
  if (mime.includes('mp4') || mime.includes('m4a')) return `voice-${Date.now()}.m4a`
  return `voice-${Date.now()}.webm`
}
