import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { FileText, Image as ImageIcon, Mic, Paperclip, Square, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { IconActionButton } from '@/components/ui/IconActionButton'
import {
  CHAT_VOICE_MAX_SECONDS,
  pickVoiceRecorderMime,
  validateChatAttachment,
  voiceNoteFileName,
} from '@/features/chat/chatAttachments'
import type { SendChatPayload } from '@/features/chat/useChat'

const MAX_LENGTH = 1000
const COUNTER_THRESHOLD = 800

interface ChatInputProps {
  onSend: (payload: string | SendChatPayload) => void | Promise<void>
  disabled?: boolean
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function ChatInput({ onSend, disabled = false }: ChatInputProps) {
  const [value, setValue] = useState('')
  const [attachment, setAttachment] = useState<File | null>(null)
  const [attachError, setAttachError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [attachMenuOpen, setAttachMenuOpen] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  const imageInputRef = useRef<HTMLInputElement>(null)
  const docInputRef = useRef<HTMLInputElement>(null)
  const attachMenuRef = useRef<HTMLDivElement>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<number | null>(null)

  const busy = disabled || isSubmitting
  const canSend = Boolean(value.trim() || attachment) && !busy && !recording

  useEffect(() => {
    return () => {
      stopRecorder(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unmount cleanup only
  }, [])

  useEffect(() => {
    if (!attachMenuOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (!attachMenuRef.current?.contains(event.target as Node)) {
        setAttachMenuOpen(false)
      }
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setAttachMenuOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [attachMenuOpen])

  useEffect(() => {
    if (!attachment?.type.startsWith('audio/')) {
      setPreviewUrl((current) => {
        if (current) URL.revokeObjectURL(current)
        return null
      })
      return
    }
    const url = URL.createObjectURL(attachment)
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current)
      return url
    })
    return () => {
      URL.revokeObjectURL(url)
    }
  }, [attachment])

  const clearTimer = () => {
    if (timerRef.current != null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }

  const stopMediaTracks = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }

  const stopRecorder = (finalize: boolean) => {
    clearTimer()
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') {
      if (!finalize) {
        recorder.ondataavailable = null
        recorder.onstop = null
      }
      try {
        recorder.stop()
      } catch {
        // already stopped
      }
    }
    recorderRef.current = null
    if (!finalize) {
      chunksRef.current = []
      stopMediaTracks()
      setRecording(false)
      setRecordSeconds(0)
    }
  }

  const pickFile = (file: File | undefined) => {
    setAttachMenuOpen(false)
    setAttachError(null)
    if (!file) return
    const error = validateChatAttachment(file)
    if (error) {
      setAttachError(error)
      return
    }
    setAttachment(file)
  }

  const startRecording = async () => {
    setAttachError(null)
    setAttachMenuOpen(false)

    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setAttachError('Voice notes are not supported in this browser.')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const mimeType = pickVoiceRecorderMime()
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream)

      chunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data)
        }
      }
      recorder.onstop = () => {
        clearTimer()
        const blobType = recorder.mimeType || mimeType || 'audio/webm'
        const blob = new Blob(chunksRef.current, { type: blobType })
        chunksRef.current = []
        stopMediaTracks()
        setRecording(false)
        setRecordSeconds(0)
        recorderRef.current = null

        if (blob.size < 256) {
          setAttachError('Voice note was too short. Try again.')
          return
        }

        const file = new File([blob], voiceNoteFileName(blobType), { type: blobType })
        const error = validateChatAttachment(file)
        if (error) {
          setAttachError(error)
          return
        }
        setAttachment(file)
      }

      recorderRef.current = recorder
      recorder.start(250)
      setRecording(true)
      setRecordSeconds(0)
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((seconds) => {
          const next = seconds + 1
          if (next >= CHAT_VOICE_MAX_SECONDS) {
            // Auto-stop at cap to keep voice traffic bounded.
            window.setTimeout(() => stopRecorder(true), 0)
          }
          return next
        })
      }, 1000)
    } catch {
      stopMediaTracks()
      setAttachError('Microphone permission is required for voice notes.')
    }
  }

  const toggleRecording = () => {
    if (recording) {
      stopRecorder(true)
      return
    }
    void startRecording()
  }

  const submit = async () => {
    const trimmed = value.trim()
    if ((!trimmed && !attachment) || busy || recording) {
      return
    }

    setIsSubmitting(true)
    setAttachError(null)
    try {
      await onSend({ body: trimmed, file: attachment })
      setValue('')
      setAttachment(null)
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : 'Could not send message.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void submit()
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submit()
  }

  const recordLabel = `${String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:${String(
    recordSeconds % 60,
  ).padStart(2, '0')}`

  return (
    <form onSubmit={handleSubmit} className="border-t border-border bg-surface-elevated p-4">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={(event) => {
          pickFile(event.target.files?.[0])
          event.target.value = ''
        }}
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
        className="hidden"
        onChange={(event) => {
          pickFile(event.target.files?.[0])
          event.target.value = ''
        }}
      />

      {attachment ? (
        <div className="mb-3 space-y-2 rounded-lg border border-border bg-surface px-3 py-2 text-[13px]">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-ink">
              {attachment.name}
              <span className="text-muted"> · {formatBytes(attachment.size)}</span>
            </span>
            <button
              type="button"
              className="rounded-md p-1 text-muted hover:bg-hover hover:text-ink"
              aria-label="Remove attachment"
              onClick={() => setAttachment(null)}
              disabled={busy}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
          {previewUrl && attachment.type.startsWith('audio/') ? (
            <audio
              controls
              preload="metadata"
              src={previewUrl}
              className="w-full"
              aria-label="Voice note preview"
            >
              <track kind="captions" />
            </audio>
          ) : null}
        </div>
      ) : null}

      {recording ? (
        <p className="mb-3 text-[13px] font-medium text-danger" aria-live="polite">
          Recording voice note… {recordLabel}
        </p>
      ) : null}

      {attachError ? (
        <p className="ui-alert-danger mb-3" role="alert">
          {attachError}
        </p>
      ) : null}

      <div className="flex items-end gap-2">
        <div className="relative" ref={attachMenuRef}>
          <IconActionButton
            label="Attach"
            icon={<Paperclip className="h-4 w-4" aria-hidden />}
            disabled={busy || recording}
            onClick={() => setAttachMenuOpen((open) => !open)}
            aria-expanded={attachMenuOpen}
          />
          {attachMenuOpen ? (
            <div className="absolute bottom-full left-0 z-10 mb-2 w-44 overflow-hidden rounded-lg border border-border bg-surface-elevated shadow-md">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[13px] text-ink hover:bg-hover"
                onClick={() => imageInputRef.current?.click()}
              >
                <ImageIcon className="h-4 w-4 text-muted" aria-hidden />
                Photo / gallery
              </button>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[13px] text-ink hover:bg-hover"
                onClick={() => docInputRef.current?.click()}
              >
                <FileText className="h-4 w-4 text-muted" aria-hidden />
                Document
              </button>
            </div>
          ) : null}
        </div>

        <IconActionButton
          label={recording ? 'Stop recording' : 'Voice note'}
          icon={
            recording ? (
              <Square className="h-4 w-4" aria-hidden />
            ) : (
              <Mic className="h-4 w-4" aria-hidden />
            )
          }
          variant={recording ? 'danger' : 'secondary'}
          disabled={busy}
          onClick={toggleRecording}
        />

        <div className="flex-1">
          <textarea
            value={value}
            onChange={(event) => setValue(event.target.value.slice(0, MAX_LENGTH))}
            onKeyDown={handleKeyDown}
            rows={2}
            disabled={busy || recording}
            placeholder={attachment ? 'Add a caption (optional)…' : 'Type a message…'}
            className="ui-input resize-none disabled:bg-surface"
          />
          {value.length > COUNTER_THRESHOLD && (
            <p className="mt-1 text-right text-xs text-muted">
              {value.length}/{MAX_LENGTH}
            </p>
          )}
        </div>

        <Button
          type="submit"
          disabled={!canSend}
          aria-label="Send message"
          className="h-11 w-11 shrink-0 rounded-md px-0"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Button>
      </div>

      <p className="mt-2 text-[12px] text-muted">
        Photos/docs/voice notes · voice max {Math.floor(CHAT_VOICE_MAX_SECONDS / 60)}{' '}
        min · daily upload budget applies · older attachments are cleaned up
        automatically.
      </p>
    </form>
  )
}
