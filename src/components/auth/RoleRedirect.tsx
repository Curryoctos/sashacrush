import { useEffect } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { ROLE_DASHBOARD_PATH } from '@/types'

/**
 * If a recovery email landed on `/` with hash tokens (site_url fallback),
 * forward to /auth/callback so the session swap + set-password flow runs.
 */
function useForwardRecoveryHash() {
  const navigate = useNavigate()
  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, '')
    if (!hash) return
    const params = new URLSearchParams(hash)
    if (params.get('type') === 'recovery' && params.get('access_token')) {
      navigate(`/auth/callback#${hash}`, { replace: true })
    }
  }, [navigate])
}

export function RoleRedirect() {
  const { user, isLoading, needsPasswordSetup } = useAuth()
  useForwardRecoveryHash()

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-muted">Loading…</p>
      </div>
    )
  }

  if (needsPasswordSetup) {
    return <Navigate to="/set-password" replace />
  }

  if (!user) {
    return <Navigate to="/projects" replace />
  }

  return <Navigate to={ROLE_DASHBOARD_PATH[user.role]} replace />
}
