import { useQuery } from '@tanstack/react-query'
import {
  countUnreadMessages,
  readLastReadAt,
} from '@/features/chat/chat-utils'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import type { ChatMessage } from '@/types'

/** Nav badge: unread seller-channel messages across the agent's active deals. */
export function useAgentUnreadMessages() {
  const { user } = useAuth()

  const query = useQuery({
    queryKey: ['agent-unread-messages', user?.id],
    enabled: Boolean(user?.id) && user?.role === 'agent',
    queryFn: async (): Promise<number> => {
      if (!user?.id) return 0

      const { data: lands } = await supabase
        .from('land_records')
        .select('id')
        .eq('status', 'active')

      const landIds = (lands ?? []).map((row) => row.id)
      if (landIds.length === 0) return 0

      const { data: messages } = await supabase
        .from('chat_messages')
        .select('id, channel, land_id, sender_id, body, created_at')
        .eq('channel', 'seller_channel')
        .in('land_id', landIds)
        .order('created_at', { ascending: true })
        .limit(500)

      let unread = 0
      for (const landId of landIds) {
        const landMessages = ((messages ?? []) as ChatMessage[]).filter(
          (message) => message.land_id === landId,
        )
        unread += countUnreadMessages(
          landMessages,
          user.id,
          readLastReadAt('seller_channel', landId),
        )
      }
      return unread
    },
    refetchInterval: 30_000,
  })

  return query.data ?? 0
}
