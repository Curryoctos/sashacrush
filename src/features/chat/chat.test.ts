import { describe, expect, it } from 'vitest'
import { getAutoReply, shouldAutoReply } from '@/features/chat/autoReply'
import {
  countUnreadMessages,
  filterMessagesByQuery,
  messageMatchesContext,
  messageMatchesPeerThread,
} from '@/features/chat/chat-utils'
import { contactLabel } from '@/features/chat/chat-utils'
import type { ChatMessage } from '@/types'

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
    {
      id: '1',
      channel: 'seller_channel',
      land_id: 'land-1',
      sender_id: 'admin-1',
      body: 'Hello',
      created_at: '2026-07-01T10:00:00.000Z',
    },
  ]

  it('counts messages from others when lastReadAt is null', () => {
    expect(countUnreadMessages(messages, 'seller-1', null)).toBe(1)
  })
})

describe('filterMessagesByQuery', () => {
  const messages: ChatMessage[] = [
    {
      id: '1',
      channel: 'executive_channel',
      land_id: null,
      sender_id: 'admin-1',
      body: 'Mubende survey timing',
      sender_name: 'Admin',
      created_at: '2026-07-01T10:00:00.000Z',
    },
    {
      id: '2',
      channel: 'executive_channel',
      land_id: null,
      sender_id: 'exec-1',
      body: 'Approved for next week',
      sender_name: 'Steve',
      created_at: '2026-07-01T11:00:00.000Z',
    },
  ]

  it('returns all messages when query is empty', () => {
    expect(filterMessagesByQuery(messages, '  ')).toHaveLength(2)
  })

  it('filters by body or sender', () => {
    expect(filterMessagesByQuery(messages, 'mubende')).toHaveLength(1)
    expect(filterMessagesByQuery(messages, 'steve')).toHaveLength(1)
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
  const base: ChatMessage = {
    id: '1',
    channel: 'seller_channel',
    land_id: 'land-1',
    project_id: null,
    peer_id: null,
    conversation_id: 'conv-1',
    sender_id: 'admin-1',
    body: 'hi',
    created_at: '2026-07-01T10:00:00.000Z',
  }

  it('scopes land threads to the selected conversation', () => {
    expect(
      messageMatchesContext(
        base,
        'seller_channel',
        'land-1',
        null,
        'conv-1',
      ),
    ).toBe(true)
    expect(
      messageMatchesContext(
        base,
        'seller_channel',
        'land-1',
        null,
        null,
      ),
    ).toBe(false)
  })

  it('scopes project threads without leaking across conversations', () => {
    const projectMsg = {
      ...base,
      land_id: null,
      project_id: 'proj-1',
      conversation_id: 'conv-2',
      sender_id: 'admin-1',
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
})

describe('contactLabel', () => {
  it('includes role for identification', () => {
    expect(
      contactLabel({
        full_name: 'Ada Agent',
        email: 'ada@example.com',
        role: 'agent',
      }),
    ).toBe('Ada Agent · agent')
  })
})

describe('getUnreadCount shared vs private', () => {
  const messages: ChatMessage[] = [
    {
      id: '1',
      channel: 'seller_channel',
      land_id: 'land-1',
      peer_id: null,
      conversation_id: null,
      sender_id: 'admin-1',
      body: 'shared',
      created_at: '2026-07-01T10:00:00.000Z',
    },
    {
      id: '2',
      channel: 'seller_channel',
      land_id: 'land-1',
      peer_id: null,
      conversation_id: 'conv-1',
      sender_id: 'admin-1',
      body: 'dm',
      created_at: '2026-07-01T11:00:00.000Z',
    },
  ]

  it('counts only shared messages when conversationId is null', async () => {
    const { getUnreadCount, writeLastReadAt } = await import(
      '@/features/chat/chat-utils'
    )
    writeLastReadAt('seller_channel', 'land-1', '2026-07-01T09:00:00.000Z')
    expect(getUnreadCount('seller_channel', 'land-1', messages, 'seller-1')).toBe(
      1,
    )
  })
})
