import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { useAuth } from '@/hooks/useAuth'
import { ROLE_DASHBOARD_PATH } from '@/types'

type Panel = 'signin' | 'forgot'

export function CommunityLoginPage() {
  const { user, signIn, requestPasswordReset, isLoading } = useAuth()
  const navigate = useNavigate()
  const [panel, setPanel] = useState<Panel>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [resetSent, setResetSent] = useState(false)

  if (!isLoading && user) {
    return <Navigate to={ROLE_DASHBOARD_PATH[user.role]} replace />
  }

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const profile = await signIn(email.trim(), password)
      navigate(ROLE_DASHBOARD_PATH[profile.role], { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.')
    } finally {
      setBusy(false)
    }
  }

  const onForgot = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await requestPasswordReset(email.trim())
      setResetSent(true)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not send password reset email.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-sm">
      <h1 className="text-[28px] font-semibold tracking-tight text-ink">
        Community sign in
      </h1>
      <p className="mt-3 text-[13px] text-muted">
        For incubation members. Staff use the main login.
      </p>

      {panel === 'signin' ? (
        <form
          className="mt-8 space-y-4"
          onSubmit={(event) => void onSubmit(event)}
        >
          <div className="ui-field">
            <label htmlFor="community-login-email" className="ui-label">
              Email
            </label>
            <input
              id="community-login-email"
              className="ui-input"
              type="email"
              value={email}
              disabled={busy}
              onChange={(event) => setEmail(event.target.value)}
              required
              placeholder="you@example.com"
            />
          </div>
          <div className="ui-field">
            <label htmlFor="community-login-password" className="ui-label">
              Password
            </label>
            <PasswordInput
              id="community-login-password"
              value={password}
              disabled={busy}
              onChange={(event) => setPassword(event.target.value)}
              required
              placeholder="••••••••"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              className="text-[13px] font-medium text-brand hover:underline"
              onClick={() => {
                setPanel('forgot')
                setError(null)
                setResetSent(false)
              }}
            >
              Forgot password?
            </button>
          </div>
          {error ? (
            <p className="ui-alert-danger" role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={busy} className="w-full" size="lg">
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      ) : (
        <form
          className="mt-8 space-y-4"
          onSubmit={(event) => void onForgot(event)}
        >
          <p className="text-[13px] text-muted">
            Enter your community email and we’ll send a reset link.
          </p>
          <div className="ui-field">
            <label htmlFor="community-forgot-email" className="ui-label">
              Email
            </label>
            <input
              id="community-forgot-email"
              className="ui-input"
              type="email"
              value={email}
              disabled={busy || resetSent}
              onChange={(event) => setEmail(event.target.value)}
              required
              placeholder="you@example.com"
            />
          </div>
          {error ? (
            <p className="ui-alert-danger" role="alert">
              {error}
            </p>
          ) : null}
          {resetSent ? (
            <p className="ui-alert-success">
              If that email is registered, a reset link is on the way. After you
              set a new password, sign in here again.
            </p>
          ) : (
            <Button type="submit" disabled={busy} className="w-full" size="lg">
              {busy ? 'Sending…' : 'Send reset link'}
            </Button>
          )}
          <button
            type="button"
            className="text-[13px] font-medium text-brand hover:underline"
            onClick={() => {
              setPanel('signin')
              setError(null)
            }}
          >
            Back to sign in
          </button>
        </form>
      )}

      <p className="mt-6 text-[13px] text-muted">
        New here?{' '}
        <Link
          className="font-medium text-ink underline underline-offset-2"
          to="/community/register"
        >
          Register
        </Link>
        <span className="mx-1.5 text-border">·</span>
        <Link
          className="font-medium text-ink underline underline-offset-2"
          to="/login"
        >
          Staff / seller login
        </Link>
      </p>
    </div>
  )
}
