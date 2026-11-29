import { useCallback, useEffect, useState } from 'react'
import { formatSupabaseError } from '@/lib/supabase-errors'
import { supabase } from '@/lib/supabase'
import type { ChatChannel } from '@/types/database'

export interface ChatConversationSummary {
  id: string
  channel: ChatChannel
  land_id: string | null
  project_id: string | null
  kind: 'direct' | 'group'
  title: string | null
  created_at: string
  member_count: number
  member_names: string | null
}

export function conversationLabel(conv: ChatConversationSummary): string {
  if (conv.kind === 'group') {
    return conv.title?.trim() || 'Group conversation'
  }
  return conv.member_names?.trim() || 'Direct conversation'
}

export function useChatConversations(
  channel: ChatChannel,
  landId: string | null,
  projectId: string | null = null,
) {
  const [conversations, setConversations] = useState<ChatConversationSummary[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (channel === 'seller_channel' && !landId && !projectId) {
      setConversations([])
      return
    }

    setIsLoading(true)
    setError(null)
    try {
      const { data, error: rpcError } = await supabase.rpc('list_chat_conversations', {
        p_channel: channel,
        p_land_id: landId,
        p_project_id: projectId,
      })

      if (rpcError) {
        throw rpcError
      }

      setConversations(
        (data ?? []).map((row) => ({
          id: row.id,
          channel: row.channel as ChatChannel,
          land_id: row.land_id,
          project_id: row.project_id,
          kind: row.kind as 'direct' | 'group',
          title: row.title,
          created_at: row.created_at,
          member_count: row.member_count,
          member_names: row.member_names,
        })),
      )
    } catch (err) {
      setConversations([])
      setError(formatSupabaseError(err as Error))
    } finally {
      setIsLoading(false)
    }
  }, [channel, landId, projectId])

  useEffect(() => {
    void reload()
  }, [reload])

  const createDirect = useCallback(
    async (peerId: string): Promise<string> => {
      const { data, error: rpcError } = await supabase.rpc('create_chat_conversation', {
        p_channel: channel,
        p_land_id: landId,
        p_project_id: projectId,
        p_kind: 'direct',
        p_member_ids: [peerId],
        p_title: null,
      })
      if (rpcError) {
        throw rpcError
      }
      await reload()
      return data as string
    },
    [channel, landId, projectId, reload],
  )

  const createGroup = useCallback(
    async (memberIds: string[], title: string): Promise<string> => {
      const { data, error: rpcError } = await supabase.rpc('create_chat_conversation', {
        p_channel: channel,
        p_land_id: landId,
        p_project_id: projectId,
        p_kind: 'group',
        p_member_ids: memberIds,
        p_title: title,
      })
      if (rpcError) {
        throw rpcError
      }
      await reload()
      return data as string
    },
    [channel, landId, projectId, reload],
  )

  return {
    conversations,
    isLoading,
    error,
    reload,
    createDirect,
    createGroup,
  }
}
