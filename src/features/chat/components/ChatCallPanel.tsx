import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/Button'

interface ChatCallPanelProps {
  roomKey: string
  title: string
}

/** In-portal video meeting via Jitsi (no external app install). */
export function ChatCallPanel({ roomKey, title }: ChatCallPanelProps) {
  const [open, setOpen] = useState(false)
  const roomName = useMemo(
    () => `sashacrush-${roomKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`,
    [roomKey],
  )
  const src = `https://meet.jit.si/${roomName}#userInfo.displayName="${encodeURIComponent(title)}"`

  if (!open) {
    return (
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Voice / video call
      </Button>
    )
  }

  return (
    <div className="space-y-2 border-b border-border px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-ink">Meeting · {title}</p>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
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
