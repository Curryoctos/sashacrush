import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/hooks/useAuth'
import { fetchAdminUserId } from '@/features/chat/fetchAdminUserId'
import {
  filterMessagesByQuery,
  getUnreadCount,
  writeLastReadAt,
} from '@/features/chat/chat-utils'
import { contactLabel, type ChatContact } from '@/features/chat/chat-utils'
import { useChatContacts } from '@/features/chat/useChatContacts'
import {
  conversationLabel,
  useChatConversations,
  type ChatConversationSummary,
} from '@/features/chat/useChatConversations'
import { useChat } from '@/features/chat/useChat'
import { buildPortalCallInvite } from '@/features/chat/callInvite'
import { ChatBubble } from '@/features/chat/components/ChatBubble'
import { ChatCallPanel } from '@/features/chat/components/ChatCallPanel'
import { ChatInput } from '@/features/chat/components/ChatInput'
import { ChatMeetingsPanel } from '@/features/chat/components/ChatMeetingsPanel'
import { UnreadBadge } from '@/features/chat/components/UnreadBadge'
import { formatSupabaseError } from '@/lib/supabase-errors'
import { supabase } from '@/lib/supabase'
import type { ChatMessage } from '@/types'
import type { ChatChannel } from '@/types/database'

interface ChatWindowProps {
  landId: string | null
  channel: ChatChannel
  projectId?: string | null
  /** Optional context label shown above the composer (land title / project name). */
  contextLabel?: string | null
}

type PickerMode = 'browse' | 'direct' | 'group' | 'thread'

