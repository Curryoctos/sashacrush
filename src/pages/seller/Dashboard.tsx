import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import {
  Camera,
  FileText,
  MapPin,
  MessageSquare,
  Receipt,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { BackArrow } from '@/components/ui/BackArrow'
import { PageHeader } from '@/components/ui/PageHeader'
import {
  DealCards,
  FolderCards,
  HierarchyNav,
} from '@/components/hierarchy/Hierarchy'
import { useSellerUnreadCount } from '@/features/chat/useSellerUnreadCount'
import { useLandHierarchyNav } from '@/hooks/useLandHierarchyNav'
import { useAuth } from '@/hooks/useAuth'
import { formatSupabaseError } from '@/lib/supabase-errors'
import { supabase } from '@/lib/supabase'
import { LandMapPanel } from '@/features/maps/components/LandMapPanel'
import type { LandRecord } from '@/types/database'

const SELLER_LAND_COLUMNS = 'id, title, status'

export function SellerDashboard() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { data: unreadCount = 0 } = useSellerUnreadCount()

  const { data, isLoading, error } = useQuery({
    queryKey: ['land-records', 'seller', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async (): Promise<LandRecord[]> => {
      const { data: records, error: queryError } = await supabase
        .from('land_records')
        .select(SELLER_LAND_COLUMNS)
        .eq('seller_id', user!.id)
        .order('created_at', { ascending: false })

      if (queryError) {
        throw queryError
      }

      return (records ?? []) as LandRecord[]
    },
  })

  const lands = data ?? []
  const { selectedLand, selectedFolder, setNavigation } =
    useLandHierarchyNav(lands)

  const coverQuery = useQuery({
    queryKey: ['seller-land-covers', user?.id, lands.map((l) => l.id).join(',')],
    enabled: Boolean(user?.id) && lands.length > 0,
    queryFn: async () => {
      const { data: photos, error: photoError } = await supabase
        .from('photos')
        .select('land_id, file_path, captured_at, is_overview')
        .in(
          'land_id',
          lands.map((land) => land.id),
        )
        .order('is_overview', { ascending: false })
        .order('captured_at', { ascending: false })

      if (photoError) {
        throw photoError
      }

      // Prefer marked overview (counter-frame) photo; else newest photo.
      const covers = new Map<string, string>()
      for (const photo of photos ?? []) {
        if (!photo.land_id || !photo.file_path || covers.has(photo.land_id)) {
          continue
        }
        const { data: signed } = await supabase.storage
          .from('photos')
          .createSignedUrl(photo.file_path, 3600)
        if (signed?.signedUrl) {
          covers.set(photo.land_id, signed.signedUrl)
        }
      }
      return covers
    },
  })

  const dealCards = useMemo(
    () =>
      lands.map((land) => ({
        id: land.id,
        title: land.title,
        hint: unreadCount > 0 ? 'New activity' : 'Open folders',
        imageUrl: coverQuery.data?.get(land.id),
      })),
    [lands, unreadCount, coverQuery.data],
  )

  return (
    <div className="ui-page">
      <PageHeader title="Overview" />

      {isLoading && <p className="text-[13px] text-muted">Loading…</p>}

      {error && (
        <p className="ui-alert-danger" role="alert">
          {formatSupabaseError(error as Error)}
        </p>
      )}

      {!isLoading && !error && !selectedLand && (
        <DealCards
          deals={dealCards}
          onSelect={(id) => setNavigation(id, null)}
          emptyTitle="No land record assigned yet"
          emptyDescription="Your deals appear here once admin assigns a property."
          prompt="Select a deal to open its folders."
        />
      )}

      {selectedLand && selectedFolder === 'map' && (
        <div className="space-y-5">
          <HierarchyNav
            crumbs={[
              { label: 'Workspace', onClick: () => setNavigation(null, null) },
              {
                label: selectedLand.title,
                onClick: () => setNavigation(selectedLand.id, null),
              },
              { label: 'Map' },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="ui-section-title">Site map</h2>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setNavigation(selectedLand.id, null)}
            >
              <BackArrow />
              Folders
            </Button>
          </div>
          <LandMapPanel
            landId={selectedLand.id}
            title="Your land"
            description="Only your assigned parcel is shown on this map."
          />
        </div>
      )}

      {selectedLand && selectedFolder !== 'map' && (
        <div className="space-y-5">
          <HierarchyNav
            crumbs={[
              { label: 'Workspace', onClick: () => setNavigation(null, null) },
              { label: selectedLand.title },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="ui-section-title">{selectedLand.title}</h2>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setNavigation(null, null)}
            >
              <BackArrow />
              Workspace
            </Button>
          </div>

          {coverQuery.data?.get(selectedLand.id) ? (
            <img
              src={coverQuery.data.get(selectedLand.id)}
              alt={`${selectedLand.title} overview`}
              className="max-h-64 w-full rounded-xl object-cover"
            />
          ) : null}

          <FolderCards
            folders={[
              {
                id: 'map',
                title: 'Map',
                description: 'Boundary and site photo locations',
                icon: <MapPin className="h-5 w-5" />,
                onSelect: () => setNavigation(selectedLand.id, 'map'),
              },
              {
                id: 'messages',
                title: 'Messages',
                description: 'Talk with the SashaCrush team',
                icon: <MessageSquare className="h-5 w-5" />,
                count: unreadCount > 0 ? unreadCount : undefined,
                onSelect: () =>
                  navigate(`/seller/chat?land=${selectedLand.id}`),
              },
              {
                id: 'documents',
                title: 'Documents',
                description: 'Review and sign deal documents',
                icon: <FileText className="h-5 w-5" />,
                onSelect: () =>
                  navigate(`/seller/documents?land=${selectedLand.id}`),
              },
              {
                id: 'receipts',
                title: 'Receipts',
                description: 'Download payment receipts',
                icon: <Receipt className="h-5 w-5" />,
                onSelect: () =>
                  navigate(`/seller/receipts?land=${selectedLand.id}`),
              },
              {
                id: 'photos',
                title: 'Photos',
                description: 'Property photo gallery',
                icon: <Camera className="h-5 w-5" />,
                onSelect: () =>
                  navigate(`/seller/photos?land=${selectedLand.id}`),
              },
            ]}
          />
        </div>
      )}
    </div>
  )
}
