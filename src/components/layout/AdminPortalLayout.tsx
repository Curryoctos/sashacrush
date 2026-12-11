import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { StaffPortalFrame } from '@/components/auth/StaffPortalFrame'
import { NotificationCenter } from '@/components/notifications/NotificationCenter'
import { PortalShell } from '@/components/layout/PortalShell'
import { useAdminUnreadMessages } from '@/features/dashboard/useAdminDashboardStats'
import { useAuth } from '@/hooks/useAuth'
import { ADMIN_NAV, mapNavSections, type PortalNavSection } from '@/lib/portal-nav'

export function AdminPortalLayout() {
  const navigate = useNavigate()
  const { signOut } = useAuth()
  const unreadMessages = useAdminUnreadMessages()

  const navItems = useMemo((): PortalNavSection[] => {
    return mapNavSections(ADMIN_NAV, (item) =>
      item.to === '/admin/chat' ? { ...item, badge: unreadMessages } : item,
    )
  }, [unreadMessages])

  const handleSignOut = () => {
    void signOut().then(() => {
      navigate('/login', { replace: true })
    })
  }

  return (
    <StaffPortalFrame
      mfaSetupPath="/admin/mfa-setup"
      mfaChallengePath="/admin/mfa-challenge"
      shell={(outlet) => (
        <PortalShell
          portal="Admin Portal"
          navItems={navItems}
          headerActions={<NotificationCenter />}
          onSignOut={handleSignOut}
        >
          {outlet}
        </PortalShell>
      )}
    />
  )
}
