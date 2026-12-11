import { describe, expect, it } from 'vitest'
import {
  checkoutCtaLabel,
  checkoutProviderHint,
  isConfirmablePending,
  isGatewayChoice,
  isGatewayPayment,
  paymentDetails,
  paymentMethodLabel,
  requiresProviderConfirm,
} from '@/features/payments/paymentMethods'

describe('paymentMethods', () => {
  it('maps MoMo choices to flutterwave + network', () => {
    expect(paymentDetails('mtn')).toEqual({ method: 'flutterwave', network: 'mtn' })
    expect(paymentDetails('airtel')).toEqual({
      method: 'flutterwave',
      network: 'airtel',
    })
    expect(paymentDetails('manual')).toEqual({ method: 'manual', network: null })
    expect(paymentDetails('crypto')).toEqual({ method: 'crypto', network: null })
  })

  it('treats only flutterwave as gateway choice', () => {
    expect(isGatewayChoice('mtn')).toBe(true)
    expect(isGatewayChoice('manual')).toBe(false)
    expect(isGatewayPayment('flutterwave')).toBe(true)
    expect(isGatewayPayment('stripe')).toBe(false)
  })

  it('labels legacy stripe rows without offering them as choices', () => {
    expect(paymentMethodLabel('stripe', null)).toBe('Card · Stripe (legacy row)')
    expect(paymentMethodLabel('flutterwave', 'mtn')).toBe('MTN MoMo payout')
  })

  it('builds payout CTAs for active rails only', () => {
    expect(checkoutCtaLabel('mtn', 1500)).toContain('MTN MoMo')
    expect(checkoutCtaLabel('manual', null)).toContain('WU')
    expect(checkoutProviderHint('crypto')).toMatch(/company capital/i)
    expect(checkoutCtaLabel('crypto', null)).toMatch(/Convert to capital/i)
  })

  it('blocks staff confirm on provider rails including legacy stripe and crypto', () => {
    expect(requiresProviderConfirm('flutterwave')).toBe(true)
    expect(requiresProviderConfirm('stripe')).toBe(true)
    expect(requiresProviderConfirm('manual')).toBe(false)
    expect(isConfirmablePending('pending', 'stripe')).toBe(false)
    expect(isConfirmablePending('pending', 'crypto')).toBe(false)
    expect(isConfirmablePending('pending_manual', 'manual')).toBe(true)
  })
})
