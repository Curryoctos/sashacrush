import type { ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import {
  isStaffMfaRequired,
  resolveStaffMfaDecision,
} from '@/features/auth/mfaPolicy'
import { useMfaAssurance, useMfaStatus } from '@/features/auth/useMfa'
import { useAuth } from '@/hooks/useAuth'

interface StaffPortalFrameProps {
  mfaSetupPath: string
  mfaChallengePath: string
  /** Full portal chrome once MFA (if required) is satisfied. */
  shell: (outlet: ReactNode) => ReactNode
}

/**
 * Hides portal navigation until staff MFA enrollment + AAL2 are satisfied
 * when MFA is required. Setup/challenge render in a bare shell.
 */
export function StaffPortalFrame({
  mfaSetupPath,
  mfaChallengePath,
  shell,
}: StaffPortalFrameProps) {
  const { user, isLoading, signOut } = useAuth()
  const location = useLocation()
  const {
    hasVerifiedTotp,
    isChecking: isCheckingEnrollment,
    error: enrollmentError,
  } = useMfaStatus()
  const {
    needsChallenge,
    isChecking: isCheckingAssurance,
    error: assuranceError,
  } = useMfaAssurance()

  const required = isStaffMfaRequired()
  const onMfaPage =
    location.pathname === mfaSetupPath ||
    location.pathname === mfaChallengePath

  if (isLoading || (required && (isCheckingEnrollment || isCheckingAssurance))) {
    return (
      <BareFrame>
        <p className="text-center text-muted">Checking security settings…</p>
      </BareFrame>
    )
  }

  const decision = resolveStaffMfaDecision({
    required,
    role: user?.role ?? null,
    pathname: location.pathname,
    setupPath: mfaSetupPath,
    challengePath: mfaChallengePath,
    hasVerifiedTotp,
    needsChallenge,
    statusError: enrollmentError || assuranceError,
  })

  if (decision.kind === 'loading') {
    return (
      <BareFrame>
        <p className="text-center text-muted">Checking security settings…</p>
      </BareFrame>
    )
  }

  if (decision.kind === 'blocked') {
    return (
      <BareFrame>
        <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
          <p className="ui-alert-danger" role="alert">
            {decision.reason}
          </p>
          <Button type="button" variant="secondary" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </BareFrame>
    )
  }

  if (decision.kind === 'setup') {
    return <Navigate to={mfaSetupPath} replace />
  }

  if (decision.kind === 'challenge') {
    return <Navigate to={mfaChallengePath} replace />
  }

  if (required && onMfaPage) {
    return (
      <BareFrame>
        <Outlet />
      </BareFrame>
    )
  }

  return <>{shell(<Outlet />)}</>
}

function BareFrame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas">
      <div className="mx-auto flex min-h-screen max-w-lg items-center px-4 py-10 sm:px-6">
        <div className="w-full">{children}</div>
      </div>
    </div>
  )
}
