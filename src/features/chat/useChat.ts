import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useAuth } from '@/hooks/useAuth'
import { getAutoReply, isAutoReplyBody, shouldAutoReply } from '@/features/chat/autoReply'
import { notifyAdminSellerMessage, notifySellerAdminMessage } from '@/features/chat/notify'
import {
  messageMatchesContext,
} from '@/features/chat/chat-utils'
import { fetchAdminUserId } from '@/features/chat/fetchAdminUserId'
import { uploadChatAttachment } from '@/features/chat/chatAttachments'
import { formatSupabaseError, isRlsViolation } from '@/lib/supabase-errors'
import { supabase } from '@/lib/supabase'
import type { ChatMessage } from '@/types'
import type { ChatChannel } from '@/types/database'
import type { Database } from '@/types/database'

export interface SendChatPayload {
  body?: string
  file?: File | null
}

const MESSAGE_SELECT =
  'id, channel, land_id, project_id, peer_id, conversation_id, sender_id, body, created_at, attachment_path, attachment_mime, attachment_name, attachment_bytes'

type UserProfile = Pick<
  Database['public']['Tables']['users']['Row'],
  'id' | 'full_name' | 'email'
>

const HISTORY_LIMIT = 500

function sortMessages(messages: ChatMessage[]): ChatMessage[] {
  return [...messages].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  )
}

function buildHistoryQuery(
  channel: ChatChannel,
  landId: string | null,
  projectId: string | null,
  conversationId: string | null,
) {
  let query = supabase
    .from('chat_messages')
    .select(MESSAGE_SELECT)
    .eq('channel', channel)
    .order('created_at', { ascending: true })
    .limit(HISTORY_LIMIT)

  if (projectId) {
    query = query.eq('project_id', projectId)
  } else if (channel === 'executive_channel' && !landId) {
    query = query.is('land_id', null).is('project_id', null)
  } else if (landId) {
    query = query.eq('land_id', landId)
  }

  if (conversationId) {
    query = query.eq('conversation_id', conversationId)
  } else {
    // Legacy shared channel thread (no membership row).
    query = query.is('conversation_id', null).is('peer_id', null)
  }

  return query
}

async function enrichMessages(
  rows: ChatMessage[],
  currentUserId: string | undefined,
  _adminUserId: string | null,
  channel: ChatChannel,
  userRole: string | undefined,
): Promise<ChatMessage[]> {
  const senderIds = [...new Set(rows.map((row) => row.sender_id))]
  const profiles = new Map<string, UserProfile>()

  if (senderIds.length > 0) {
    const { data } = await supabase
      .from('users')
      .select('id, full_name, email')
      .in('id', senderIds)

    for (const profile of data ?? []) {
      profiles.set(profile.id, profile)
    }
  }

  return rows.map((row) => {
    const profile = profiles.get(row.sender_id)
    const isFromCurrentUser = row.sender_id === currentUserId
    const isAutoReply = isAutoReplyBody(row.body)
    const isPrivateThread = Boolean(row.peer_id || row.conversation_id)

    let senderName = profile?.full_name ?? profile?.email
    if (channel === 'seller_channel' && userRole === 'seller' && !isFromCurrentUser) {
      if (isPrivateThread) {
        senderName = profile?.full_name ?? profile?.email ?? 'Team member'
      } else {
        senderName = isAutoReply ? 'Automated reply' : 'SashaCrush'
      }
    } else if (isAutoReply) {
      senderName = 'Automated reply'
    }

    return {
      ...row,
      is_auto_reply: isAutoReply,
      sender_name: senderName,
    }
  })
}

