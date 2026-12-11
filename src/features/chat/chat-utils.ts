import { isAutoReplyBody } from '@/features/chat/autoReply'
import type { ChatMessage } from '@/types'
import type { ChatChannel, Database } from '@/types/database'

export interface ChatContact {
  id: string
  email: string
  full_name: string | null
  role: string
}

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

export function contactLabel(
  contact: Pick<ChatContact, 'full_name' | 'email' | 'role'>,
): string {
  const name = contact.full_name?.trim() || contact.email
  return `${name} · ${contact.role}`
}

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

  // Membership / peer threads always identify the counterpart by name.
  if (message.peer_id || message.conversation_id) {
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

/** True when message belongs to the selected shared or membership thread. */
export function messageMatchesPeerThread(
  message: Pick<ChatMessage, 'peer_id' | 'sender_id' | 'conversation_id'>,
  conversationId: string | null,
): boolean {
  if (conversationId) {
    return message.conversation_id === conversationId
  }

  // Shared legacy thread: no conversation and no peer.
  return message.conversation_id == null && message.peer_id == null
}

export function messageMatchesContext(
  message: Pick<
    ChatMessage,
    'channel' | 'land_id' | 'project_id' | 'peer_id' | 'sender_id' | 'conversation_id'
  >,
  channel: ChatMessage['channel'],
  landId: string | null,
  projectId: string | null = null,
  conversationId: string | null = null,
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

  return messageMatchesPeerThread(message, conversationId)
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

/** Shared channel thread (not a private direct/group conversation). */
export function isSharedThreadMessage(
  message: Pick<ChatMessage, 'conversation_id' | 'peer_id'>,
): boolean {
  return message.conversation_id == null && message.peer_id == null
}

/**
 * lastRead key. Land/executive keep the legacy `channel:land|global` shape.
 * Project chats use `channel:project:<id>` so they do not collide.
 */
export function unreadStorageKey(
  channel: ChatMessage['channel'],
  landId: string | null,
  conversationId: string | null = null,
  projectId: string | null = null,
): string {
  const base = projectId
    ? `sashacrush:chat:lastRead:${channel}:project:${projectId}`
    : `sashacrush:chat:lastRead:${channel}:${landId ?? 'global'}`
  return conversationId ? `${base}:conv:${conversationId}` : base
}

export function readLastReadAt(
  channel: ChatMessage['channel'],
  landId: string | null,
  conversationId: string | null = null,
  projectId: string | null = null,
): string | null {
  return localStorage.getItem(
    unreadStorageKey(channel, landId, conversationId, projectId),
  )
}

export function writeLastReadAt(
  channel: ChatMessage['channel'],
  landId: string | null,
  iso: string,
  conversationId: string | null = null,
  projectId: string | null = null,
): void {
  localStorage.setItem(
    unreadStorageKey(channel, landId, conversationId, projectId),
    iso,
  )
}

export function getUnreadCount(
  channel: ChatMessage['channel'],
  landId: string | null,
  messages: ChatMessage[],
  currentUserId?: string,
  conversationId: string | null = null,
  projectId: string | null = null,
): number {
  const scoped = conversationId
    ? messages.filter((message) => message.conversation_id === conversationId)
    : messages.filter(isSharedThreadMessage)

  return countUnreadMessages(
    scoped,
    currentUserId,
    readLastReadAt(channel, landId, conversationId, projectId),
  )
}
