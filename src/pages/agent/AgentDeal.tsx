import { useMemo } from 'react'
import { useParams } from 'react-router-dom'
import {
  DealJourneyStrip,
  type DealJourneyStep,
} from '@/features/deals/DealJourneyStrip'
import { DealSummaryPanel } from '@/features/deals/DealSummaryPanel'
import { useDealSummary } from '@/features/deals/useDealSummary'
import { LinkedProjectCard } from '@/features/projects/components/LandProjectBridge'
import { useLandLinkedProject } from '@/features/projects/useLandLinkedProject'
import { formatSupabaseError } from '@/lib/supabase-errors'

export function AgentDealPage() {
  const { landId = '' } = useParams()
  const dealQuery = useDealSummary(landId, true)
  const { project: linkedProject } = useLandLinkedProject(landId || null)

  const journey = useMemo((): DealJourneyStep[] => {
    if (!dealQuery.data) return []
    const id = dealQuery.data.land.id
    return [
      {
        id: 'chat',
        label: 'Messages',
        hint: 'Text, voice, photos, docs',
        to: `/agent/chat?land=${id}`,
        done: dealQuery.data.unreadCount === 0,
        current: true,
      },
      {
        id: 'photos',
        label: 'Field proof',
        hint: 'GPS photos',
        to: `/agent/photos?land=${id}`,
      },
      {
        id: 'docs',
        label: 'Documents',
        hint: 'Paperwork & e-sign',
        to: `/agent/documents?land=${id}`,
      },
    ]
  }, [dealQuery.data])

  return (
    <div>
      {dealQuery.isLoading && (
        <div className="ui-page">
          <p className="text-sm text-muted">Loading deal…</p>
        </div>
      )}

      {dealQuery.error && (
        <div className="ui-page">
          <p className="ui-alert-danger" role="alert">
            {formatSupabaseError(dealQuery.error as Error)}
          </p>
        </div>
      )}

      {dealQuery.data && (
        <div className="space-y-4">
          <DealJourneyStrip steps={journey} />
          <div className="ui-page pb-0 space-y-3">
            <p className="text-sm text-muted">
              Same seller thread as admin and seller portals — send text, voice
              notes, gallery photos, or documents from Messages.
            </p>
            {linkedProject ? (
              <LinkedProjectCard
                projectId={linkedProject.id}
                projectTitle={linkedProject.title}
                projectSlug={linkedProject.slug}
                showPurchases={false}
                portal="agent"
              />
            ) : null}
          </div>
          <DealSummaryPanel
            deal={dealQuery.data}
            backLink={{ to: '/agent/land-records', label: 'Land records' }}
            quickActions={[
              {
                label:
                  dealQuery.data.unreadCount > 0
                    ? `Open messages (${dealQuery.data.unreadCount})`
                    : 'Open messages',
                to: `/agent/chat?land=${dealQuery.data.land.id}`,
                primary: true,
              },
              {
                label: 'Field photos',
                to: `/agent/photos?land=${dealQuery.data.land.id}`,
              },
              {
                label: 'Documents',
                to: `/agent/documents?land=${dealQuery.data.land.id}`,
              },
            ]}
          />
        </div>
      )}
    </div>
  )
}
