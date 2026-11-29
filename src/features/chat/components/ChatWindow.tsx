import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { fetchAdminUserId } from '@/features/chat/fetchAdminUserId'
import {
  filterMessagesByQuery,
  writeLastReadAt,
} from '@/features/chat/chat-utils'
import {
  contactLabel,
  useChatContacts,
  type ChatContact,
} from '@/features/chat/useChatContacts'
import { useChat } from '@/features/chat/useChat'
import { ChatBubble } from '@/features/chat/components/ChatBubble'
import { ChatInput } from '@/features/chat/components/ChatInput'
import type { ChatChannel } from '@/types/database'

interface ChatWindowProps {
  landId: string | null
  channel: ChatChannel
  projectId?: string | null
  /** Optional context label shown above the composer (land title / project name). */
  contextLabel?: string | null
}

type ThreadMode = 'shared' | 'direct'

export function ChatWindow({
  landId,
  channel,
  projectId = null,
  contextLabel = null,
}: ChatWindowProps) {
  const { user } = useAuth()
  const [peer, setPeer] = useState<ChatContact | null>(null)
  const [threadMode, setThreadMode] = useState<ThreadMode>('direct')
  const peerId = threadMode === 'direct' ? peer?.id ?? null : null

  const { messages, sendMessage, isLoading, error, isSending } = useChat(
    landId,
    channel,
    projectId,
    peerId,
  )
  const {
    contacts,
    isLoading: contactsLoading,
    error: contactsError,
    query: contactQuery,
    setQuery: setContactQuery,
  } = useChatContacts(channel, landId, projectId)

  const [adminUserId, setAdminUserId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [hasNewBelow, setHasNewBelow] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const isAtBottomRef = useRef(true)

  const visibleMessages = useMemo(
    () => filterMessagesByQuery(messages, searchQuery),
    [messages, searchQuery],
  )

  const awaitingPeer = threadMode === 'direct' && !peer

  const threadTitle = useMemo(() => {
    if (threadMode === 'shared') {
      return channel === 'executive_channel'
        ? 'Shared executive thread'
        : projectId
          ? 'Shared project thread'
          : 'Shared land thread'
    }
    if (peer) {
      return contactLabel(peer)
    }
    return 'Select a contact'
  }, [threadMode, channel, projectId, peer])

  useEffect(() => {
    void fetchAdminUserId().then(setAdminUserId)
  }, [])

  // Reset peer when context changes
  useEffect(() => {
    setPeer(null)
    setThreadMode('direct')
    setContactQuery('')
    setSearchQuery('')
  }, [channel, landId, projectId, setContactQuery])

  const markRead = useCallback(
    (iso: string) => {
      writeLastReadAt(channel, landId, iso)
      if (peerId) {
        writeLastReadAt(channel, landId, iso, peerId)
      }
    },
    [channel, landId, peerId],
  )

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      bottomRef.current?.scrollIntoView({ behavior })
      setHasNewBelow(false)
      isAtBottomRef.current = true

      const latest = messages.at(-1)
      if (latest) {
        markRead(latest.created_at)
      }
    },
    [markRead, messages],
  )

  useEffect(() => {
    if (awaitingPeer || searchQuery.trim()) {
      return
    }
    if (isAtBottomRef.current) {
      scrollToBottom('auto')
    } else if (messages.length > 0) {
      setHasNewBelow(true)
    }
  }, [messages, scrollToBottom, searchQuery, awaitingPeer])

  useEffect(() => {
    const latest = messages.at(-1)
    if (latest && isAtBottomRef.current && !awaitingPeer) {
      markRead(latest.created_at)
    }
  }, [messages, markRead, awaitingPeer])

  const handleScroll = () => {
    const element = listRef.current
    if (!element) {
      return
    }

    const distanceFromBottom =
      element.scrollHeight - element.scrollTop - element.clientHeight
    isAtBottomRef.current = distanceFromBottom < 48

    if (isAtBottomRef.current) {
      setHasNewBelow(false)
      const latest = messages.at(-1)
      if (latest) {
        markRead(latest.created_at)
      }
    }
  }

  const openShared = () => {
    setPeer(null)
    setThreadMode('shared')
  }

  const openDirect = (contact: ChatContact) => {
    setPeer(contact)
    setThreadMode('direct')
  }

  const clearDirect = () => {
    setPeer(null)
    setThreadMode('direct')
  }

  return (
    <div className="ui-panel flex h-[min(70vh,720px)] flex-col overflow-hidden">
      <div className="space-y-3 border-b border-border px-4 py-3">
        {(contextLabel || channel === 'executive_channel' || projectId) && (
          <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
            {contextLabel
              ?? (projectId
                ? 'Project staff'
                : channel === 'executive_channel'
                  ? 'Executive channel'
                  : 'Land deal')}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-ink">{threadTitle}</p>
            <p className="text-[12px] text-muted">
              {threadMode === 'shared'
                ? 'Visible to authorised channel members'
                : peer
                  ? 'Private conversation — only you and this person'
                  : 'Choose who to message'}
            </p>
          </div>
          {threadMode === 'direct' && peer && (
            <button
              type="button"
              className="text-[13px] font-medium text-ink hover:text-neutral-700"
              onClick={clearDirect}
            >
              Change contact
            </button>
          )}
          {threadMode === 'shared' && (
            <button
              type="button"
              className="text-[13px] font-medium text-ink hover:text-neutral-700"
              onClick={clearDirect}
            >
              Message someone
            </button>
          )}
        </div>

        {awaitingPeer && (
          <div className="space-y-2">
            <label className="block space-y-1.5">
              <span className="ui-label">Find a contact</span>
              <input
                className="ui-input"
                type="search"
                value={contactQuery}
                onChange={(event) => setContactQuery(event.target.value)}
                placeholder="Search by name, email, or role…"
                aria-label="Search contacts"
              />
            </label>

            {contactsError && (
              <p className="ui-alert-danger" role="alert">
                {contactsError}
              </p>
            )}

            <div className="max-h-48 overflow-y-auto rounded-md border border-border">
              <button
                type="button"
                onClick={openShared}
                className="flex w-full items-start gap-2 border-b border-border px-3 py-2.5 text-left hover:bg-surface"
              >
                <span className="text-sm font-medium text-ink">Shared thread</span>
                <span className="text-[12px] text-muted">
                  Channel-wide messages
                </span>
              </button>

              {contactsLoading && (
                <p className="px-3 py-3 text-sm text-muted">Loading contacts…</p>
              )}

              {!contactsLoading && contacts.length === 0 && (
                <p className="px-3 py-3 text-sm text-muted">
                  No eligible contacts for this conversation.
                </p>
              )}

              {contacts.map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  onClick={() => openDirect(contact)}
                  className="flex w-full flex-col border-b border-border px-3 py-2.5 text-left last:border-b-0 hover:bg-surface"
                >
                  <span className="text-sm font-medium text-ink">
                    {contact.full_name?.trim() || contact.email}
                  </span>
                  <span className="text-[12px] text-muted">
                    {contact.role}
                    {contact.full_name?.trim() ? ` · ${contact.email}` : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {!awaitingPeer && (
          <label className="block space-y-1.5">
            <span className="ui-label">Search history</span>
            <input
              className="ui-input"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Filter by message or sender…"
              aria-label="Search message history"
            />
          </label>
        )}
      </div>

      {awaitingPeer ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <p className="max-w-sm text-center text-sm text-muted">
            Select a contact to start a private conversation, or open the shared
            thread for channel-wide messages.
          </p>
        </div>
      ) : (
        <>
          <div
            ref={listRef}
            onScroll={handleScroll}
            className="flex-1 space-y-4 overflow-y-auto p-4"
          >
            {isLoading && (
              <div className="space-y-3">
                {[0, 1, 2].map((item) => (
                  <div key={item} className="ui-skeleton h-16" />
                ))}
              </div>
            )}

            {!isLoading && error && (
              <p className="ui-alert-danger" role="alert">
                {error}
              </p>
            )}

            {!isLoading && !error && messages.length === 0 && (
              <p className="py-12 text-center text-sm text-muted">
                No messages yet. Start the conversation.
              </p>
            )}

            {!isLoading &&
              !error &&
              messages.length > 0 &&
              visibleMessages.length === 0 && (
                <p className="py-12 text-center text-sm text-muted">
                  No messages match “{searchQuery.trim()}”.
                </p>
              )}

            {!isLoading &&
              visibleMessages.map((message) => (
                <ChatBubble
                  key={message.id}
                  message={message}
                  isOwn={message.sender_id === user?.id}
                  currentUserId={user?.id}
                  adminUserId={adminUserId}
                />
              ))}

            <div ref={bottomRef} />
          </div>

          {hasNewBelow && !searchQuery.trim() && (
            <div className="border-t border-border bg-surface px-4 py-2 text-center">
              <button
                type="button"
                onClick={() => scrollToBottom()}
                className="text-[13px] font-medium text-ink hover:text-neutral-700"
              >
                New message ↓
              </button>
            </div>
          )}

          <ChatInput onSend={sendMessage} disabled={isSending || Boolean(error)} />
        </>
      )}
    </div>
  )
}
