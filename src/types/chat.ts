import type { ChatChannel } from '@/types/database'

export type { ChatChannel }

/** Chat message row with optional display metadata for the UI. */
export interface ChatMessage {
  id: string
  channel: ChatChannel
  land_id: string | null
  project_id?: string | null
  /** Direct counterpart; null = shared channel thread. */
  peer_id?: string | null
  /** Membership-scoped thread; null = legacy shared/peer rules. */
  conversation_id?: string | null
  sender_id: string
  body: string
  created_at: string
  attachment_path?: string | null
  attachment_mime?: string | null
  attachment_name?: string | null
  attachment_bytes?: number | null
  sender_name?: string
  is_auto_reply?: boolean
  /** Local-only pending send; not persisted. */
  pending?: boolean
}

export type ChatMessageInsert = Pick<
  ChatMessage,
  'channel' | 'land_id' | 'sender_id' | 'body'
> & {
  peer_id?: string | null
  project_id?: string | null
}
