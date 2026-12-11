import type { UserRole } from '@/types'

const STAFF_ROLES: UserRole[] = ['admin', 'agent', 'executive']

/**
 * Staff MFA is required in production builds by default.
 * Override with VITE_STAFF_MFA_REQUIRED=true|false.
 */
export function isStaffMfaRequired(): boolean {
  const raw = import.meta.env.VITE_STAFF_MFA_REQUIRED
  if (raw !== undefined && String(raw).trim() !== '') {
    return String(raw).toLowerCase() === 'true'
  }
  return Boolean(import.meta.env.PROD)
}

export function isStaffMfaRole(role: UserRole | null | undefined): boolean {
  return Boolean(role && STAFF_ROLES.includes(role))
}

export function normalizeTotpCode(value: string): string {
  return value.replace(/\D/g, '').slice(0, 6)
}

export function isValidTotpCode(value: string): boolean {
  // Do not reuse normalizeTotpCode — that truncates; validity must be exactly 6 digits.
  return /^\d{6}$/.test(value.replace(/\D/g, ''))
}

export type StaffMfaDecision =
  | { kind: 'pass' }
  | { kind: 'loading' }
  | { kind: 'setup' }
  | { kind: 'challenge' }
  | { kind: 'blocked'; reason: string }

export function resolveStaffMfaDecision(input: {
  required: boolean
  role: UserRole | null
  pathname: string
  setupPath: string
  challengePath: string
  hasVerifiedTotp: boolean | null
  needsChallenge: boolean | null
  statusError: boolean
}): StaffMfaDecision {
  if (!input.required) {
    return { kind: 'pass' }
  }

  if (!input.role || !isStaffMfaRole(input.role)) {
    return { kind: 'pass' }
  }

  const onSetup = input.pathname === input.setupPath
  const onChallenge = input.pathname === input.challengePath

  if (input.statusError) {
    if (onSetup || onChallenge) {
      return { kind: 'pass' }
    }
    return {
      kind: 'blocked',
      reason:
        'Could not verify two-factor status. Check your connection, then try again or sign out.',
    }
  }

  if (input.hasVerifiedTotp === null || input.needsChallenge === null) {
    return { kind: 'loading' }
  }

  if (onSetup || onChallenge) {
    return { kind: 'pass' }
  }

  if (!input.hasVerifiedTotp) {
    return { kind: 'setup' }
  }

  if (input.needsChallenge) {
    return { kind: 'challenge' }
  }

  return { kind: 'pass' }
}
