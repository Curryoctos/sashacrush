import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Building2, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { BackArrow } from '@/components/ui/BackArrow'
import { PageHeader } from '@/components/ui/PageHeader'
import {
  DealCards,
  FolderCards,
  HierarchyNav,
} from '@/components/hierarchy/Hierarchy'
import { ChatWindow } from '@/features/chat/components/ChatWindow'
import { UnreadBadge } from '@/features/chat/components/UnreadBadge'
import {
  getUnreadCount,
  isSharedThreadMessage,
} from '@/features/chat/chat-utils'
import { ProjectChatPanel } from '@/features/projects/components/ProjectChatPanel'
import { ProjectLibraryShell } from '@/features/projects/components/ProjectLibraryShell'
import { useLandHierarchyNav } from '@/hooks/useLandHierarchyNav'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import type { ChatMessage, LandRecord } from '@/types'
import type { ChatChannel } from '@/types/database'

async function fetchMessagesSnapshot(
  channel: ChatChannel,
  landId: string | null,
): Promise<ChatMessage[]> {
  let query = supabase
    .from('chat_messages')
    .select(
      'id, channel, land_id, sender_id, body, created_at, conversation_id, peer_id',
    )
    .eq('channel', channel)
    .order('created_at', { ascending: true })
    .limit(100)

  if (channel === 'executive_channel' && !landId) {
    query = query.is('land_id', null)
  } else if (landId) {
    query = query.eq('land_id', landId)
  }

  const { data, error } = await query
  if (error) {
    return []
  }

  return ((data ?? []) as ChatMessage[]).filter(isSharedThreadMessage)
}

