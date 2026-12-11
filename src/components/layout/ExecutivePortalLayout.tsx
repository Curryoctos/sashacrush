import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { StaffPortalFrame } from '@/components/auth/StaffPortalFrame'
import { NotificationCenter } from '@/components/notifications/NotificationCenter'
import { PortalShell } from '@/components/layout/PortalShell'
import { useExecutiveUnreadMessages } from '@/features/dashboard/useExecutiveUnreadMessages'
import { useAuth } from '@/hooks/useAuth'
import { EXECUTIVE_NAV, mapNavSections, type PortalNavSection } from '@/lib/portal-nav'

export function ExecutivePortalLayout() {
  const navigate = useNavigate()
  const { signOut } = useAuth()
  const unreadMessages = useExecutiveUnreadMessages()

  const navItems = useMemo((): PortalNavSection[] => {
    return mapNavSections(EXECUTIVE_NAV, (item) =>
      item.to === '/executive/communications'
        ? { ...item, badge: unreadMessages }
        : item,
    )
  }, [unreadMessages])

  const handleSignOut = () => {
    void signOut().then(() => {
      navigate('/login', { replace: true })
    })
  }

  return (
    <StaffPortalFrame
      mfaSetupPath="/executive/mfa-setup"
      mfaChallengePath="/executive/mfa-challenge"
      shell={(outlet) => (
        <PortalShell
          portal="Executive Portal"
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
