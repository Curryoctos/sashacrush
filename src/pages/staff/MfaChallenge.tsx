import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { isStaffMfaRequired, normalizeTotpCode } from '@/features/auth/mfaPolicy'
import {
  challengeAndVerifyTotp,
  getVerifiedTotpFactorId,
  useMfaAssurance,
} from '@/features/auth/useMfa'
import { notifySuccess } from '@/features/notifications/useNotifications'
import { useAuth } from '@/hooks/useAuth'
import { ROLE_DASHBOARD_PATH } from '@/types'

interface StaffMfaChallengePageProps {
  backPath: string
}

export function StaffMfaChallengePage({
  backPath,
}: StaffMfaChallengePageProps) {
  const navigate = useNavigate()
  const { user, signOut } = useAuth()
  const { needsChallenge, refresh } = useMfaAssurance()
  const required = isStaffMfaRequired()
  const [factorId, setFactorId] = useState<string | null>(null)
  const [factorError, setFactorError] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const id = await getVerifiedTotpFactorId()
        if (cancelled) return
        setFactorId(id)
        if (!id) {
          setFactorError(
            'No authenticator is enrolled on this account. Set up MFA first.',
          )
        }
      } catch (err) {
        if (cancelled) return
        setFactorError(
          err instanceof Error
            ? err.message
            : 'Could not load authenticator factors.',
        )
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (needsChallenge === false && user) {
      navigate(ROLE_DASHBOARD_PATH[user.role], { replace: true })
    }
  }, [needsChallenge, navigate, user])

  const handleVerify = async (event: FormEvent) => {
    event.preventDefault()
    if (!factorId) {
      return
    }

    setIsSubmitting(true)
    setError(null)

    try {
      await challengeAndVerifyTotp(factorId, code)
      await refresh()
      notifySuccess('Two-factor authentication verified.')
      if (user) {
        navigate(ROLE_DASHBOARD_PATH[user.role], { replace: true })
      }
    } catch (verifyError) {
      setError(
        verifyError instanceof Error
          ? verifyError.message
          : 'Invalid verification code.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Card padding="lg">
      <h1 className="text-[28px] font-semibold tracking-tight text-ink">
        Verify your identity
      </h1>
      <p className="mt-3 text-[13px] text-muted">
        Enter the 6-digit code from your authenticator app to continue.
      </p>

      <form className="mt-6 space-y-4" onSubmit={(e) => void handleVerify(e)}>
        <div>
          <label htmlFor="mfa-challenge-code" className="ui-label">
            Verification code
          </label>
          <input
            id="mfa-challenge-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(normalizeTotpCode(event.target.value))}
            className="ui-input mt-1.5"
            placeholder="123456"
            required
          />
        </div>

        <Button
          type="submit"
          disabled={isSubmitting || code.length < 6 || !factorId}
        >
          {isSubmitting ? 'Verifying…' : 'Verify and continue'}
        </Button>
      </form>

      {factorError ? (
        <p className="ui-alert-danger mt-4" role="alert">
          {factorError}
        </p>
      ) : null}

      {error ? (
        <p className="ui-alert-danger mt-4" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-6 flex flex-wrap gap-3 text-sm">
        {required ? (
          <button
            type="button"
            className="font-medium text-muted hover:text-ink"
            onClick={() => void signOut()}
          >
            Sign out
          </button>
        ) : (
          <button
            type="button"
            className="font-medium text-muted hover:text-ink"
            onClick={() => navigate(backPath)}
          >
            Back to dashboard
          </button>
        )}
      </div>
    </Card>
  )
}
