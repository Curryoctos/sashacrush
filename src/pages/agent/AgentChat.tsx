import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Building2, FolderKanban } from 'lucide-react'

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

type AgentChatFolder = 'land-owner' | 'project' | null

export function AgentChatPage() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const projectId = searchParams.get('project')
  const folderParam = searchParams.get('folder')
  const folder: AgentChatFolder =
    folderParam === 'project'
      ? 'project'
      : folderParam === 'land-owner' || searchParams.get('land')
        ? 'land-owner'
        : null

  const landsQuery = useQuery({
    queryKey: ['agent-land-records-chat'],
    enabled: !projectId,
    queryFn: async (): Promise<LandRecord[]> => {
      const { data, error } = await supabase
        .from('land_records')
        .select('id, title')
        .eq('status', 'active')
        .order('title')

      if (error) throw error
      return (data ?? []) as LandRecord[]
    },
  })

  const projectsQuery = useQuery({
    queryKey: ['agent-projects-chat'],
    enabled: !projectId && folder === 'project',
    queryFn: async (): Promise<Array<{ id: string; title: string }>> => {
      const { data, error } = await supabase
        .from('projects')
        .select('id, title')
        .neq('status', 'cancelled')
        .order('title')
      if (error) throw error
      return (data ?? []) as Array<{ id: string; title: string }>
    },
  })

  const lands = landsQuery.data ?? []
  const { selectedLandId, selectedLand, setNavigation } =
    useLandHierarchyNav(lands)

  const setFolder = (next: AgentChatFolder) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev)
        params.delete('project')
        params.delete('land')
        if (next) params.set('folder', next)
        else params.delete('folder')
        return params
      },
      { replace: true },
    )
    setNavigation(null, null)
  }

  const openProject = (id: string) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev)
        params.delete('folder')
        params.delete('land')
        params.set('project', id)
        return params
      },
      { replace: true },
    )
  }

  const landUnreadSnapshots = useQuery({
    queryKey: ['agent-chat-land-unreads', lands.map((l) => l.id).join(',')],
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

  const selectedUnread = selectedLandId
    ? (unreadByLand.get(selectedLandId) ?? 0)
    : 0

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

  const projectCards = useMemo(
    () =>
      (projectsQuery.data ?? []).map((project) => ({
        id: project.id,
        title: project.title,
        hint: 'Open project staff chat',
      })),
    [projectsQuery.data],
  )

  if (projectId) {
    return (
      <ProjectLibraryShell
        projectId={projectId}
        folder="messages"
        portal="agent"
      >
        <ProjectChatPanel projectId={projectId} />
      </ProjectLibraryShell>
    )
  }

  return (
    <div className="ui-page">
      <PageHeader
        backTo="/agent/dashboard"
        backLabel="Dashboard"
        title="Messages"
        description="Deal threads with land owners, plus project staff chat with admin."
      />

      {!folder && (
        <FolderCards
          folders={[
            {
              id: 'land-owner',
              title: 'Land owner chat',
              description: 'Deal-scoped seller conversations',
              icon: <Building2 className="h-5 w-5" />,
              count: landOwnerUnread > 0 ? landOwnerUnread : undefined,
              onSelect: () => setFolder('land-owner'),
            },
            {
              id: 'project',
              title: 'Project staff chat',
              description: 'Admin ↔ agent threads for funding projects',
              icon: <FolderKanban className="h-5 w-5" />,
              onSelect: () => setFolder('project'),
            },
          ]}
        />
      )}

      {folder === 'land-owner' && !selectedLand && (
        <div className="space-y-5">
          <HierarchyNav
            crumbs={[
              { label: 'Channels', onClick: () => setFolder(null) },
              { label: 'Land owner chat' },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="ui-section-title">Land owner chat</h2>
            <Button variant="secondary" size="sm" onClick={() => setFolder(null)}>
              <BackArrow />
              Channels
            </Button>
          </div>
          {landsQuery.isLoading && (
            <p className="text-sm text-muted">Loading deals…</p>
          )}
          {landsQuery.isError && (
            <p className="ui-alert-danger" role="alert">
              Could not load deals. Please try again.
            </p>
          )}
          {!landsQuery.isLoading && !landsQuery.isError && (
            <DealCards
              deals={dealCards}
              onSelect={(id) => setNavigation(id, 'land-owner')}
              emptyTitle="No active deals"
              emptyDescription="No land records to message yet."
              prompt="Select a deal to message the land owner."
            />
          )}
        </div>
      )}

      {folder === 'land-owner' && selectedLand && (
        <div className="space-y-5">
          <HierarchyNav
            crumbs={[
              { label: 'Channels', onClick: () => setFolder(null) },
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
              <UnreadBadge count={selectedUnread} />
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

      {folder === 'project' && (
        <div className="space-y-5">
          <HierarchyNav
            crumbs={[
              { label: 'Channels', onClick: () => setFolder(null) },
              { label: 'Project staff chat' },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="ui-section-title">Project staff chat</h2>
            <Button variant="secondary" size="sm" onClick={() => setFolder(null)}>
              <BackArrow />
              Channels
            </Button>
          </div>
          {projectsQuery.isLoading && (
            <p className="text-sm text-muted">Loading projects…</p>
          )}
          {projectsQuery.isError && (
            <p className="ui-alert-danger" role="alert">
              Could not load projects. Please try again.
            </p>
          )}
          {!projectsQuery.isLoading && !projectsQuery.isError && (
            <DealCards
              deals={projectCards}
              onSelect={openProject}
              emptyTitle="No projects yet"
              emptyDescription="Project staff chat appears once funding projects exist."
              prompt="Select a project to open staff messaging."
            />
          )}
        </div>
      )}
    </div>
  )
}
