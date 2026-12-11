import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'

interface ChangePasswordSettingsProps {
  onClose?: () => void
  compact?: boolean
  /** Minimum length (staff/community default 8; sellers use Passcode settings). */
  minLength?: number
  title?: string
  hint?: string
}

export function ChangePasswordSettings({
  onClose,
  compact,
  minLength = 8,
  title = 'Change password',
  hint = 'Use a new password for this account. You will stay signed in.',
}: ChangePasswordSettingsProps) {
  const { user, updatePassword } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  if (!user) {
    return null
  }

  const handleSave = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setSaved(false)

    const currentTrim = current.trim()
    const nextTrim = next.trim()
    if (currentTrim.length < 1) {
      setError('Enter your current password.')
      return
    }
    if (nextTrim.length < minLength) {
      setError(`New password must be at least ${minLength} characters.`)
      return
    }
    if (nextTrim !== confirm.trim()) {
      setError('New passwords do not match.')
      return
    }
    if (nextTrim === currentTrim) {
      setError('Choose a different password from the current one.')
      return
    }

    setBusy(true)
    try {
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentTrim,
      })
      if (verifyError) {
        throw new Error('Current password is incorrect.')
      }
      await updatePassword(nextTrim)
      setCurrent('')
      setNext('')
      setConfirm('')
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div>
        <p className="text-[13px] font-medium text-ink">{title}</p>
        <p className="mt-1 text-[12px] text-muted">{hint}</p>
      </div>

      <form className="space-y-3" onSubmit={(e) => void handleSave(e)}>
        <div className="ui-field">
          <label htmlFor="auth-current-password" className="ui-label">
            Current password
          </label>
          <PasswordInput
            id="auth-current-password"
            autoComplete="current-password"
            required
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="ui-field">
          <label htmlFor="auth-new-password" className="ui-label">
            New password
          </label>
          <PasswordInput
            id="auth-new-password"
            autoComplete="new-password"
            required
            minLength={minLength}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="ui-field">
          <label htmlFor="auth-confirm-password" className="ui-label">
            Confirm new password
          </label>
          <PasswordInput
            id="auth-confirm-password"
            autoComplete="new-password"
            required
            minLength={minLength}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            disabled={busy}
          />
        </div>
        {error ? (
          <p className="ui-alert-danger" role="alert">
            {error}
          </p>
        ) : null}
        {saved && !error ? (
          <p className="ui-alert-success">Password updated.</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Saving…' : 'Update password'}
          </Button>
          {onClose ? (
            <Button type="button" size="sm" variant="ghost" onClick={onClose}>
              Done
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  )
}
