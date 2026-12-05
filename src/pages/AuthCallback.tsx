import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BrandMark } from '@/components/ui/BrandMark'
import { Card } from '@/components/ui/Card'
import {
  consumeAuthCallbackUrl,
  markPasswordRecovery,
  readRecoveryFlag,
} from '@/lib/authCallback'
import { supabase } from '@/lib/supabase'
import { ROLE_DASHBOARD_PATH, type UserRole } from '@/types'

export function AuthCallbackPage() {
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      const result = await consumeAuthCallbackUrl()
      if (cancelled) return

      if (result.error) {
        setError(result.error)
        return
      }

      const isRecovery = result.type === 'recovery' || readRecoveryFlag()
      if (isRecovery) {
        markPasswordRecovery()
      }

      // Strip credentials from the address bar.
      window.history.replaceState({}, document.title, '/auth/callback')

      if (isRecovery) {
        navigate('/set-password', { replace: true })
        return
      }

      const {
        data: { session },
      } = await supabase.auth.getSession()

      if (!session) {
        setError('Sign-in succeeded but no session was created. Try again.')
        return
      }

      const { data: profile, error: profileError } = await supabase
        .from('users')
        .select('role, is_active')
        .eq('id', session.user.id)
        .maybeSingle()

      if (profileError || !profile || profile.is_active === false) {
        await supabase.auth.signOut()
        setError(
          'Your account is not provisioned or has been deactivated. Contact an administrator.',
        )
        return
      }

      navigate(ROLE_DASHBOARD_PATH[profile.role as UserRole], { replace: true })
    })()

    return () => {
      cancelled = true
    }
  }, [navigate])

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="flex items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <BrandMark />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-16 pt-10 sm:pt-16">
        <Card className="w-full max-w-sm" padding="lg">
          <h1 className="text-[28px] font-semibold tracking-tight text-ink">
            {error ? 'Sign-in link failed' : 'Signing you in…'}
          </h1>
          {error ? (
            <>
              <p className="mt-2 text-[13px] text-muted" role="alert">
                {error}
              </p>
              <Link
                to="/login"
                className="mt-6 inline-flex text-[13px] font-medium text-brand hover:underline"
              >
                Back to sign in
              </Link>
            </>
          ) : (
            <p className="mt-2 text-[13px] text-muted">
              Confirming your link and loading the right workspace.
            </p>
          )}
        </Card>
      </main>
    </div>
  )
}
