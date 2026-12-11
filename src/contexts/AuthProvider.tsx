import type { ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AuthContext, type AuthContextValue } from '@/contexts/auth-context'
import {
  clearPasswordRecovery,
  markPasswordRecovery,
  readRecoveryFlag,
} from '@/lib/authCallback'
import { invokeEdgeFunction } from '@/lib/invokeEdgeFunction'
import { supabase } from '@/lib/supabase'
import type { AuthUser, UserRole } from '@/types'

interface AuthProviderProps {
  children: ReactNode
}

async function fetchProfile(session: Session): Promise<AuthUser | null> {
  const { data, error } = await supabase
    .from('users')
    .select(
      'id, email, role, is_active, must_reset_password, temp_password_expires_at',
    )
    .eq('id', session.user.id)
    .single()

  if (error || !data) {
    return null
  }

  if (data.is_active === false) {
    return null
  }

  return {
    id: data.id,
    email: data.email,
    role: data.role as UserRole,
    mustResetPassword: data.must_reset_password === true,
    tempPasswordExpiresAt: data.temp_password_expires_at ?? null,
  }
}

function tempPasswordExpired(profile: AuthUser): boolean {
  if (!profile.mustResetPassword || !profile.tempPasswordExpiresAt) {
    return false
  }
  return new Date(profile.tempPasswordExpiresAt).getTime() < Date.now()
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [authReady, setAuthReady] = useState(false)
  const [needsPasswordSetup, setNeedsPasswordSetup] = useState(readRecoveryFlag)

  // Listen for session changes — must stay synchronous (no await / Supabase calls here).
  // Async work inside onAuthStateChange deadlocks signInWithPassword and getSession.
  useEffect(() => {
    let mounted = true

    void supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      if (!mounted) {
        return
      }
      setSession(initialSession)
      setAuthReady(true)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') {
        markPasswordRecovery()
        setNeedsPasswordSetup(true)
      }
      if (event === 'SIGNED_IN' && readRecoveryFlag()) {
        setNeedsPasswordSetup(true)
      }
      if (event === 'SIGNED_OUT') {
        // Email-link flows call local signOut before swapping sessions.
        // Only clear recovery when the flag is already gone (explicit signOut /
        // successful password update clears it before this event).
        setNeedsPasswordSetup(readRecoveryFlag())
      }
      setSession(nextSession)
      setAuthReady(true)
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

  // Load profile whenever the session changes — outside the auth listener.
  useEffect(() => {
    if (!authReady) {
      return
    }

    let cancelled = false

    void (async () => {
      setIsLoading(true)

      if (!session) {
        if (!cancelled) {
          setUser(null)
          setIsLoading(false)
        }
        return
      }

      const profile = await fetchProfile(session)

      if (cancelled) {
        return
      }

      if (!profile) {
        await supabase.auth.signOut()
        setUser(null)
      } else if (tempPasswordExpired(profile)) {
        await supabase.auth.signOut()
        setUser(null)
        setNeedsPasswordSetup(false)
      } else {
        setUser(profile)
        if (profile.mustResetPassword || readRecoveryFlag()) {
          markPasswordRecovery()
          setNeedsPasswordSetup(true)
        }
      }

      setIsLoading(false)
    })()

    return () => {
      cancelled = true
    }
  }, [session, authReady])

  const signIn = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (error) {
      throw error
    }

    if (!data.session) {
      throw new Error('Sign-in succeeded but no session was returned.')
    }

    const profile = await fetchProfile(data.session)
    if (!profile) {
      await supabase.auth.signOut()
      throw new Error(
        'Your account is not provisioned or has been deactivated. Contact an administrator.',
      )
    }

    if (tempPasswordExpired(profile)) {
      await supabase.auth.signOut()
      throw new Error(
        'Temporary password expired. Ask an administrator to issue a new one.',
      )
    }

    setSession(data.session)
    setUser(profile)
    if (profile.mustResetPassword) {
      markPasswordRecovery()
      setNeedsPasswordSetup(true)
    }
    setIsLoading(false)
    return profile
  }, [])

  const signInWithPin = useCallback(async (email: string, pin: string) => {
    await supabase.auth.signOut({ scope: 'local' })

    const result = await invokeEdgeFunction<{
      token_hash?: string
      type?: string
    }>('sign-in-with-pin', { email: email.trim().toLowerCase(), pin }, 'PIN sign-in failed.')

    if (!result.token_hash) {
      throw new Error('PIN sign-in failed. Check your PIN and try again.')
    }

    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: result.token_hash,
      type: 'magiclink',
    })

    if (error) {
      throw error
    }

    if (!data.session) {
      throw new Error('PIN sign-in succeeded but no session was returned.')
    }

    const profile = await fetchProfile(data.session)
    if (!profile || profile.role !== 'agent') {
      await supabase.auth.signOut()
      throw new Error('PIN sign-in is for agent accounts only.')
    }

    setSession(data.session)
    setUser(profile)
    if (profile.mustResetPassword) {
      markPasswordRecovery()
      setNeedsPasswordSetup(true)
    }
    setIsLoading(false)
    return profile
  }, [])

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut()
    if (error) {
      throw error
    }
    clearPasswordRecovery()
    setNeedsPasswordSetup(false)
    setSession(null)
    setUser(null)
  }, [])

  const signInWithMagicLink = useCallback(async (email: string) => {
    await invokeEdgeFunction(
      'request-seller-magic-link',
      { email: email.trim().toLowerCase() },
      'Could not send magic link.',
    )
  }, [])

  const requestPasswordReset = useCallback(async (email: string) => {
    const redirectTo = `${window.location.origin}/auth/callback`
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo,
    })
    if (error) {
      throw error
    }
  }, [])

  const updatePassword = useCallback(async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) {
      throw error
    }
    await supabase.rpc('clear_own_must_reset_password')
    clearPasswordRecovery()
    setNeedsPasswordSetup(false)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      role: user?.role ?? null,
      isLoading,
      needsPasswordSetup,
      signIn,
      signInWithPin,
      signOut,
      signInWithMagicLink,
      requestPasswordReset,
      updatePassword,
    }),
    [
      user,
      isLoading,
      needsPasswordSetup,
      signIn,
      signInWithPin,
      signOut,
      signInWithMagicLink,
      requestPasswordReset,
      updatePassword,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
