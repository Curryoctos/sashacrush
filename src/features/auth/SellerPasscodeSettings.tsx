import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { useAuth } from '@/hooks/useAuth'

interface SellerPasscodeSettingsProps {
  onClose?: () => void
  compact?: boolean
}

/**
 * Sellers own their sign-in passcode (same as auth password).
 * Works after magic-link or passcode sign-in — no admin required.
 */
export function SellerPasscodeSettings({
  onClose,
  compact,
}: SellerPasscodeSettingsProps) {
  const { user, updatePassword } = useAuth()
  const [passcode, setPasscode] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  if (!user || user.role !== 'seller') {
    return null
  }

  const handleSave = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setSaved(false)
    const next = passcode.trim()
    if (next.length < 4) {
      setError('Passcode must be at least 4 characters.')
      return
    }
    if (next !== confirm.trim()) {
      setError('Passcodes do not match.')
      return
    }

    setBusy(true)
    try {
      await updatePassword(next)
      setPasscode('')
      setConfirm('')
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save passcode.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div>
        <p className="text-[13px] font-medium text-ink">Sign-in passcode</p>
        <p className="mt-1 text-[12px] text-muted">
          You set this yourself for passcode sign-in. Magic link still works.
        </p>
      </div>

      <form className="space-y-3" onSubmit={(e) => void handleSave(e)}>
        <div className="ui-field">
          <label htmlFor="seller-self-passcode" className="ui-label">
            New passcode
          </label>
          <PasswordInput
            id="seller-self-passcode"
            autoComplete="new-password"
            required
            minLength={4}
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder="At least 4 characters"
            disabled={busy}
          />
        </div>
        <div className="ui-field">
          <label htmlFor="seller-self-passcode-confirm" className="ui-label">
            Confirm passcode
          </label>
          <PasswordInput
            id="seller-self-passcode-confirm"
            autoComplete="new-password"
            required
            minLength={4}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Repeat passcode"
            disabled={busy}
          />
        </div>
        {error ? (
          <p className="ui-alert-danger" role="alert">
            {error}
          </p>
        ) : null}
        {saved && !error ? (
          <p className="ui-alert-success">Passcode updated.</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Saving…' : 'Save passcode'}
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
