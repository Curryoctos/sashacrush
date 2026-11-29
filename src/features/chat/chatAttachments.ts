export const CHAT_BUCKET = 'chat'
export const CHAT_ATTACHMENT_MAX_BYTES = 15 * 1024 * 1024
export const SIGNED_URL_TTL_SEC = 3600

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

export type ChatAttachmentKind = 'image' | 'document' | 'audio' | 'other'

export function chatAttachmentKind(mime: string | null | undefined): ChatAttachmentKind {
  if (!mime) return 'other'
  if (IMAGE_TYPES.has(mime) || mime.startsWith('image/')) return 'image'
  if (AUDIO_TYPES.has(mime) || mime.startsWith('audio/')) return 'audio'
  if (DOC_TYPES.has(mime)) return 'document'
  return 'other'
}

export function validateChatAttachment(file: File): string | null {
  if (file.size <= 0) {
    return 'That file is empty.'
  }
  if (file.size > CHAT_ATTACHMENT_MAX_BYTES) {
    return 'Attachments must be 15 MB or smaller.'
  }
  const mime = file.type || 'application/octet-stream'
  if (
    !IMAGE_TYPES.has(mime) &&
    !DOC_TYPES.has(mime) &&
    !AUDIO_TYPES.has(mime) &&
    !mime.startsWith('image/') &&
    !mime.startsWith('audio/')
  ) {
    return 'Unsupported file type. Use an image, PDF/Word doc, or voice note.'
  }
  return null
}

function safeFileName(name: string): string {
  const base = name.replace(/[^\w.\-()+ ]+/g, '_').trim() || 'file'
  return base.slice(0, 120)
}

export async function uploadChatAttachment(
  userId: string,
  file: File,
): Promise<{ path: string; mime: string; name: string; bytes: number }> {
  const validationError = validateChatAttachment(file)
  if (validationError) {
    throw new Error(validationError)
  }

  const mime = file.type || 'application/octet-stream'
  const objectName = `${crypto.randomUUID()}_${safeFileName(file.name)}`
  const path = `${userId}/${objectName}`

  // Lazy import so pure helpers stay unit-testable without Vite env.
  const { supabase } = await import('@/lib/supabase')
  const { error } = await supabase.storage.from(CHAT_BUCKET).upload(path, file, {
    contentType: mime,
    upsert: false,
  })

  if (error) {
    throw new Error(error.message || 'Could not upload attachment.')
  }

  return {
    path,
    mime,
    name: file.name || objectName,
    bytes: file.size,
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
