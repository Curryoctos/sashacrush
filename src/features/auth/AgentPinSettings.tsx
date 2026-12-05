import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'

interface AgentPinSettingsProps {
  onClose?: () => void
  compact?: boolean
}

function rpcMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) return message
  }
  return fallback
}

export function AgentPinSettings({ onClose, compact }: AgentPinSettingsProps) {
  const { user } = useAuth()
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [hasPin, setHasPin] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const { data, error: rpcError } = await supabase.rpc('own_agent_has_pin')
      if (cancelled) return
      if (rpcError) {
        setHasPin(false)
        return
      }
      setHasPin(data === true)
    })()
    return () => {
      cancelled = true
    }
  }, [saved])

  if (!user || user.role !== 'agent') {
    return null
  }

  const handleSave = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setSaved(false)
    const next = pin.trim()
    if (next.length < 4 || next.length > 12) {
      setError('PIN must be 4–12 characters.')
      return
    }
    if (next !== confirm.trim()) {
      setError('PINs do not match.')
      return
    }

    setBusy(true)
    try {
      const { error: rpcError } = await supabase.rpc('set_agent_pin', {
        p_user_id: user.id,
        p_pin: next,
      })
      if (rpcError) {
        throw rpcError
      }
      setPin('')
      setConfirm('')
      setSaved(true)
      setHasPin(true)
    } catch (err) {
      setError(rpcMessage(err, 'Could not save PIN.'))
    } finally {
      setBusy(false)
    }
  }

  const handleClear = async () => {
    setError(null)
    setSaved(false)
    setBusy(true)
    try {
      const { error: rpcError } = await supabase.rpc('clear_agent_pin', {
        p_user_id: user.id,
      })
      if (rpcError) {
        throw rpcError
      }
      setHasPin(false)
      setSaved(true)
    } catch (err) {
      setError(rpcMessage(err, 'Could not clear PIN.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div>
        <p className="text-[13px] font-medium text-ink">Quick PIN</p>
        <p className="mt-1 text-[12px] text-muted">
          You set this yourself for faster sign-in. Your full password still
          works.
          {hasPin === true ? ' A PIN is currently set.' : null}
          {hasPin === false ? ' No PIN set yet.' : null}
        </p>
      </div>

      <form className="space-y-3" onSubmit={(e) => void handleSave(e)}>
        <div className="ui-field">
          <label htmlFor="agent-self-pin" className="ui-label">
            {hasPin ? 'New PIN' : 'PIN'}
          </label>
          <PasswordInput
            id="agent-self-pin"
            autoComplete="new-password"
            inputMode="numeric"
            required
            minLength={4}
            maxLength={12}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="4–12 characters"
            disabled={busy}
          />
        </div>
        <div className="ui-field">
          <label htmlFor="agent-self-pin-confirm" className="ui-label">
            Confirm PIN
          </label>
          <PasswordInput
            id="agent-self-pin-confirm"
            autoComplete="new-password"
            inputMode="numeric"
            required
            minLength={4}
            maxLength={12}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Repeat PIN"
            disabled={busy}
          />
        </div>
        {error ? (
          <p className="ui-alert-danger" role="alert">
            {error}
          </p>
        ) : null}
        {saved && !error ? (
          <p className="ui-alert-success">PIN updated.</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Saving…' : hasPin ? 'Update PIN' : 'Set PIN'}
          </Button>
          {hasPin ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void handleClear()}
            >
              Remove PIN
            </Button>
          ) : null}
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
