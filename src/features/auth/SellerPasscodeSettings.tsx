import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'

const MIN_PASSCODE = 8

interface SellerPasscodeSettingsProps {
  onClose?: () => void
  compact?: boolean
}

/**
 * Sellers own their sign-in passcode (same as auth password).
 * Requires current passcode before rotation.
 */
export function SellerPasscodeSettings({
  onClose,
  compact,
}: SellerPasscodeSettingsProps) {
  const { user, updatePassword } = useAuth()
  const [current, setCurrent] = useState('')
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
    const currentTrim = current.trim()
    const next = passcode.trim()
    if (currentTrim.length < 1) {
      setError('Enter your current passcode.')
      return
    }
    if (next.length < MIN_PASSCODE) {
      setError(`Passcode must be at least ${MIN_PASSCODE} characters.`)
      return
    }
    if (next !== confirm.trim()) {
      setError('Passcodes do not match.')
      return
    }
    if (next === currentTrim) {
      setError('Choose a different passcode from the current one.')
      return
    }

    setBusy(true)
    try {
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentTrim,
      })
      if (verifyError) {
        throw new Error('Current passcode is incorrect.')
      }
      await updatePassword(next)
      setCurrent('')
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
          <label htmlFor="seller-current-passcode" className="ui-label">
            Current passcode
          </label>
          <PasswordInput
            id="seller-current-passcode"
            autoComplete="current-password"
            required
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="ui-field">
          <label htmlFor="seller-self-passcode" className="ui-label">
            New passcode
          </label>
          <PasswordInput
            id="seller-self-passcode"
            autoComplete="new-password"
            required
            minLength={MIN_PASSCODE}
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder={`At least ${MIN_PASSCODE} characters`}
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
            minLength={MIN_PASSCODE}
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
