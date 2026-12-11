import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { jitsiRoomSrc } from '@/features/chat/callInvite'

interface ChatCallPanelProps {
  roomKey: string
  title: string
  /** When set, open that room (peer joined from invite / meeting). */
  activeRoomKey?: string | null
  /** Fired once when the local user starts/opens the call (for chat invite). */
  onCallStarted?: (roomKey: string) => void
  onCallEnded?: () => void
}

/** In-portal voice/video via Jitsi — no external app install. */
export function ChatCallPanel({
  roomKey,
  title,
  activeRoomKey = null,
  onCallStarted,
  onCallEnded,
}: ChatCallPanelProps) {
  const [open, setOpen] = useState(false)
  const [announced, setAnnounced] = useState(false)

  const normalizedKey = useMemo(
    () => roomKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
    [roomKey],
  )
  const liveKey = activeRoomKey || (open ? normalizedKey : null)
  const src = liveKey ? jitsiRoomSrc(liveKey, title) : null

  useEffect(() => {
    if (activeRoomKey) {
      setOpen(true)
    }
  }, [activeRoomKey])

  const openCall = () => {
    setOpen(true)
    if (!announced) {
      setAnnounced(true)
      onCallStarted?.(normalizedKey)
    }
  }

  if (!open || !src) {
    return (
      <Button type="button" variant="secondary" size="sm" onClick={openCall}>
        Voice / video call
      </Button>
    )
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-ink">Call · {title}</p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setOpen(false)
            onCallEnded?.()
          }}
        >
          End
        </Button>
      </div>
      <iframe
        title="Portal meeting"
        src={src}
        allow="camera; microphone; fullscreen; display-capture; autoplay"
        className="h-[min(50vh,420px)] w-full rounded-md border border-border bg-black"
      />
    </div>
  )
}
