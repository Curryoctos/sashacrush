import { describe, expect, it } from 'vitest'
import {
  isStaffMfaRole,
  isValidTotpCode,
  normalizeTotpCode,
  resolveStaffMfaDecision,
} from '@/features/auth/mfaPolicy'

describe('normalizeTotpCode / isValidTotpCode', () => {
  it('strips non-digits and caps at 6', () => {
    expect(normalizeTotpCode('12 34-56')).toBe('123456')
    expect(normalizeTotpCode('123456789')).toBe('123456')
    expect(normalizeTotpCode('abc')).toBe('')
  })

  it('accepts only exact 6-digit codes', () => {
    expect(isValidTotpCode('123456')).toBe(true)
    expect(isValidTotpCode('12 34 56')).toBe(true)
    expect(isValidTotpCode('12345')).toBe(false)
    expect(isValidTotpCode('1234567')).toBe(false)
    expect(isValidTotpCode('abcdef')).toBe(false)
  })
})

describe('isStaffMfaRole', () => {
  it('covers admin, agent, executive only', () => {
    expect(isStaffMfaRole('admin')).toBe(true)
    expect(isStaffMfaRole('agent')).toBe(true)
    expect(isStaffMfaRole('executive')).toBe(true)
    expect(isStaffMfaRole('seller')).toBe(false)
    expect(isStaffMfaRole('community')).toBe(false)
    expect(isStaffMfaRole(null)).toBe(false)
  })
})

describe('resolveStaffMfaDecision', () => {
  const base = {
    required: true,
    role: 'admin' as const,
    pathname: '/admin/dashboard',
    setupPath: '/admin/mfa-setup',
    challengePath: '/admin/mfa-challenge',
    hasVerifiedTotp: true,
    needsChallenge: false,
    statusError: false,
  }

  it('passes when MFA is not required', () => {
    expect(resolveStaffMfaDecision({ ...base, required: false }).kind).toBe(
      'pass',
    )
  })

  it('passes for non-staff roles', () => {
    expect(
      resolveStaffMfaDecision({ ...base, role: 'seller' }).kind,
    ).toBe('pass')
  })

  it('fails closed on status errors off the MFA pages', () => {
    const decision = resolveStaffMfaDecision({
      ...base,
      statusError: true,
    })
    expect(decision.kind).toBe('blocked')
  })

  it('allows MFA pages even when status errored so recovery UI can load', () => {
    expect(
      resolveStaffMfaDecision({
        ...base,
        pathname: '/admin/mfa-setup',
        statusError: true,
      }).kind,
    ).toBe('pass')
  })

  it('sends unverified staff to setup', () => {
    expect(
      resolveStaffMfaDecision({
        ...base,
        hasVerifiedTotp: false,
        needsChallenge: false,
      }).kind,
    ).toBe('setup')
  })

  it('sends enrolled AAL1 staff to challenge', () => {
    expect(
      resolveStaffMfaDecision({
        ...base,
        hasVerifiedTotp: true,
        needsChallenge: true,
      }).kind,
    ).toBe('challenge')
  })

  it('passes enrolled AAL2 staff', () => {
    expect(resolveStaffMfaDecision(base).kind).toBe('pass')
  })

  it('stays loading while factor state is unknown', () => {
    expect(
      resolveStaffMfaDecision({
        ...base,
        hasVerifiedTotp: null,
        needsChallenge: null,
      }).kind,
    ).toBe('loading')
  })

  it('does not redirect away from the setup page', () => {
    expect(
      resolveStaffMfaDecision({
        ...base,
        pathname: '/admin/mfa-setup',
        hasVerifiedTotp: false,
      }).kind,
    ).toBe('pass')
  })
})
