import { useEffect, useState } from 'react'
import { Download, FileText } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import type { ChatMessage } from '@/types'
import { parsePortalCallRoomKey } from '@/features/chat/callInvite'
import { formatMessageTime, resolveSenderLabel } from '@/features/chat/chat-utils'
import {
  chatAttachmentKind,
  createChatAttachmentUrl,
} from '@/features/chat/chatAttachments'

interface ChatBubbleProps {
  message: ChatMessage
  isOwn: boolean
  currentUserId?: string
  adminUserId?: string | null
  onJoinCall?: (roomKey: string) => void
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function ChatAttachment({ message, isOwn }: { message: ChatMessage; isOwn: boolean }) {
  const path = message.attachment_path
  const mime = message.attachment_mime
  const name = message.attachment_name ?? 'Attachment'
  const kind = chatAttachmentKind(mime)
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!path) return
    let cancelled = false
    void createChatAttachmentUrl(path).then((signed) => {
      if (cancelled) return
      if (!signed) {
        setFailed(true)
        return
      }
      setUrl(signed)
    })
    return () => {
      cancelled = true
    }
  }, [path])

  if (!path) return null

  if (failed) {
    return (
      <p className={`mt-2 text-[12px] ${isOwn ? 'text-ink-inverse/70' : 'text-muted'}`}>
        This attachment can’t be opened. Ask the sender to resend it.
      </p>
    )
  }

  if (!url) {
    return (
      <p className={`mt-2 text-[12px] ${isOwn ? 'text-ink-inverse/70' : 'text-muted'}`}>
        Loading attachment…
      </p>
    )
  }

  if (kind === 'image') {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="mt-2 block">
        <img
          src={url}
          alt={name}
          className="max-h-64 max-w-full rounded-md object-contain"
        />
      </a>
    )
  }

  if (kind === 'audio') {
    return (
      <div className="mt-2 min-w-[220px]">
        <audio controls preload="metadata" src={url} className="w-full">
          <track kind="captions" />
        </audio>
      </div>
    )
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      download={name}
      className={`mt-2 flex items-center gap-2 rounded-md border px-3 py-2 text-[13px] ${
        isOwn
          ? 'border-ink-inverse/20 text-ink-inverse hover:bg-ink-inverse/10'
          : 'border-border text-ink hover:bg-hover'
      }`}
    >
      <FileText className="h-4 w-4 shrink-0 opacity-80" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="shrink-0 text-[11px] opacity-70">
        {formatBytes(message.attachment_bytes)}
      </span>
      <Download className="h-4 w-4 shrink-0 opacity-80" aria-hidden />
    </a>
  )
}

export function ChatBubble({
  message,
  isOwn,
  currentUserId,
  adminUserId = null,
  onJoinCall,
}: ChatBubbleProps) {
  const senderLabel =
    message.sender_name ??
    resolveSenderLabel(message, currentUserId, adminUserId, new Map())
  const callRoom = parsePortalCallRoomKey(message.body)
  const displayBody = callRoom
    ? message.body
        ?.replace(/::portal-call::[a-zA-Z0-9_-]+::portal-call::\n?/, '')
        .trim()
    : message.body
  const hasBody = Boolean(displayBody?.trim())

  return (
    <div className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[85%] rounded-lg px-4 py-3 ${
          isOwn ? 'bg-ink text-ink-inverse' : 'bg-surface text-ink'
        }`}
      >
        <p className="text-xs font-semibold opacity-80">{senderLabel}</p>
        {message.is_auto_reply && (
          <p className="text-[10px] uppercase tracking-wide opacity-60">Bot</p>
        )}
        <ChatAttachment message={message} isOwn={isOwn} />
        {hasBody ? (
          <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{displayBody}</p>
        ) : null}
        {callRoom && onJoinCall ? (
          <Button
            type="button"
            size="sm"
            variant={isOwn ? 'secondary' : 'primary'}
            className="mt-2"
            onClick={() => onJoinCall(callRoom)}
          >
            Join call
          </Button>
        ) : null}
        <p className={`mt-2 text-[11px] ${isOwn ? 'text-ink-inverse/70' : 'text-muted'}`}>
          {message.pending
            ? 'Sending…'
            : formatMessageTime(message.created_at)}
        </p>
      </div>
    </div>
  )
}
