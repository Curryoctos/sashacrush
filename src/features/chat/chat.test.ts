import { beforeEach, describe, expect, it } from 'vitest'
import { getAutoReply, shouldAutoReply } from '@/features/chat/autoReply'
import {
  buildPortalCallInvite,
  parsePortalCallRoomKey,
} from '@/features/chat/callInvite'
import {
  contactLabel,
  countUnreadMessages,
  filterMessagesByQuery,
  getUnreadCount,
  isSharedThreadMessage,
  messageMatchesContext,
  messageMatchesPeerThread,
  readLastReadAt,
  resolveSenderLabel,
  unreadStorageKey,
  writeLastReadAt,
} from '@/features/chat/chat-utils'
import { conversationLabel } from '@/features/chat/useChatConversations'
import { projectLibraryPath } from '@/features/projects/projectFolders'
import type { ChatMessage } from '@/types'

function msg(
  overrides: Partial<ChatMessage> & Pick<ChatMessage, 'id' | 'sender_id' | 'body'>,
): ChatMessage {
  return {
    channel: 'seller_channel',
    land_id: 'land-1',
    project_id: null,
    peer_id: null,
    conversation_id: null,
    created_at: '2026-07-01T10:00:00.000Z',
    ...overrides,
  }
}

describe('getAutoReply', () => {
  it('returns payment response for payment keywords', () => {
    expect(getAutoReply('When is my payment due?')).toContain('payment')
  })

  it('returns receipt response for receipt keywords', () => {
    expect(getAutoReply('I need my receipt please')).toContain('Receipts section')
  })

  it('returns document response for document keywords', () => {
    expect(getAutoReply('Please send the contract to sign')).toContain('Documents section')
  })

  it('returns land response for land keywords', () => {
    expect(getAutoReply('Tell me about the Mubende property')).toContain('property')
  })

  it('returns greeting response for hello keywords', () => {
    expect(getAutoReply('Hello there')).toContain('Welcome to SashaCrush')
  })

  it('returns null for unrecognised message', () => {
    expect(getAutoReply('What is the weather today?')).toBeNull()
  })

  it('is case-insensitive', () => {
    expect(getAutoReply('PAYMENT status')).toContain('payment')
    expect(getAutoReply('Hi!')).toContain('Welcome to SashaCrush')
  })
})

describe('shouldAutoReply', () => {
  it('does not fire for executive conversations', () => {
    expect(shouldAutoReply('executive_channel')).toBe(false)
  })

  it('fires only for land-owner conversations', () => {
    expect(shouldAutoReply('seller_channel')).toBe(true)
  })
})

describe('countUnreadMessages', () => {
  const messages: ChatMessage[] = [
    msg({
      id: '1',
      sender_id: 'admin-1',
      body: 'Hello',
    }),
  ]

  it('counts messages from others when lastReadAt is null', () => {
    expect(countUnreadMessages(messages, 'seller-1', null)).toBe(1)
  })

  it('ignores own messages and already-read timestamps', () => {
    expect(
      countUnreadMessages(messages, 'admin-1', null),
    ).toBe(0)
    expect(
      countUnreadMessages(
        messages,
        'seller-1',
        '2026-07-01T10:00:00.000Z',
      ),
    ).toBe(0)
  })

  it('returns 0 without a current user', () => {
    expect(countUnreadMessages(messages, undefined, null)).toBe(0)
  })
})

describe('filterMessagesByQuery', () => {
  const messages: ChatMessage[] = [
    msg({
      id: '1',
      channel: 'executive_channel',
      land_id: null,
      sender_id: 'admin-1',
      body: 'Mubende survey timing',
      sender_name: 'Admin',
    }),
    msg({
      id: '2',
      channel: 'executive_channel',
      land_id: null,
      sender_id: 'exec-1',
      body: 'Approved for next week',
      sender_name: 'Steve',
    }),
    msg({
      id: '3',
      channel: 'executive_channel',
      land_id: null,
      sender_id: 'admin-1',
      body: '',
      sender_name: 'Admin',
      attachment_name: 'survey.pdf',
    }),
  ]

  it('returns all messages when query is empty', () => {
    expect(filterMessagesByQuery(messages, '  ')).toHaveLength(3)
  })

  it('filters by body, sender, or attachment name', () => {
    expect(filterMessagesByQuery(messages, 'mubende')).toHaveLength(1)
    expect(filterMessagesByQuery(messages, 'steve')).toHaveLength(1)
    expect(filterMessagesByQuery(messages, 'survey.pdf')).toHaveLength(1)
  })
})

