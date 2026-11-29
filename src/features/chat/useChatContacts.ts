import { useCallback, useEffect, useState } from 'react'
import { invokeEdgeFunction } from '@/lib/invokeEdgeFunction'
import type { ChatChannel } from '@/types/database'

export interface ChatContact {
  id: string
  email: string
  full_name: string | null
  role: string
}

export function useChatContacts(
  channel: ChatChannel,
  landId: string | null,
  projectId: string | null = null,
) {
  const [contacts, setContacts] = useState<ChatContact[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  const reload = useCallback(async () => {
    if (channel === 'seller_channel' && !landId && !projectId) {
      setContacts([])
      return
    }

    setIsLoading(true)
    setError(null)
    try {
      const data = await invokeEdgeFunction<{ contacts?: ChatContact[] }>(
        'list-chat-contacts',
        {
          channel,
          landId,
          projectId,
          query: query.trim() || undefined,
        },
        'Could not load contacts.',
      )
      setContacts(data.contacts ?? [])
    } catch (err) {
      setContacts([])
      setError(err instanceof Error ? err.message : 'Could not load contacts.')
    } finally {
      setIsLoading(false)
    }
  }, [channel, landId, projectId, query])

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void reload()
    }, query ? 200 : 0)
    return () => window.clearTimeout(handle)
  }, [reload, query])

  return {
    contacts,
    isLoading,
    error,
    query,
    setQuery,
    reload,
  }
}

export function contactLabel(contact: Pick<ChatContact, 'full_name' | 'email' | 'role'>): string {
  const name = contact.full_name?.trim() || contact.email
  return `${name} · ${contact.role}`
}
