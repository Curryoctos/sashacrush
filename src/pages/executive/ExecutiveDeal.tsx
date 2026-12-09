import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Card, Stat, StatGrid } from '@/components/ui/Card'
import { EmptyState, PageHeader } from '@/components/ui/PageHeader'
import { useExecutiveDeal } from '@/features/deals/useDealSummary'
import { LandMapPanel } from '@/features/maps/components/LandMapPanel'
import { usePhotos } from '@/features/photos/usePhotos'
import { formatUsd } from '@/lib/land-records'
import { formatSupabaseError } from '@/lib/supabase-errors'

export function ExecutiveDealPage() {
  const { landId = '' } = useParams()
  const dealQuery = useExecutiveDeal(landId)
  const { photos, getPhotoUrl, isLoading: photosLoading } = usePhotos(
    landId || null,
  )

  return (
    <div className="ui-page">
      <PageHeader
        backTo="/executive/deals"
        backLabel="Portfolio"
        title="Deal Summary"
        description="Portfolio status, site map, and field photos for senior staff."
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

          <LandMapPanel
            landId={landId}
            canEditBoundary={false}
            showPhotoPins
            title="Site map"
            description="Read-only parcel view with GPS field pins."
          />

          <Card>
            <h3 className="ui-section-title">Field photos</h3>
            <p className="mt-1 text-[13px] text-muted">
              Latest site captures for this deal (read-only).
            </p>
            {photosLoading ? (
              <p className="mt-3 text-[13px] text-muted">Loading photos…</p>
            ) : null}
            {!photosLoading && photos.length === 0 ? (
              <p className="mt-3 text-[13px] text-muted">No photos yet.</p>
            ) : null}
            {photos.length > 0 ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {photos.slice(0, 9).map((photo) => (
                  <ExecutivePhotoThumb
                    key={photo.id}
                    filePath={photo.file_path}
                    isOverview={photo.is_overview === true}
                    getPhotoUrl={getPhotoUrl}
                  />
                ))}
              </div>
            ) : null}
          </Card>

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

function ExecutivePhotoThumb({
  filePath,
  isOverview,
  getPhotoUrl,
}: {
  filePath: string | null
  isOverview: boolean
  getPhotoUrl: (path: string) => Promise<string>
}) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!filePath) return
    let cancelled = false
    void getPhotoUrl(filePath)
      .then((signed) => {
        if (!cancelled) setUrl(signed)
      })
      .catch(() => {
        if (!cancelled) setUrl(null)
      })
    return () => {
      cancelled = true
    }
  }, [filePath, getPhotoUrl])

  return (
    <div className="relative overflow-hidden rounded-lg border border-border bg-surface">
      {isOverview ? (
        <span className="absolute left-2 top-2 z-10 rounded bg-ink/80 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-inverse">
          Overview
        </span>
      ) : null}
      {url ? (
        <img src={url} alt="" className="h-36 w-full object-cover" />
      ) : (
        <div className="flex h-36 items-center justify-center text-[12px] text-muted">
          Loading…
        </div>
      )}
    </div>
  )
}
