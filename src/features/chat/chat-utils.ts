import { isAutoReplyBody } from '@/features/chat/autoReply'
import type { ChatMessage } from '@/types'
import type { Database } from '@/types/database'

type UserProfile = Pick<
  Database['public']['Tables']['users']['Row'],
  'id' | 'full_name' | 'email'
>

const ADMIN_DISPLAY_NAME = 'SashaCrush'

export function resolveSenderLabel(
  message: ChatMessage,
  currentUserId: string | undefined,
  adminUserId: string | null,
  profiles: Map<string, UserProfile>,
): string {
  if (message.sender_id === currentUserId) {
    return 'You'
  }

  if (message.is_auto_reply || isAutoReplyBody(message.body)) {
    return 'Automated reply'
  }

  // Direct threads always identify the counterpart by name.
  if (message.peer_id) {
    const profile = profiles.get(message.sender_id)
    return profile?.full_name ?? profile?.email ?? 'Team member'
  }

  if (message.sender_id === adminUserId) {
    return ADMIN_DISPLAY_NAME
  }

  const profile = profiles.get(message.sender_id)
  return profile?.full_name ?? profile?.email ?? 'Team member'
}

export function formatMessageTime(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso))
}

/** True when message belongs to the selected shared or 1:1 thread. */
export function messageMatchesPeerThread(
  message: Pick<ChatMessage, 'peer_id' | 'sender_id'>,
  peerId: string | null,
  currentUserId: string | undefined,
): boolean {
  if (!peerId) {
    return message.peer_id == null
  }

  if (!currentUserId) {
    return false
  }

  return (
    (message.sender_id === currentUserId && message.peer_id === peerId) ||
    (message.sender_id === peerId && message.peer_id === currentUserId)
  )
}

export function messageMatchesContext(
  message: Pick<ChatMessage, 'channel' | 'land_id' | 'project_id' | 'peer_id' | 'sender_id'>,
  channel: ChatMessage['channel'],
  landId: string | null,
  projectId: string | null = null,
  peerId: string | null = null,
  currentUserId?: string,
): boolean {
  if (message.channel !== channel) {
    return false
  }

  if (projectId) {
    if (message.project_id !== projectId) {
      return false
    }
  } else if (channel === 'executive_channel' && !landId) {
    if (message.land_id != null || message.project_id) {
      return false
    }
  } else if (message.land_id !== landId) {
    return false
  }

  return messageMatchesPeerThread(message, peerId, currentUserId)
}

/** Case-insensitive body search for retained chat history (C-21). */
export function filterMessagesByQuery(
  messages: ChatMessage[],
  query: string,
): ChatMessage[] {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return messages
  }
  return messages.filter((message) => {
    const body = message.body.toLowerCase()
    const sender = (message.sender_name ?? '').toLowerCase()
    const attachment = (message.attachment_name ?? '').toLowerCase()
    return (
      body.includes(needle) ||
      sender.includes(needle) ||
      attachment.includes(needle)
    )
  })
}

export function countUnreadMessages(
  messages: ChatMessage[],
  currentUserId: string | undefined,
  lastReadAt: string | null,
): number {
  if (!currentUserId) {
    return 0
  }

  const lastReadTime = lastReadAt ? new Date(lastReadAt).getTime() : 0

  return messages.filter(
    (message) =>
      message.sender_id !== currentUserId &&
      new Date(message.created_at).getTime() > lastReadTime,
  ).length
}

export function unreadStorageKey(
  channel: ChatMessage['channel'],
  landId: string | null,
  peerId: string | null = null,
): string {
  const base = `sashacrush:chat:lastRead:${channel}:${landId ?? 'global'}`
  return peerId ? `${base}:peer:${peerId}` : base
}

export function readLastReadAt(
  channel: ChatMessage['channel'],
  landId: string | null,
  peerId: string | null = null,
): string | null {
  return localStorage.getItem(unreadStorageKey(channel, landId, peerId))
}

export function writeLastReadAt(
  channel: ChatMessage['channel'],
  landId: string | null,
  iso: string,
  peerId: string | null = null,
): void {
  localStorage.setItem(unreadStorageKey(channel, landId, peerId), iso)
}

export function getUnreadCount(
  channel: ChatMessage['channel'],
  landId: string | null,
  messages: ChatMessage[],
  currentUserId?: string,
  peerId: string | null = null,
): number {
  return countUnreadMessages(
    messages,
    currentUserId,
    readLastReadAt(channel, landId, peerId),
  )
}
