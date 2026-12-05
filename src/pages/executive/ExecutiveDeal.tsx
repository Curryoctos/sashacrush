import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Card, Stat, StatGrid } from '@/components/ui/Card'
import { EmptyState, PageHeader } from '@/components/ui/PageHeader'
import { useExecutiveDeal } from '@/features/deals/useDealSummary'
import { formatUsd } from '@/lib/land-records'
import { formatSupabaseError } from '@/lib/supabase-errors'

export function ExecutiveDealPage() {
  const { landId = '' } = useParams()
  const dealQuery = useExecutiveDeal(landId)

  return (
    <div className="ui-page">
      <PageHeader
        backTo="/executive/deals"
        backLabel="Portfolio"
        title="Deal Summary"
        description="Portfolio status for senior staff. Site maps, photos, and Uber live in the Agent portal."
      />

      {dealQuery.isLoading && (
        <p className="text-[13px] text-muted">Loading deal…</p>
      )}

      {dealQuery.error && (
        <p className="ui-alert-danger" role="alert">
          {formatSupabaseError(dealQuery.error as Error)}
        </p>
      )}

      {!dealQuery.isLoading && !dealQuery.error && !dealQuery.data && (
        <EmptyState title="Deal not found." />
      )}

      {dealQuery.data && (
        <>
          <Card>
            <h2 className="ui-section-title">{dealQuery.data.title}</h2>
            <p className="mt-1 text-[13px] text-muted">
              {dealQuery.data.location}
            </p>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-[13px] text-muted">Seller</dt>
                <dd className="mt-1 text-[13px] text-ink">
                  {dealQuery.data.seller_name ?? 'Unassigned'}
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-muted">Total value</dt>
                <dd className="mt-1 text-[13px] font-medium text-ink">
                  {formatUsd(Number(dealQuery.data.total_value_usd))}
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-muted">Status</dt>
                <dd className="mt-1 text-[13px] capitalize text-ink">
                  {dealQuery.data.status}
                </dd>
              </div>
            </dl>
          </Card>

          <StatGrid>
            <Stat
              label="Docs awaiting sign"
              value={String(dealQuery.data.pending_docs)}
            />
            <Stat
              label="Signed documents"
              value={String(dealQuery.data.signed_docs)}
            />
            <Stat
              label="Payments confirmed"
              value={String(dealQuery.data.confirmed_payments)}
            />
            <Stat
              label="Payments pending"
              value={String(dealQuery.data.pending_payments)}
            />
          </StatGrid>

          <div className="flex flex-wrap gap-2">
            <Link to="/executive/communications">
              <Button>Open messages</Button>
            </Link>
          </div>
          <p className="text-[13px] text-muted">
            Executive communications support text, voice notes, gallery photos,
            and documents. Seller deal threads stay in admin/agent/seller chat.
          </p>
        </>
      )}
    </div>
  )
}
