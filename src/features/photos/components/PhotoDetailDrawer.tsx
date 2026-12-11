import { useEffect, useState } from 'react'
import { ExternalLink, MapPin } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Drawer } from '@/components/ui/Drawer'
import { photoAccuracyMeters, type LandPhoto } from '@/types/photos'

interface PhotoDetailDrawerProps {
  photo: LandPhoto | null
  landTitle?: string
  previewUrl?: string
  getPhotoUrl: (path: string) => Promise<string>
  uploading?: boolean
  outsideBoundary?: boolean
  canSetOverview?: boolean
  onSetOverview?: () => void | Promise<void>
  onClose: () => void
  onViewOnMap?: () => void
}

function formatWhen(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function mapsUrl(latitude: number, longitude: number): string {
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=18/${latitude}/${longitude}`
}

export function PhotoDetailDrawer({
  photo,
  landTitle,
  previewUrl,
  getPhotoUrl,
  uploading = false,
  outsideBoundary = false,
  canSetOverview = false,
  onSetOverview,
  onClose,
  onViewOnMap,
}: PhotoDetailDrawerProps) {
  const [overviewBusy, setOverviewBusy] = useState(false)
  const [imageUrl, setImageUrl] = useState<string | null>(previewUrl ?? null)

  useEffect(() => {
    if (!photo) {
      setImageUrl(null)
      return
    }
    if (previewUrl) {
      setImageUrl(previewUrl)
      return
    }
    if (!photo.file_path) {
      setImageUrl(null)
      return
    }

    let cancelled = false
    void getPhotoUrl(photo.file_path)
      .then((url) => {
        if (!cancelled) {
          setImageUrl(url)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setImageUrl(null)
        }
      })

    return () => {
      cancelled = true
    }
  }, [photo, previewUrl, getPhotoUrl])

  if (!photo) {
    return null
  }

  const hasGps = photo.latitude != null && photo.longitude != null
  const accuracyM = photoAccuracyMeters(photo.accuracy_m)
  const withinTen = accuracyM != null && accuracyM <= 10
  const pending =
    photo.id.startsWith('local-') || uploading || (!hasGps && uploading)

  return (
    <Drawer
      open
      title="Field photo"
      description={landTitle ? `Deal · ${landTitle}` : undefined}
      onClose={onClose}
      footer={
        hasGps || (canSetOverview && onSetOverview && photo.land_id) ? (
          <div className="flex flex-wrap gap-2">
            {canSetOverview && onSetOverview && photo.land_id ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={overviewBusy || photo.is_overview === true}
                onClick={() => {
                  setOverviewBusy(true)
                  void Promise.resolve(onSetOverview()).finally(() =>
                    setOverviewBusy(false),
                  )
                }}
              >
                {photo.is_overview
                  ? 'Seller overview'
                  : overviewBusy
                    ? 'Setting…'
                    : 'Set as overview'}
              </Button>
            ) : null}
            {hasGps && onViewOnMap ? (
              <Button type="button" variant="secondary" size="sm" onClick={onViewOnMap}>
                <MapPin className="h-4 w-4" aria-hidden />
                Show on map
              </Button>
            ) : null}
            {hasGps ? (
              <a
                href={mapsUrl(photo.latitude!, photo.longitude!)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex"
              >
                <Button type="button" size="sm">
                  <ExternalLink className="h-4 w-4" aria-hidden />
                  Open in maps
                </Button>
              </a>
            ) : null}
          </div>
        ) : undefined
      }
    >
      <div className="space-y-6">
        <div className="overflow-hidden rounded-lg border border-border bg-surface">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt="Field capture"
              className="max-h-[22rem] w-full object-contain bg-ink/5"
            />
          ) : (
            <div className="flex h-56 items-center justify-center text-sm text-muted">
              Loading preview…
            </div>
          )}
        </div>

        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Location
            </h3>
            {outsideBoundary ? (
              <Badge tone="danger">Outside parcel</Badge>
            ) : withinTen ? (
              <Badge tone="success">GPS within 10m</Badge>
            ) : hasGps ? (
              <Badge tone="success">Site pin</Badge>
            ) : pending ? (
              <Badge tone="warning">Saving…</Badge>
            ) : (
              <Badge tone="neutral">No site pin</Badge>
            )}
          </div>

          {outsideBoundary ? (
            <p className="text-sm text-danger">
              This pin sits outside the saved parcel.
            </p>
          ) : null}
          {hasGps ? (
            <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-surface-elevated p-3 text-sm">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                  Latitude
                </dt>
                <dd className="mt-1 font-medium tabular-nums text-ink">
                  {photo.latitude!.toFixed(6)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                  Longitude
                </dt>
                <dd className="mt-1 font-medium tabular-nums text-ink">
                  {photo.longitude!.toFixed(6)}
                </dd>
              </div>
              {withinTen ? (
                <div className="col-span-2">
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                    GPS accuracy
                  </dt>
                  <dd className="mt-1 font-medium tabular-nums text-ink">
                    ±{Math.round(accuracyM!)}m at capture
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : (
            <p className="text-sm text-muted">
              {pending
                ? 'Saving this photo…'
                : 'This photo has no coordinates.'}
            </p>
          )}
        </section>

        <section className="space-y-2 text-sm">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            Capture
          </h3>
          <p>
            <span className="text-muted">Taken · </span>
            {formatWhen(photo.captured_at)}
          </p>
        </section>
      </div>
    </Drawer>
  )
}
