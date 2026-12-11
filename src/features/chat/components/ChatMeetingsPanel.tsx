import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import type { ChatChannel } from '@/types/database'

export interface ChatMeeting {
  id: string
  channel: ChatChannel
  land_id: string | null
  project_id: string | null
  conversation_id: string | null
  title: string
  room_key: string
  scheduled_at: string | null
  status: 'scheduled' | 'live' | 'ended'
  created_by: string
  created_at: string
}

interface ChatMeetingsPanelProps {
  channel: ChatChannel
  landId: string | null
  projectId?: string | null
  conversationId?: string | null
  onJoin: (roomKey: string, title: string) => void
}

function formatWhen(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export function ChatMeetingsPanel({
  channel,
  landId,
  projectId = null,
  conversationId = null,
  onJoin,
}: ChatMeetingsPanelProps) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [title, setTitle] = useState('')
  const [when, setWhen] = useState('')
  const [error, setError] = useState<string | null>(null)

  const scopeKey = [
    channel,
    landId ?? '',
    projectId ?? '',
    conversationId ?? '',
  ].join(':')

  const meetingsQuery = useQuery({
    queryKey: ['chat-meetings', scopeKey],
    enabled: Boolean(user),
    queryFn: async (): Promise<ChatMeeting[]> => {
      let query = supabase
        .from('chat_meetings')
        .select(
          'id, channel, land_id, project_id, conversation_id, title, room_key, scheduled_at, status, created_by, created_at',
        )
        .eq('channel', channel)
        .neq('status', 'ended')
        .order('scheduled_at', { ascending: true, nullsFirst: false })
        .limit(20)

      if (landId) query = query.eq('land_id', landId)
      else query = query.is('land_id', null)

      if (projectId) query = query.eq('project_id', projectId)
      else query = query.is('project_id', null)

      if (conversationId) query = query.eq('conversation_id', conversationId)
      else query = query.is('conversation_id', null)

      const { data, error: queryError } = await query
      if (queryError) throw queryError
      return (data ?? []) as ChatMeeting[]
    },
  })

  const createMeeting = useMutation({
    mutationFn: async (input: {
      title: string
      scheduledAt: string | null
      startNow: boolean
    }) => {
      if (!user) throw new Error('Sign in required')
      const roomKey = `mtg-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
      const { data, error: insertError } = await supabase
        .from('chat_meetings')
        .insert({
          channel,
          land_id: landId,
          project_id: projectId,
          conversation_id: conversationId,
          title: input.title,
          room_key: roomKey,
          scheduled_at: input.scheduledAt,
          status: input.startNow ? 'live' : 'scheduled',
          created_by: user.id,
        })
        .select(
          'id, channel, land_id, project_id, conversation_id, title, room_key, scheduled_at, status, created_by, created_at',
        )
        .single()
      if (insertError) throw insertError
      return data as ChatMeeting
    },
    onSuccess: (meeting) => {
      void queryClient.invalidateQueries({ queryKey: ['chat-meetings', scopeKey] })
      if (meeting.status === 'live') {
        onJoin(meeting.room_key, meeting.title)
      }
    },
  })

  const markLive = useMutation({
    mutationFn: async (meeting: ChatMeeting) => {
      const { error: updateError } = await supabase
        .from('chat_meetings')
        .update({ status: 'live' })
        .eq('id', meeting.id)
      if (updateError) throw updateError
      return meeting
    },
    onSuccess: (meeting) => {
      void queryClient.invalidateQueries({ queryKey: ['chat-meetings', scopeKey] })
      onJoin(meeting.room_key, meeting.title)
    },
  })

  const meetings = meetingsQuery.data ?? []
  const upcoming = useMemo(
    () =>
      meetings.filter(
        (m) => m.status === 'scheduled' || m.status === 'live',
      ),
    [meetings],
  )

  const submit = (event: FormEvent, startNow: boolean) => {
    event.preventDefault()
    setError(null)
    const nextTitle = title.trim() || 'Channel meeting'
    const scheduledAt = startNow
      ? new Date().toISOString()
      : when
        ? new Date(when).toISOString()
        : null
    if (!startNow && !when) {
      setError('Pick a date and time, or start now.')
      return
    }
    createMeeting.mutate(
      { title: nextTitle, scheduledAt, startNow },
      {
        onError: (err) => {
          setError(err instanceof Error ? err.message : 'Could not create meeting.')
        },
        onSuccess: () => {
          setTitle('')
          setWhen('')
        },
      },
    )
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-surface px-4 py-3">
      <div>
        <p className="text-sm font-medium text-ink">Channel meetings</p>
        <p className="mt-0.5 text-[12px] text-muted">
          Schedule or start a meeting for this channel. Everyone here can join
          inside the portal.
        </p>
      </div>

      {upcoming.length > 0 ? (
        <ul className="space-y-2">
          {upcoming.map((meeting) => (
            <li
              key={meeting.id}
              className="flex flex-wrap items-center justify-between gap-2 text-[13px]"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-ink">{meeting.title}</p>
                <p className="text-[12px] text-muted">
                  {meeting.status === 'live'
                    ? 'Live now'
                    : meeting.scheduled_at
                      ? formatWhen(meeting.scheduled_at)
                      : 'Scheduled'}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant={meeting.status === 'live' ? 'primary' : 'secondary'}
                disabled={markLive.isPending}
                onClick={() => {
                  if (meeting.status === 'live') {
                    onJoin(meeting.room_key, meeting.title)
                  } else {
                    markLive.mutate(meeting)
                  }
                }}
              >
                {meeting.status === 'live' ? 'Join' : 'Start'}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[12px] text-muted">No upcoming meetings.</p>
      )}

      <form className="space-y-2 border-t border-border pt-3" onSubmit={(e) => submit(e, false)}>
        <input
          className="ui-input"
          placeholder="Meeting title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={120}
        />
        <input
          className="ui-input"
          type="datetime-local"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
        {error ? (
          <p className="ui-alert-danger" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={createMeeting.isPending}
          >
            Schedule
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={createMeeting.isPending}
            onClick={(event) => {
              event.preventDefault()
              submit(event as unknown as FormEvent, true)
            }}
          >
            Start now
          </Button>
        </div>
      </form>
    </div>
  )
}