describe('messageMatchesPeerThread', () => {
  it('keeps shared messages only when conversation is null', () => {
    expect(
      messageMatchesPeerThread(
        { peer_id: null, conversation_id: null, sender_id: 'a' },
        null,
      ),
    ).toBe(true)
    expect(
      messageMatchesPeerThread(
        { peer_id: null, conversation_id: 'conv-1', sender_id: 'a' },
        null,
      ),
    ).toBe(false)
  })

  it('matches membership-scoped conversation ids', () => {
    expect(
      messageMatchesPeerThread(
        { peer_id: null, conversation_id: 'conv-1', sender_id: 'admin-1' },
        'conv-1',
      ),
    ).toBe(true)
    expect(
      messageMatchesPeerThread(
        { peer_id: null, conversation_id: 'conv-2', sender_id: 'admin-1' },
        'conv-1',
      ),
    ).toBe(false)
  })
})

describe('messageMatchesContext', () => {
  const base: ChatMessage = msg({
    id: '1',
    conversation_id: 'conv-1',
    sender_id: 'admin-1',
    body: 'hi',
  })

  it('scopes land threads to the selected conversation', () => {
    expect(
      messageMatchesContext(base, 'seller_channel', 'land-1', null, 'conv-1'),
    ).toBe(true)
    expect(
      messageMatchesContext(base, 'seller_channel', 'land-1', null, null),
    ).toBe(false)
  })

  it('scopes project threads without leaking across conversations', () => {
    const projectMsg = {
      ...base,
      land_id: null,
      project_id: 'proj-1',
      conversation_id: 'conv-2',
    }
    expect(
      messageMatchesContext(
        projectMsg,
        'seller_channel',
        null,
        'proj-1',
        'conv-2',
      ),
    ).toBe(true)
    expect(
      messageMatchesContext(
        projectMsg,
        'seller_channel',
        null,
        'proj-1',
        'conv-9',
      ),
    ).toBe(false)
  })

  it('keeps executive shared messages land/project free', () => {
    const executive = msg({
      id: 'e1',
      channel: 'executive_channel',
      land_id: null,
      project_id: null,
      sender_id: 'admin-1',
      body: 'board update',
    })
    expect(
      messageMatchesContext(
        executive,
        'executive_channel',
        null,
        null,
        null,
      ),
    ).toBe(true)
    expect(
      messageMatchesContext(
        { ...executive, land_id: 'land-1' },
        'executive_channel',
        null,
        null,
        null,
      ),
    ).toBe(false)
  })
})

describe('contactLabel / conversationLabel / resolveSenderLabel', () => {
  it('includes role for identification', () => {
    expect(
      contactLabel({
        full_name: 'Ada Agent',
        email: 'ada@example.com',
        role: 'agent',
      }),
    ).toBe('Ada Agent · agent')
  })

  it('labels groups and directs', () => {
    expect(
      conversationLabel({
        id: 'c1',
        channel: 'seller_channel',
        land_id: 'land-1',
        project_id: null,
        kind: 'group',
        title: 'Deal review',
        created_at: '2026-07-01T10:00:00.000Z',
        member_count: 3,
        member_names: 'A, B',
      }),
    ).toBe('Deal review')
    expect(
      conversationLabel({
        id: 'c2',
        channel: 'seller_channel',
        land_id: 'land-1',
        project_id: null,
        kind: 'direct',
        title: null,
        created_at: '2026-07-01T10:00:00.000Z',
        member_count: 2,
        member_names: 'Ada Agent',
      }),
    ).toBe('Ada Agent')
  })

  it('resolves seller-facing shared admin label', () => {
    expect(
      resolveSenderLabel(
        msg({ id: '1', sender_id: 'admin-1', body: 'hi' }),
        'seller-1',
        'admin-1',
        new Map(),
      ),
    ).toBe('SashaCrush')
  })
})