export function useChat(
  landId: string | null,
  channel: ChatChannel,
  projectId: string | null = null,
  conversationId: string | null = null,
) {
  const { user } = useAuth()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isSending, setIsSending] = useState(false)
  const adminUserIdRef = useRef<string | null>(null)
  const realtimeRef = useRef<RealtimeChannel | null>(null)

  const normalizedLandId = landId || null
  const normalizedProjectId = projectId || null
  const normalizedConversationId = conversationId || null

  const loadMessages = useCallback(async () => {
    setIsLoading(true)
    setError(null)

    try {
      if (!adminUserIdRef.current) {
        adminUserIdRef.current = await fetchAdminUserId()
      }

      const { data, error: queryError } = await buildHistoryQuery(
        channel,
        normalizedLandId,
        normalizedProjectId,
        normalizedConversationId,
      )

      if (queryError) {
        if (isRlsViolation(queryError)) {
          setMessages([])
          setError('You do not have permission to view this conversation.')
          return
        }
        throw queryError
      }

      const enriched = await enrichMessages(
        (data ?? []) as ChatMessage[],
        user?.id,
        adminUserIdRef.current,
        channel,
        user?.role,
      )
      setMessages(sortMessages(enriched))
    } catch (err) {
      setMessages([])
      setError(formatSupabaseError(err as Error))
    } finally {
      setIsLoading(false)
    }
  }, [
    channel,
    normalizedLandId,
    normalizedProjectId,
    normalizedConversationId,
    user?.id,
    user?.role,
  ])

  useEffect(() => {
    void loadMessages()
  }, [loadMessages])

  useEffect(() => {
    const topic = `chat:${channel}:${normalizedProjectId ?? normalizedLandId ?? 'global'}:${normalizedConversationId ?? 'shared'}`
    const filter = normalizedConversationId
      ? `conversation_id=eq.${normalizedConversationId}`
      : normalizedProjectId
        ? `channel=eq.${channel},project_id=eq.${normalizedProjectId}`
        : channel === 'executive_channel' && !normalizedLandId
          ? `channel=eq.${channel}`
          : `channel=eq.${channel},land_id=eq.${normalizedLandId}`

    const realtimeChannel = supabase
      .channel(topic)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_messages',
          filter,
        },
        (payload) => {
          const incoming = payload.new as ChatMessage
          if (
            !messageMatchesContext(
              incoming,
              channel,
              normalizedLandId,
              normalizedProjectId,
              normalizedConversationId,
            )
          ) {
            return
          }

          void (async () => {
            if (!adminUserIdRef.current) {
              adminUserIdRef.current = await fetchAdminUserId()
            }

            const [enriched] = await enrichMessages(
              [incoming],
              user?.id,
              adminUserIdRef.current,
              channel,
              user?.role,
            )

            setMessages((current) => {
              if (current.some((message) => message.id === enriched.id)) {
                return current
              }
              return sortMessages([...current, enriched])
            })
          })()
        },
      )
      .subscribe()

    realtimeRef.current = realtimeChannel

    return () => {
      if (realtimeRef.current) {
        void supabase.removeChannel(realtimeRef.current)
        realtimeRef.current = null
      }
    }
  }, [
    channel,
    normalizedLandId,
    normalizedProjectId,
    normalizedConversationId,
    user?.id,
    user?.role,
  ])

  const sendMessage = useCallback(
    async (payload: string | SendChatPayload) => {
      if (!user) {
        return
      }

      const input =
        typeof payload === 'string' ? { body: payload, file: null } : payload
      const trimmed = (input.body ?? '').trim()
      const file = input.file ?? null

      if (!trimmed && !file) {
        return
      }

      setIsSending(true)
      setError(null)

      const optimisticId = `optimistic-${crypto.randomUUID()}`
      const optimistic: ChatMessage = {
        id: optimisticId,
        channel,
        land_id: normalizedProjectId ? null : normalizedLandId,
        project_id: normalizedProjectId,
        conversation_id: normalizedConversationId,
        peer_id: null,
        sender_id: user.id,
        body: trimmed,
        created_at: new Date().toISOString(),
        attachment_path: null,
        attachment_mime: file?.type ?? null,
        attachment_name: file?.name ?? null,
        attachment_bytes: file?.size ?? null,
        sender_name: 'You',
        pending: true,
      }
      setMessages((current) => sortMessages([...current, optimistic]))

      let uploadedPath: string | null = null

      try {
        let attachment:
          | {
              path: string
              mime: string
              name: string
              bytes: number
            }
          | null = null

        if (file) {
          attachment = await uploadChatAttachment(user.id, file)
          uploadedPath = attachment.path
        }

        const { data: inserted, error: insertError } = await supabase
          .from('chat_messages')
          .insert({
            channel,
            land_id: normalizedProjectId ? null : normalizedLandId,
            project_id: normalizedProjectId,
            conversation_id: normalizedConversationId,
            peer_id: null,
            sender_id: user.id,
            body: trimmed,
            attachment_path: attachment?.path ?? null,
            attachment_mime: attachment?.mime ?? null,
            attachment_name: attachment?.name ?? null,
            attachment_bytes: attachment?.bytes ?? null,
          })
          .select(MESSAGE_SELECT)
          .single()

        if (insertError) {
          if (uploadedPath) {
            void supabase.storage.from('chat').remove([uploadedPath])
          }
          if (isRlsViolation(insertError)) {
            const message =
              'You do not have permission to send messages in this conversation.'
            setError(message)
            setMessages((current) =>
              current.filter((row) => row.id !== optimisticId),
            )
            throw new Error(message)
          }
          throw insertError
        }

        uploadedPath = null

        if (inserted) {
          const [enriched] = await enrichMessages(
            [inserted as ChatMessage],
            user.id,
            adminUserIdRef.current,
            channel,
            user.role,
          )
          setMessages((current) => {
            const withoutOptimistic = current.filter(
              (row) => row.id !== optimisticId && row.id !== enriched.id,
            )
            return sortMessages([...withoutOptimistic, enriched])
          })
        } else {
          setMessages((current) =>
            current.filter((row) => row.id !== optimisticId),
          )
        }

        if (
          shouldAutoReply(channel) &&
          user.role === 'seller' &&
          normalizedLandId &&
          trimmed &&
          !normalizedConversationId
        ) {
          const reply = getAutoReply(trimmed)
          if (reply) {
            window.setTimeout(() => {
              void supabase
                .rpc('send_chat_auto_reply', {
                  p_land_id: normalizedLandId,
                  p_body: reply,
                })
                .then(({ error: replyError }) => {
                  if (replyError) {
                    console.error('Auto-reply failed:', replyError.message)
                  }
                })
            }, 1000)
          }
        }

        // Always notify staff of seller messages (auto-reply does not replace email).
        if (user.role === 'seller' && normalizedLandId && inserted?.id) {
          void notifyAdminSellerMessage(inserted.id, normalizedLandId)
        }

        if (
          (user.role === 'admin' || user.role === 'agent') &&
          normalizedLandId &&
          inserted?.id &&
          channel === 'seller_channel'
        ) {
          void notifySellerAdminMessage(inserted.id, normalizedLandId)
        }
      } catch (err) {
        if (uploadedPath) {
          void supabase.storage.from('chat').remove([uploadedPath])
        }
        setMessages((current) =>
          current.filter((row) => row.id !== optimisticId),
        )
        const message = formatSupabaseError(err as Error)
        setError(message)
        throw new Error(message)
      } finally {
        setIsSending(false)
      }
    },
    [channel, normalizedLandId, normalizedProjectId, normalizedConversationId, user],
  )

  return {
    messages,
    sendMessage,
    isLoading,
    error,
    isSending,
    reload: loadMessages,
  }
}
