import { useCallback, useEffect, useState } from 'react'
import { normalizeTotpCode, isValidTotpCode } from '@/features/auth/mfaPolicy'
import { supabase } from '@/lib/supabase'

export function useMfaStatus() {
  const [hasVerifiedTotp, setHasVerifiedTotp] = useState<boolean | null>(null)
  const [isChecking, setIsChecking] = useState(true)
  const [error, setError] = useState(false)

  const refresh = useCallback(async () => {
    setIsChecking(true)
    setError(false)
    try {
      const { data, error: listError } = await supabase.auth.mfa.listFactors()
      if (listError) {
        setHasVerifiedTotp(null)
        setError(true)
        return
      }

      const verified = data.totp.some((factor) => factor.status === 'verified')
      setHasVerifiedTotp(verified)
    } catch {
      setHasVerifiedTotp(null)
      setError(true)
    } finally {
      setIsChecking(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return { hasVerifiedTotp, isChecking, error, refresh }
}

export function useMfaAssurance() {
  const [needsChallenge, setNeedsChallenge] = useState<boolean | null>(null)
  const [isChecking, setIsChecking] = useState(true)
  const [error, setError] = useState(false)

  const refresh = useCallback(async () => {
    setIsChecking(true)
    setError(false)
    try {
      const { data, error: aalError } =
        await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      if (aalError) {
        setNeedsChallenge(null)
        setError(true)
        return
      }

      setNeedsChallenge(
        data.currentLevel === 'aal1' && data.nextLevel === 'aal2',
      )
    } catch {
      setNeedsChallenge(null)
      setError(true)
    } finally {
      setIsChecking(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return { needsChallenge, isChecking, error, refresh }
}

export async function getVerifiedTotpFactorId(): Promise<string | null> {
  const { data, error } = await supabase.auth.mfa.listFactors()
  if (error) {
    throw new Error(error.message)
  }

  const factor = data.totp.find((entry) => entry.status === 'verified')
  return factor?.id ?? null
}

/** Drop unfinished enrollments so a fresh QR can be issued. */
export async function clearUnverifiedTotpFactors(): Promise<void> {
  const { data, error } = await supabase.auth.mfa.listFactors()
  if (error) {
    throw new Error(error.message)
  }

  const unfinished = [
    ...data.totp.filter((factor) => factor.status !== 'verified'),
    ...(data.all ?? []).filter(
      (factor) =>
        factor.factor_type === 'totp' && factor.status !== 'verified',
    ),
  ]
  const seen = new Set<string>()

  for (const factor of unfinished) {
    if (seen.has(factor.id)) continue
    seen.add(factor.id)
    const { error: unenrollError } = await supabase.auth.mfa.unenroll({
      factorId: factor.id,
    })
    if (unenrollError) {
      throw new Error(unenrollError.message)
    }
  }
}

export async function enrollTotpFactor(): Promise<{
  factorId: string
  qrCode: string
  secret: string
}> {
  await clearUnverifiedTotpFactors()

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: 'Authenticator app',
  })

  if (error || !data) {
    throw new Error(error?.message ?? 'Could not start MFA enrollment.')
  }

  return {
    factorId: data.id,
    qrCode: data.totp.qr_code,
    secret: data.totp.secret,
  }
}

export async function verifyTotpEnrollment(
  factorId: string,
  code: string,
): Promise<void> {
  await challengeAndVerifyTotp(factorId, code)
}

export async function challengeAndVerifyTotp(
  factorId: string,
  code: string,
): Promise<void> {
  const normalized = normalizeTotpCode(code)
  if (!isValidTotpCode(normalized)) {
    throw new Error('Enter the 6-digit code from your authenticator app.')
  }

  const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
    factorId,
  })

  if (challengeError || !challenge) {
    throw new Error(challengeError?.message ?? 'Could not start MFA verification.')
  }

  const { error: verifyError } = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code: normalized,
  })

  if (verifyError) {
    throw new Error(verifyError.message)
  }
}
