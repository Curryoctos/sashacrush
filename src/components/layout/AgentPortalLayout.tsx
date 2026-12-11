import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { StaffPortalFrame } from '@/components/auth/StaffPortalFrame'
import { NotificationCenter } from '@/components/notifications/NotificationCenter'
import { PortalShell } from '@/components/layout/PortalShell'
import { useAgentUnreadMessages } from '@/features/dashboard/useAgentUnreadMessages'
import { useAuth } from '@/hooks/useAuth'
import { AGENT_NAV } from '@/lib/portal-nav'

export function AgentPortalLayout() {
  const navigate = useNavigate()
  const { signOut } = useAuth()
  const unreadMessages = useAgentUnreadMessages()

  const navItems = useMemo(
    () =>
      AGENT_NAV.map((item) =>
        item.to === '/agent/chat' ? { ...item, badge: unreadMessages } : item,
      ),
    [unreadMessages],
  )

  const handleSignOut = () => {
    void signOut().then(() => {
      navigate('/login', { replace: true })
    })
  }

  return (
    <StaffPortalFrame
      mfaSetupPath="/agent/mfa-setup"
      mfaChallengePath="/agent/mfa-challenge"
      shell={(outlet) => (
        <PortalShell
          portal="Agent Portal"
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
