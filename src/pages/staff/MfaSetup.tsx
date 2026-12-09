import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { isStaffMfaRequired, normalizeTotpCode } from '@/features/auth/mfaPolicy'
import {
  enrollTotpFactor,
  useMfaStatus,
  verifyTotpEnrollment,
} from '@/features/auth/useMfa'
import { notifySuccess } from '@/features/notifications/useNotifications'
import { useAuth } from '@/hooks/useAuth'
import { ROLE_DASHBOARD_PATH } from '@/types'

interface StaffMfaSetupPageProps {
  backPath: string
}

export function StaffMfaSetupPage({ backPath }: StaffMfaSetupPageProps) {
  const navigate = useNavigate()
  const { user, signOut } = useAuth()
  const { hasVerifiedTotp, refresh } = useMfaStatus()
  const required = isStaffMfaRequired()
  const [factorId, setFactorId] = useState<string | null>(null)
  const [qrCode, setQrCode] = useState<string | null>(null)
  const [secret, setSecret] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isStarting, setIsStarting] = useState(false)

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (hasVerifiedTotp && user) {
      navigate(ROLE_DASHBOARD_PATH[user.role], { replace: true })
    }
  }, [hasVerifiedTotp, navigate, user])

  const startEnrollment = async () => {
    setError(null)
    setIsStarting(true)
    try {
      const enrollment = await enrollTotpFactor()
      setFactorId(enrollment.factorId)
      setQrCode(enrollment.qrCode)
      setSecret(enrollment.secret)
    } catch (enrollError) {
      setError(
        enrollError instanceof Error
          ? enrollError.message
          : 'MFA enrollment is unavailable. Enable Authenticator MFA in Supabase Auth settings.',
      )
    } finally {
      setIsStarting(false)
    }
  }

  const handleVerify = async (event: FormEvent) => {
    event.preventDefault()
    if (!factorId) {
      return
    }

    setIsSubmitting(true)
    setError(null)

    try {
      await verifyTotpEnrollment(factorId, code)
      await refresh()
      notifySuccess('Two-factor authentication enabled.')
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
        Set up two-factor authentication
      </h1>
      <p className="mt-3 text-[13px] text-muted">
        Staff accounts use an authenticator app (Google Authenticator, Authy,
        1Password, etc.) before opening deal and payment portals.
        {required
          ? ' This step is required before you can continue.'
          : null}
      </p>

      {!factorId ? (
        <Button
          className="mt-6"
          disabled={isStarting}
          onClick={() => void startEnrollment()}
        >
          {isStarting ? 'Preparing…' : 'Start MFA setup'}
        </Button>
      ) : null}

      {qrCode ? (
        <form className="mt-6 space-y-4" onSubmit={(e) => void handleVerify(e)}>
          <img src={qrCode} alt="MFA QR code" className="mx-auto h-48 w-48" />
          {secret ? (
            <p className="text-center text-xs text-muted">
              Manual entry secret:{' '}
              <code className="rounded bg-surface px-1 text-ink">{secret}</code>
            </p>
          ) : null}
          <div>
            <label htmlFor="mfa-code" className="ui-label">
              Verification code
            </label>
            <input
              id="mfa-code"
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
            disabled={isSubmitting || code.length < 6}
          >
            {isSubmitting ? 'Verifying…' : 'Verify and enable'}
          </Button>
        </form>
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