describe('unread storage and scoping', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('keeps legacy land keys and isolates project keys', () => {
    expect(unreadStorageKey('seller_channel', 'land-1')).toBe(
      'sashacrush:chat:lastRead:seller_channel:land-1',
    )
    expect(unreadStorageKey('seller_channel', null, null, 'proj-1')).toBe(
      'sashacrush:chat:lastRead:seller_channel:project:proj-1',
    )
    expect(
      unreadStorageKey('seller_channel', 'land-1', 'conv-9'),
    ).toBe('sashacrush:chat:lastRead:seller_channel:land-1:conv:conv-9')
  })

  it('does not clear shared unread when a DM is marked read', () => {
    writeLastReadAt(
      'seller_channel',
      'land-1',
      '2026-07-01T09:00:00.000Z',
    )
    writeLastReadAt(
      'seller_channel',
      'land-1',
      '2026-07-01T12:00:00.000Z',
      'conv-1',
    )

    expect(readLastReadAt('seller_channel', 'land-1')).toBe(
      '2026-07-01T09:00:00.000Z',
    )
    expect(readLastReadAt('seller_channel', 'land-1', 'conv-1')).toBe(
      '2026-07-01T12:00:00.000Z',
    )
  })

  it('does not collide project unread with null-land global', () => {
    writeLastReadAt(
      'seller_channel',
      null,
      '2026-07-01T08:00:00.000Z',
    )
    writeLastReadAt(
      'seller_channel',
      null,
      '2026-07-01T09:00:00.000Z',
      null,
      'proj-1',
    )

    expect(readLastReadAt('seller_channel', null)).toBe(
      '2026-07-01T08:00:00.000Z',
    )
    expect(readLastReadAt('seller_channel', null, null, 'proj-1')).toBe(
      '2026-07-01T09:00:00.000Z',
    )
  })
})

describe('getUnreadCount shared vs private', () => {
  const messages: ChatMessage[] = [
    msg({
      id: '1',
      sender_id: 'admin-1',
      body: 'shared',
      created_at: '2026-07-01T10:00:00.000Z',
    }),
    msg({
      id: '2',
      conversation_id: 'conv-1',
      sender_id: 'admin-1',
      body: 'dm',
      created_at: '2026-07-01T11:00:00.000Z',
    }),
    msg({
      id: '3',
      conversation_id: 'conv-2',
      sender_id: 'agent-1',
      body: 'other dm',
      created_at: '2026-07-01T12:00:00.000Z',
    }),
  ]

  beforeEach(() => {
    localStorage.clear()
  })

  it('counts only shared messages when conversationId is null', () => {
    writeLastReadAt('seller_channel', 'land-1', '2026-07-01T09:00:00.000Z')
    expect(getUnreadCount('seller_channel', 'land-1', messages, 'seller-1')).toBe(
      1,
    )
  })

  it('counts only the selected conversation when conversationId is set', () => {
    writeLastReadAt(
      'seller_channel',
      'land-1',
      '2026-07-01T09:00:00.000Z',
      'conv-1',
    )
    expect(
      getUnreadCount(
        'seller_channel',
        'land-1',
        messages,
        'seller-1',
        'conv-1',
      ),
    ).toBe(1)
    expect(
      getUnreadCount(
        'seller_channel',
        'land-1',
        messages,
        'seller-1',
        'conv-2',
      ),
    ).toBe(1)
  })

  it('identifies shared thread messages', () => {
    expect(isSharedThreadMessage(messages[0])).toBe(true)
    expect(isSharedThreadMessage(messages[1])).toBe(false)
  })
})

describe('portal call invites', () => {
  it('builds and parses a safe room key', () => {
    const body = buildPortalCallInvite('room/abc!!', 'Land A')
    expect(body).toContain('::portal-call::roomabc::portal-call::')
    expect(parsePortalCallRoomKey(body)).toBe('roomabc')
  })

  it('returns null for ordinary chat bodies', () => {
    expect(parsePortalCallRoomKey('hello there')).toBeNull()
  })
})

describe('projectLibraryPath chat deep links', () => {
  it('routes admin and agent project messages separately', () => {
    expect(projectLibraryPath('p1', 'messages')).toBe('/admin/chat?project=p1')
    expect(projectLibraryPath('p1', 'messages', 'slug', 'agent')).toBe(
      '/agent/chat?project=p1',
    )
  })
})
