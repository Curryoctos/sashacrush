import { supabase } from '@/lib/supabase'
import type { EmailOtpType } from '@supabase/supabase-js'

export const PASSWORD_RECOVERY_KEY = 'sc_password_recovery'

export function markPasswordRecovery(): void {
  try {
    sessionStorage.setItem(PASSWORD_RECOVERY_KEY, '1')
  } catch {
    // ignore
  }
}

export function clearPasswordRecovery(): void {
  try {
    sessionStorage.removeItem(PASSWORD_RECOVERY_KEY)
  } catch {
    // ignore
  }
}

export function readRecoveryFlag(): boolean {
  try {
    if (typeof window === 'undefined') return false
    if (sessionStorage.getItem(PASSWORD_RECOVERY_KEY) === '1') return true
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    if (hash.get('type') === 'recovery') return true
    const query = new URLSearchParams(window.location.search)
    if (query.get('type') === 'recovery') return true
  } catch {
    // ignore
  }
  return false
}

/** Persist recovery intent as early as the module loads (before React mounts). */
export function captureRecoveryIntentFromUrl(): void {
  if (typeof window === 'undefined') return
  try {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const query = new URLSearchParams(window.location.search)
    const type = query.get('type') ?? hash.get('type')
    if (type === 'recovery') {
      markPasswordRecovery()
    }
  } catch {
    // ignore
  }
}

captureRecoveryIntentFromUrl()

const OTP_TYPES = new Set<string>([
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
])

function asOtpType(value: string | null): EmailOtpType | null {
  if (!value || !OTP_TYPES.has(value)) return null
  return value as EmailOtpType
}

/**
 * Consume email-link credentials from the current URL.
 * Clears any prior local session first so a stale admin session cannot stick.
 */
export async function consumeAuthCallbackUrl(): Promise<{
  type: EmailOtpType | 'session' | null
  error: string | null
}> {
  const query = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))

  const tokenHash = query.get('token_hash') ?? hash.get('token_hash')
  const type = asOtpType(query.get('type') ?? hash.get('type'))
  const code = query.get('code')
  const accessToken = hash.get('access_token')
  const refreshToken = hash.get('refresh_token')

  // Capture recovery intent before local sign-out (SIGNED_OUT must not wipe it).
  const pendingRecovery =
    type === 'recovery' || asOtpType(hash.get('type')) === 'recovery'
  if (pendingRecovery) {
    markPasswordRecovery()
  }

  // Drop whatever was signed in before this link (fixes magic-link → wrong user).
  await supabase.auth.signOut({ scope: 'local' })

  if (pendingRecovery) {
    markPasswordRecovery()
  }

  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    })
    if (error) {
      return { type, error: error.message }
    }
    if (type === 'recovery') {
      markPasswordRecovery()
    }
    return { type, error: null }
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (error) {
      return { type: 'session', error: error.message }
    }
    // Recovery PKCE codes emit PASSWORD_RECOVERY; keep flag if already set.
    if (readRecoveryFlag()) {
      markPasswordRecovery()
      return { type: 'recovery', error: null }
    }
    return { type: 'session', error: null }
  }

  if (accessToken && refreshToken) {
    const hashType = asOtpType(hash.get('type'))
    if (hashType === 'recovery') {
      markPasswordRecovery()
    }
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    })
    if (error) {
      return { type: hashType ?? 'session', error: error.message }
    }
    if (hashType === 'recovery') {
      markPasswordRecovery()
    }
    return { type: hashType ?? 'session', error: null }
  }

  return {
    type: null,
    error: 'This sign-in link is missing credentials. Request a new one.',
  }
}
