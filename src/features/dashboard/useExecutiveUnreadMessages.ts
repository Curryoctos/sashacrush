import { useQuery } from '@tanstack/react-query'
import {
  getUnreadCount,
  isSharedThreadMessage,
} from '@/features/chat/chat-utils'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import type { ChatMessage } from '@/types'

/** Nav badge: unread shared executive-channel messages. */
export function useExecutiveUnreadMessages() {
  const { user } = useAuth()

  const query = useQuery({
    queryKey: ['executive-unread-messages', user?.id],
    enabled:
      Boolean(user?.id) &&
      (user?.role === 'executive' || user?.role === 'admin'),
    queryFn: async (): Promise<number> => {
      if (!user?.id) return 0

      const { data: messages } = await supabase
        .from('chat_messages')
        .select(
          'id, channel, land_id, sender_id, body, created_at, conversation_id, peer_id',
        )
        .eq('channel', 'executive_channel')
        .is('land_id', null)
        .order('created_at', { ascending: true })
        .limit(200)

      const shared = ((messages ?? []) as ChatMessage[]).filter(
        isSharedThreadMessage,
      )

      return getUnreadCount('executive_channel', null, shared, user.id)
    },
    refetchInterval: 30_000,
  })

  return query.data ?? 0
}