export function ChatWindow({
  landId,
  channel,
  projectId = null,
  contextLabel = null,
}: ChatWindowProps) {
  const { user } = useAuth()
  const [pickerMode, setPickerMode] = useState<PickerMode>('browse')
  const [activeConversation, setActiveConversation] =
    useState<ChatConversationSummary | null>(null)
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([])
  const [groupTitle, setGroupTitle] = useState('')
  const [composeError, setComposeError] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)

  const conversationId =
    pickerMode === 'thread' ? activeConversation?.id ?? null : null
  const viewingShared = pickerMode === 'thread' && !activeConversation

  const { messages, sendMessage, isLoading, error, isSending } = useChat(
    landId,
    channel,
    projectId,
    conversationId,
  )

  const {
    conversations,
    isLoading: conversationsLoading,
    error: conversationsError,
    createDirect,
    createGroup,
  } = useChatConversations(channel, landId, projectId)

  const {
    contacts,
    isLoading: contactsLoading,
    error: contactsError,
    query: contactQuery,
    setQuery: setContactQuery,
  } = useChatContacts(channel, landId, projectId)

  const browseUnreadQuery = useQuery({
    queryKey: [
      'chat-browse-unread',
      channel,
      landId,
      projectId,
      conversations.map((c) => c.id).join(','),
    ],
    enabled: pickerMode === 'browse' && Boolean(user?.id),
    queryFn: async (): Promise<ChatMessage[]> => {
      let query = supabase
        .from('chat_messages')
        .select(
          'id, channel, land_id, project_id, sender_id, body, created_at, conversation_id, peer_id',
        )
        .eq('channel', channel)
        .order('created_at', { ascending: true })
        .limit(300)

      if (projectId) {
        query = query.eq('project_id', projectId)
      } else if (channel === 'executive_channel' && !landId) {
        query = query.is('land_id', null).is('project_id', null)
      } else if (landId) {
        query = query.eq('land_id', landId)
      }

      const { data, error: queryError } = await query
      if (queryError) return []
      return (data ?? []) as ChatMessage[]
    },
    refetchInterval: 10_000,
  })

  const sharedUnread = getUnreadCount(
    channel,
    landId,
    browseUnreadQuery.data ?? [],
    user?.id,
    null,
    projectId,
  )

  const conversationUnread = useMemo(() => {
    const rows = browseUnreadQuery.data ?? []
    const map = new Map<string, number>()
    for (const conv of conversations) {
      map.set(
        conv.id,
        getUnreadCount(channel, landId, rows, user?.id, conv.id, projectId),
      )
    }
    return map
  }, [
    browseUnreadQuery.data,
    conversations,
    channel,
    landId,
    projectId,
    user?.id,
  ])

  const [adminUserId, setAdminUserId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [hasNewBelow, setHasNewBelow] = useState(false)
  const [activeCallRoom, setActiveCallRoom] = useState<string | null>(null)
  const [activeCallTitle, setActiveCallTitle] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const isAtBottomRef = useRef(true)

  const visibleMessages = useMemo(
    () => filterMessagesByQuery(messages, searchQuery),
    [messages, searchQuery],
  )

  const inThread = pickerMode === 'thread'
  const composing = pickerMode === 'direct' || pickerMode === 'group'

  const threadTitle = useMemo(() => {
    if (viewingShared) {
      return channel === 'executive_channel'
        ? 'Shared executive thread'
        : projectId
          ? 'Shared project thread'
          : 'Shared land thread'
    }
    if (activeConversation) {
      return conversationLabel(activeConversation)
    }
    return 'Conversations'
  }, [viewingShared, channel, projectId, activeConversation])

  useEffect(() => {
    void fetchAdminUserId().then(setAdminUserId)
  }, [])

  // Deep links / deal open should land in the shared thread, not the picker.
  useEffect(() => {
    setPickerMode('thread')
    setActiveConversation(null)
    setSelectedContactIds([])
    setGroupTitle('')
    setComposeError(null)
    setContactQuery('')
    setSearchQuery('')
    setActiveCallRoom(null)
    setActiveCallTitle(null)
  }, [channel, landId, projectId, setContactQuery])

  const defaultRoomKey =
    conversationId ?? `${channel}-${projectId ?? landId ?? 'shared'}`

  const joinCall = useCallback((roomKey: string, title?: string) => {
    setActiveCallRoom(roomKey)
    setActiveCallTitle(title ?? threadTitle)
  }, [threadTitle])

  const announceCall = useCallback(
    (roomKey: string) => {
      void sendMessage(buildPortalCallInvite(roomKey, threadTitle))
    },
    [sendMessage, threadTitle],
  )

  const markRead = useCallback(
    (iso: string) => {
      // Only the active scope — reading a DM must not clear shared unread.
      writeLastReadAt(channel, landId, iso, conversationId, projectId)
    },
    [channel, landId, projectId, conversationId],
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
    if (!inThread || searchQuery.trim()) {
      return
    }
    if (isAtBottomRef.current) {
      scrollToBottom('auto')
    } else if (messages.length > 0) {
      setHasNewBelow(true)
    }
  }, [messages, scrollToBottom, searchQuery, inThread])

  useEffect(() => {
    const latest = messages.at(-1)
    if (latest && isAtBottomRef.current && inThread) {
      markRead(latest.created_at)
    }
  }, [messages, markRead, inThread])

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
    setActiveConversation(null)
    setPickerMode('thread')
  }

  const openConversation = (conv: ChatConversationSummary) => {
    setActiveConversation(conv)
    setPickerMode('thread')
  }

  const backToBrowse = () => {
    setActiveConversation(null)
    setSelectedContactIds([])
    setGroupTitle('')
    setComposeError(null)
    setPickerMode('browse')
  }

  const toggleContact = (contactId: string) => {
    setSelectedContactIds((current) =>
      current.includes(contactId)
        ? current.filter((id) => id !== contactId)
        : [...current, contactId],
    )
  }

  const startDirect = async (contact: ChatContact) => {
    setComposeError(null)
    setIsCreating(true)
    try {
      const id = await createDirect(contact.id)
      setActiveConversation({
        id,
        channel,
        land_id: landId,
        project_id: projectId,
        kind: 'direct',
        title: null,
        created_at: new Date().toISOString(),
        member_count: 2,
        member_names: contactLabel(contact),
      })
      setPickerMode('thread')
    } catch (err) {
      setComposeError(formatSupabaseError(err as Error))
    } finally {
      setIsCreating(false)
    }
  }

  const startGroup = async () => {
    setComposeError(null)
    if (selectedContactIds.length < 1) {
      setComposeError('Select at least one participant.')
      return
    }
    if (!groupTitle.trim()) {
      setComposeError('Enter a group title.')
      return
    }
    setIsCreating(true)
    try {
      const id = await createGroup(selectedContactIds, groupTitle.trim())
      const names = contacts
        .filter((c) => selectedContactIds.includes(c.id))
        .map((c) => c.full_name?.trim() || c.email)
        .join(', ')
      setActiveConversation({
        id,
        channel,
        land_id: landId,
        project_id: projectId,
        kind: 'group',
        title: groupTitle.trim(),
        created_at: new Date().toISOString(),
        member_count: selectedContactIds.length + 1,
        member_names: names,
      })
      setSelectedContactIds([])
      setGroupTitle('')
      setPickerMode('thread')
    } catch (err) {
      setComposeError(formatSupabaseError(err as Error))
    } finally {
      setIsCreating(false)
    }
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
              {viewingShared
                ? 'Visible to authorised channel members'
                : activeConversation?.kind === 'group'
                  ? `Group · ${activeConversation.member_count} participants`
                  : activeConversation
                    ? 'Private conversation — explicit members only'
                    : 'Individual and group threads you belong to'}
            </p>
          </div>
          {inThread && (
            <button
              type="button"
              className="text-[13px] font-medium text-ink hover:text-neutral-700"
              onClick={backToBrowse}
            >
              All conversations
            </button>
          )}
        </div>

        {pickerMode === 'browse' && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setComposeError(null)
                  setPickerMode('direct')
                }}
              >
                New message
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setComposeError(null)
                  setSelectedContactIds([])
                  setGroupTitle('')
                  setPickerMode('group')
                }}
              >
                New group
              </Button>
            </div>

            {(conversationsError || contactsError) && (
              <p className="ui-alert-danger" role="alert">
                {conversationsError || contactsError}
              </p>
            )}

            <div className="max-h-56 overflow-y-auto rounded-md border border-border">
              <button
                type="button"
                onClick={openShared}
                className="flex w-full items-start justify-between gap-2 border-b border-border px-3 py-2.5 text-left hover:bg-surface"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium text-ink">Shared thread</span>
                  <span className="text-[12px] text-muted">
                    Channel-wide messages
                  </span>
                </span>
                <UnreadBadge count={sharedUnread} />
              </button>

              {conversationsLoading && (
                <p className="px-3 py-3 text-sm text-muted">Loading conversations…</p>
              )}

              {!conversationsLoading && conversations.length === 0 && (
                <p className="px-3 py-3 text-sm text-muted">
                  No private conversations yet. Start one with New message or New group.
                </p>
              )}

              {conversations.map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => openConversation(conv)}
                  className="flex w-full items-start justify-between gap-2 border-b border-border px-3 py-2.5 text-left last:border-b-0 hover:bg-surface"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-medium text-ink">
                      {conversationLabel(conv)}
                    </span>
                    <span className="text-[12px] text-muted">
                      {conv.kind === 'group' ? 'Group' : 'Direct'}
                      {conv.member_names ? ` · ${conv.member_names}` : ''}
                    </span>
                  </span>
                  <UnreadBadge count={conversationUnread.get(conv.id) ?? 0} />
                </button>
              ))}
            </div>
          </div>
        )}

        {composing && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-ink">
                {pickerMode === 'group' ? 'Create group' : 'Message someone'}
              </p>
              <button
                type="button"
                className="text-[13px] font-medium text-ink hover:text-neutral-700"
                onClick={backToBrowse}
              >
                Cancel
              </button>
            </div>

            {pickerMode === 'group' && (
              <label className="block space-y-1.5">
                <span className="ui-label">Group title</span>
                <input
                  className="ui-input"
                  value={groupTitle}
                  onChange={(event) => setGroupTitle(event.target.value)}
                  placeholder="e.g. Deal review team"
                  aria-label="Group title"
                />
              </label>
            )}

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

            {(composeError || contactsError) && (
              <p className="ui-alert-danger" role="alert">
                {composeError || contactsError}
              </p>
            )}

            <div className="max-h-48 overflow-y-auto rounded-md border border-border">
              {contactsLoading && (
                <p className="px-3 py-3 text-sm text-muted">Loading contacts…</p>
              )}

              {!contactsLoading && contacts.length === 0 && (
                <p className="px-3 py-3 text-sm text-muted">
                  No eligible contacts for this conversation.
                </p>
              )}

              {contacts.map((contact) => {
                const selected = selectedContactIds.includes(contact.id)
                if (pickerMode === 'direct') {
                  return (
                    <button
                      key={contact.id}
                      type="button"
                      disabled={isCreating}
                      onClick={() => void startDirect(contact)}
                      className="flex w-full flex-col border-b border-border px-3 py-2.5 text-left last:border-b-0 hover:bg-surface disabled:opacity-60"
                    >
                      <span className="text-sm font-medium text-ink">
                        {contact.full_name?.trim() || contact.email}
                      </span>
                      <span className="text-[12px] text-muted">
                        {contact.role}
                        {contact.full_name?.trim() ? ` · ${contact.email}` : ''}
                      </span>
                    </button>
                  )
                }

                return (
                  <label
                    key={contact.id}
                    className="flex cursor-pointer items-start gap-3 border-b border-border px-3 py-2.5 last:border-b-0 hover:bg-surface"
                  >
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={selected}
                      onChange={() => toggleContact(contact.id)}
                    />
                    <span className="flex flex-col">
                      <span className="text-sm font-medium text-ink">
                        {contact.full_name?.trim() || contact.email}
                      </span>
                      <span className="text-[12px] text-muted">
                        {contact.role}
                        {contact.full_name?.trim() ? ` · ${contact.email}` : ''}
                      </span>
                    </span>
                  </label>
                )
              })}
            </div>

            {pickerMode === 'group' && (
              <Button
                variant="primary"
                size="sm"
                disabled={isCreating}
                onClick={() => void startGroup()}
              >
                {isCreating ? 'Creating…' : 'Create group'}
              </Button>
            )}
          </div>
        )}

        {inThread && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <label className="block min-w-[12rem] flex-1 space-y-1.5">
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
            </div>
            <ChatMeetingsPanel
              channel={channel}
              landId={landId}
              projectId={projectId}
              conversationId={conversationId}
              onJoin={joinCall}
            />
            <ChatCallPanel
              roomKey={defaultRoomKey}
              title={activeCallTitle ?? threadTitle}
              activeRoomKey={activeCallRoom}
              onCallStarted={announceCall}
              onCallEnded={() => {
                setActiveCallRoom(null)
                setActiveCallTitle(null)
              }}
            />
          </div>
        )}
      </div>

      {!inThread ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <p className="max-w-sm text-center text-sm text-muted">
            Open a conversation you belong to, start a private message, create a
            group from eligible contacts, or use the shared channel thread.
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
                  onJoinCall={(roomKey) => joinCall(roomKey)}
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

          <ChatInput onSend={sendMessage} disabled={isSending} />
        </>
      )}
    </div>
  )
}