export function AdminChatPage() {
  const { user } = useAuth()
  const [searchParams] = useSearchParams()
  const projectId = searchParams.get('project')

  const landsQuery = useQuery({
    queryKey: ['admin-land-records-options'],
    enabled: !projectId,
    queryFn: async (): Promise<LandRecord[]> => {
      const { data, error } = await supabase
        .from('land_records')
        .select('id, title')
        .eq('status', 'active')
        .order('title')

      if (error) {
        throw error
      }

      return (data ?? []) as LandRecord[]
    },
  })

  const lands = landsQuery.data ?? []
  const { selectedLandId, selectedLand, selectedFolder, setNavigation } =
    useLandHierarchyNav(lands)

  const channel =
    selectedFolder === 'executive'
      ? 'executive'
      : selectedFolder === 'land-owner' || selectedLandId
        ? 'land-owner'
        : null

  const landUnreadSnapshots = useQuery({
    queryKey: ['admin-chat-land-unreads', lands.map((l) => l.id).join(',')],
    enabled: !projectId && lands.length > 0 && Boolean(user?.id),
    queryFn: async () => {
      const { data } = await supabase
        .from('chat_messages')
        .select(
          'id, channel, land_id, sender_id, body, created_at, conversation_id, peer_id',
        )
        .eq('channel', 'seller_channel')
        .in(
          'land_id',
          lands.map((land) => land.id),
        )
        .order('created_at', { ascending: true })
        .limit(500)

      return ((data ?? []) as ChatMessage[]).filter(isSharedThreadMessage)
    },
    refetchInterval: 15_000,
  })

  const executiveUnreadQuery = useQuery({
    queryKey: ['chat-unread', 'executive_channel'],
    queryFn: () => fetchMessagesSnapshot('executive_channel', null),
    refetchInterval: 10_000,
  })

  const unreadByLand = useMemo(() => {
    const map = new Map<string, number>()
    const rows = landUnreadSnapshots.data ?? []
    for (const land of lands) {
      const landRows = rows.filter((row) => row.land_id === land.id)
      map.set(
        land.id,
        getUnreadCount('seller_channel', land.id, landRows, user?.id),
      )
    }
    return map
  }, [landUnreadSnapshots.data, lands, user?.id])

  const landOwnerUnread = useMemo(
    () => [...unreadByLand.values()].reduce((sum, n) => sum + n, 0),
    [unreadByLand],
  )

  const sellerUnread = selectedLandId
    ? (unreadByLand.get(selectedLandId) ?? 0)
    : 0

  const executiveUnread = getUnreadCount(
    'executive_channel',
    null,
    executiveUnreadQuery.data ?? [],
    user?.id,
  )

  const dealCards = useMemo(
    () =>
      lands.map((land) => {
        const unread = unreadByLand.get(land.id) ?? 0
        return {
          id: land.id,
          title: land.title,
          hint: unread > 0 ? `${unread} unread` : 'Open conversation',
          badge: <UnreadBadge count={unread} />,
        }
      }),
    [lands, unreadByLand],
  )

  if (projectId) {
    return (
      <ProjectLibraryShell projectId={projectId} folder="messages">
        <ProjectChatPanel projectId={projectId} />
      </ProjectLibraryShell>
    )
  }

  return (
    <div className="ui-page">
      <PageHeader
        backTo="/admin/dashboard"
        backLabel="Dashboard"
        title="Messages"
        description="Individual and shared threads for land owners and executives — text, voice notes, gallery photos, and documents. Project workspaces open project-scoped staff chat."
      />

      {!channel && (
        <FolderCards
          folders={[
            {
              id: 'land-owner',
              title: 'Land owner chat',
              description: 'Deal-scoped seller conversations',
              icon: <Building2 className="h-5 w-5" />,
              count: landOwnerUnread > 0 ? landOwnerUnread : undefined,
              onSelect: () => setNavigation(null, 'land-owner'),
            },
            {
              id: 'executive',
              title: 'Executive chat',
              description: 'Staff leadership channel',
              icon: <MessageSquare className="h-5 w-5" />,
              count: executiveUnread > 0 ? executiveUnread : undefined,
              onSelect: () => setNavigation(null, 'executive'),
            },
          ]}
        />
      )}

      {channel === 'executive' && (
        <div className="space-y-5">
          <HierarchyNav
            crumbs={[
              { label: 'Channels', onClick: () => setNavigation(null, null) },
              { label: 'Executive chat' },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="ui-section-title">Executive chat</h2>
              <UnreadBadge count={executiveUnread} />
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setNavigation(null, null)}
            >
              <BackArrow />
              Channels
            </Button>
          </div>
          <ChatWindow
            landId={null}
            channel="executive_channel"
            contextLabel="Executive channel"
          />
        </div>
      )}

      {channel === 'land-owner' && !selectedLand && (
        <div className="space-y-5">
          <HierarchyNav
            crumbs={[
              { label: 'Channels', onClick: () => setNavigation(null, null) },
              { label: 'Land owner chat' },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="ui-section-title">Land owner chat</h2>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setNavigation(null, null)}
            >
              <BackArrow />
              Channels
            </Button>
          </div>
          {landsQuery.isLoading ? (
            <p className="text-sm text-muted">Loading deals…</p>
          ) : landsQuery.isError ? (
            <p className="ui-alert-danger" role="alert">
              Could not load deals. Please try again.
            </p>
          ) : (
            <DealCards
              deals={dealCards}
              onSelect={(id) => setNavigation(id, 'land-owner')}
              emptyTitle="No deals yet"
              emptyDescription="Create a land record to start messaging."
              prompt="Select a deal to open the conversation."
            />
          )}
        </div>
      )}

      {channel === 'land-owner' && selectedLand && (
        <div className="space-y-5">
          <HierarchyNav
            crumbs={[
              { label: 'Channels', onClick: () => setNavigation(null, null) },
              {
                label: 'Land owner chat',
                onClick: () => setNavigation(null, 'land-owner'),
              },
              { label: selectedLand.title },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="ui-section-title">{selectedLand.title}</h2>
              <UnreadBadge count={sellerUnread} />
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setNavigation(null, 'land-owner')}
            >
              <BackArrow />
              Deals
            </Button>
          </div>
          <ChatWindow
            landId={selectedLand.id}
            channel="seller_channel"
            contextLabel={selectedLand.title}
          />
        </div>
      )}
    </div>
  )
}
