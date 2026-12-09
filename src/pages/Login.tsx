import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { BrandMark } from '@/components/ui/BrandMark'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { useAuth } from '@/hooks/useAuth'
import { ROLE_DASHBOARD_PATH } from '@/types'

type LoginMode = 'staff' | 'seller'
type StaffPanel = 'signin' | 'forgot' | 'pin'

export function LoginPage() {
  const navigate = useNavigate()
  const {
    user,
    isLoading,
    needsPasswordSetup,
    signIn,
    signInWithPin,
    signInWithMagicLink,
    requestPasswordReset,
  } = useAuth()
  const [mode, setMode] = useState<LoginMode>('staff')
  const [staffPanel, setStaffPanel] = useState<StaffPanel>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passcode, setPasscode] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [magicLinkSent, setMagicLinkSent] = useState(false)
  const [resetSent, setResetSent] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [sellerMethod, setSellerMethod] = useState<'magic' | 'passcode' | 'forgot'>(
    'magic',
  )

  if (!isLoading && needsPasswordSetup) {
    return <Navigate to="/set-password" replace />
  }

  if (!isLoading && user) {
    return <Navigate to={ROLE_DASHBOARD_PATH[user.role]} replace />
  }

  const handleStaffSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setSubmitting(true)

    try {
      const profile = await signIn(email.trim(), password)
      if (profile.mustResetPassword) {
        navigate('/set-password', { replace: true })
        return
      }
      navigate(ROLE_DASHBOARD_PATH[profile.role], { replace: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sign-in failed.'
      if (
        message.includes('Failed to fetch') ||
        message.includes('NetworkError')
      ) {
        setError(
          'Cannot reach Supabase. Run `npx supabase start` and confirm .env.local is set.',
        )
      } else {
        setError(message)
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleForgotSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await requestPasswordReset(email.trim())
      setResetSent(true)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not send password reset email.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handlePinSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const profile = await signInWithPin(email.trim(), pin.trim())
      if (profile.mustResetPassword) {
        navigate('/set-password', { replace: true })
        return
      }
      navigate(ROLE_DASHBOARD_PATH[profile.role], { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PIN sign-in failed.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleSellerMagicSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setSubmitting(true)

    try {
      await signInWithMagicLink(email.trim())
      setMagicLinkSent(true)
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not send magic link.'
      if (
        message.includes('Failed to fetch') ||
        message.includes('NetworkError') ||
        message.includes('Could not reach the server')
      ) {
        setError(
          'Cannot reach the sign-in service. Hard-refresh this page (clear site data / unregister the service worker) and try again.',
        )
      } else {
        setError(message)
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleSellerPasscodeSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const profile = await signIn(email.trim(), passcode)
      if (profile.role !== 'seller') {
        setError('This passcode sign-in is for seller accounts only.')
        return
      }
      navigate(ROLE_DASHBOARD_PATH[profile.role], { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Passcode sign-in failed.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="flex items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <BrandMark />
        <nav className="flex items-center gap-3 text-[13px]">
          <a href="/projects" className="text-muted hover:text-ink">
            Projects
          </a>
          <a href="/community" className="text-muted hover:text-ink">
            Community
          </a>
        </nav>
      </header>

      <main className="flex flex-1 items-start justify-center px-4 pb-16 pt-10 sm:pt-16">
        <Card className="w-full max-w-sm" padding="lg">
          <h1 className="text-[28px] font-semibold tracking-tight text-ink">
            Sign in
          </h1>
          <p className="mt-2 text-[13px] text-muted">
            Access your SashaCrush workspace.
          </p>

          <div className="mt-6">
            <div
              className="ui-segment"
              role="tablist"
              aria-label="Sign-in mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'staff'}
                onClick={() => {
                  setMode('staff')
                  setStaffPanel('signin')
                  setError(null)
                  setMagicLinkSent(false)
                  setResetSent(false)
                }}
                className={`ui-segment-item ${
                  mode === 'staff'
                    ? 'ui-segment-item-active'
                    : 'ui-segment-item-idle'
                }`}
              >
                Staff
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'seller'}
                onClick={() => {
                  setMode('seller')
                  setError(null)
                  setMagicLinkSent(false)
                  setResetSent(false)
                  setPassword('')
                  setPasscode('')
                }}
                className={`ui-segment-item ${
                  mode === 'seller'
                    ? 'ui-segment-item-active'
                    : 'ui-segment-item-idle'
                }`}
              >
                Seller
              </button>
            </div>

            {mode === 'staff' && staffPanel === 'signin' && (
              <form onSubmit={handleStaffSubmit} className="mt-5 space-y-4">
                <div className="ui-field">
                  <label htmlFor="email" className="ui-label">
                    Email
                  </label>
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="ui-input"
                    placeholder="you@company.com"
                  />
                </div>
                <div className="ui-field">
                  <label htmlFor="password" className="ui-label">
                    Password
                  </label>
                  <PasswordInput
                    id="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="w-full"
                  size="lg"
                >
                  {submitting ? 'Signing in…' : 'Continue'}
                </Button>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <button
                    type="button"
                    className="text-[13px] font-medium text-brand hover:underline"
                    onClick={() => {
                      setStaffPanel('forgot')
                      setError(null)
                      setResetSent(false)
                    }}
                  >
                    Forgot password?
                  </button>
                  <button
                    type="button"
                    className="text-[13px] font-medium text-brand hover:underline"
                    onClick={() => {
                      setStaffPanel('pin')
                      setError(null)
                      setPin('')
                    }}
                  >
                    Agent PIN
                  </button>
                </div>
              </form>
            )}

            {mode === 'staff' && staffPanel === 'pin' && (
              <form onSubmit={handlePinSubmit} className="mt-5 space-y-4">
                <p className="ui-hint">
                  Agents set a quick PIN from Account → Quick PIN after signing
                  in with their password. Full password still works.
                </p>
                <div className="ui-field">
                  <label htmlFor="pin-email" className="ui-label">
                    Email
                  </label>
                  <input
                    id="pin-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="ui-input"
                    placeholder="agent@company.com"
                  />
                </div>
                <div className="ui-field">
                  <label htmlFor="agent-pin" className="ui-label">
                    PIN
                  </label>
                  <PasswordInput
                    id="agent-pin"
                    autoComplete="one-time-code"
                    required
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="••••"
                    inputMode="numeric"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="w-full"
                  size="lg"
                >
                  {submitting ? 'Signing in…' : 'Continue with PIN'}
                </Button>
                <button
                  type="button"
                  className="text-[13px] font-medium text-brand hover:underline"
                  onClick={() => {
                    setStaffPanel('signin')
                    setError(null)
                  }}
                >
                  Back to password
                </button>
              </form>
            )}

            {mode === 'staff' && staffPanel === 'forgot' && (
              <form onSubmit={handleForgotSubmit} className="mt-5 space-y-4">
                <p className="ui-hint">We’ll email a reset link.</p>
                <div className="ui-field">
                  <label htmlFor="reset-email" className="ui-label">
                    Email
                  </label>
                  <input
                    id="reset-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="ui-input"
                    placeholder="you@company.com"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={submitting || resetSent}
                  className="w-full"
                  size="lg"
                >
                  {resetSent
                    ? 'Reset email sent'
                    : submitting
                      ? 'Sending…'
                      : 'Send reset link'}
                </Button>
                {resetSent && (
                  <p className="ui-alert-success">
                    If that account exists, a password reset email is on the way.
                  </p>
                )}
                <button
                  type="button"
                  className="text-[13px] font-medium text-brand hover:underline"
                  onClick={() => {
                    setStaffPanel('signin')
                    setError(null)
                  }}
                >
                  Back to sign in
                </button>
              </form>
            )}

            {mode === 'seller' && (
              <div className="mt-5 space-y-4">
                <div className="flex flex-wrap gap-2 text-[12px]">
                  <button
                    type="button"
                    className={
                      sellerMethod === 'magic'
                        ? 'font-medium text-ink'
                        : 'text-muted hover:text-ink'
                    }
                    onClick={() => {
                      setSellerMethod('magic')
                      setError(null)
                      setResetSent(false)
                    }}
                  >
                    Magic link
                  </button>
                  <span className="text-muted">·</span>
                  <button
                    type="button"
                    className={
                      sellerMethod === 'passcode'
                        ? 'font-medium text-ink'
                        : 'text-muted hover:text-ink'
                    }
                    onClick={() => {
                      setSellerMethod('passcode')
                      setError(null)
                      setMagicLinkSent(false)
                      setResetSent(false)
                    }}
                  >
                    Passcode
                  </button>
                  <span className="text-muted">·</span>
                  <button
                    type="button"
                    className={
                      sellerMethod === 'forgot'
                        ? 'font-medium text-ink'
                        : 'text-muted hover:text-ink'
                    }
                    onClick={() => {
                      setSellerMethod('forgot')
                      setError(null)
                      setMagicLinkSent(false)
                      setResetSent(false)
                    }}
                  >
                    Forgot passcode?
                  </button>
                </div>

                {sellerMethod === 'magic' ? (
                  <form onSubmit={handleSellerMagicSubmit} className="space-y-4">
                    <p className="ui-hint">
                      We’ll email you a one-time sign-in link.
                    </p>
                    <div className="ui-field">
                      <label htmlFor="seller-email" className="ui-label">
                        Email
                      </label>
                      <input
                        id="seller-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="ui-input"
                        placeholder="seller@example.com"
                      />
                    </div>
                    <Button
                      type="submit"
                      disabled={submitting || magicLinkSent}
                      className="w-full"
                      size="lg"
                    >
                      {magicLinkSent
                        ? 'Link sent — check your email'
                        : submitting
                          ? 'Sending…'
                          : 'Send magic link'}
                    </Button>
                    {magicLinkSent && (
                      <p className="ui-alert-success">
                        If this email is registered as a seller, a sign-in link is
                        on the way.
                      </p>
                    )}
                  </form>
                ) : null}

                {sellerMethod === 'passcode' ? (
                  <form onSubmit={handleSellerPasscodeSubmit} className="space-y-4">
                    <p className="ui-hint">
                      Use the passcode you set from Account → Passcode after
                      signing in (magic link works for the first time).
                    </p>
                    <div className="ui-field">
                      <label htmlFor="seller-passcode-email" className="ui-label">
                        Email
                      </label>
                      <input
                        id="seller-passcode-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="ui-input"
                        placeholder="seller@example.com"
                      />
                    </div>
                    <div className="ui-field">
                      <label htmlFor="seller-passcode" className="ui-label">
                        Passcode
                      </label>
                      <PasswordInput
                        id="seller-passcode"
                        autoComplete="current-password"
                        required
                        value={passcode}
                        onChange={(e) => setPasscode(e.target.value)}
                        placeholder="••••••••"
                      />
                    </div>
                    <Button
                      type="submit"
                      disabled={submitting}
                      className="w-full"
                      size="lg"
                    >
                      {submitting ? 'Signing in…' : 'Continue with passcode'}
                    </Button>
                  </form>
                ) : null}

                {sellerMethod === 'forgot' ? (
                  <form onSubmit={handleForgotSubmit} className="space-y-4">
                    <p className="ui-hint">
                      We’ll email a reset link. After you set a new passcode,
                      sign in here with Passcode or use a magic link.
                    </p>
                    <div className="ui-field">
                      <label htmlFor="seller-forgot-email" className="ui-label">
                        Email
                      </label>
                      <input
                        id="seller-forgot-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="ui-input"
                        placeholder="seller@example.com"
                        disabled={resetSent}
                      />
                    </div>
                    {resetSent ? (
                      <p className="ui-alert-success">
                        If this email is registered, a reset link is on the way.
                      </p>
                    ) : (
                      <Button
                        type="submit"
                        disabled={submitting}
                        className="w-full"
                        size="lg"
                      >
                        {submitting ? 'Sending…' : 'Send reset link'}
                      </Button>
                    )}
                  </form>
                ) : null}
              </div>
            )}

            {error && (
              <p className="ui-alert-danger mt-4" role="alert">
                {error}
              </p>
            )}
          </div>
        </Card>
      </main>
    </div>
  )
}
