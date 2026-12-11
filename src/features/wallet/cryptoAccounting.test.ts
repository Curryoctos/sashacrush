import { describe, expect, it } from 'vitest'
import { CRYPTO_ASSET_LABELS } from '@/features/wallet/constants'
import { cryptoTypeForDb } from '@/features/wallet/sendTransfer'

describe('cryptoTypeForDb', () => {
  it('stores BTC UI asset as WBTC on-chain type', () => {
    expect(cryptoTypeForDb('BTC')).toBe('WBTC')
    expect(cryptoTypeForDb('ETH')).toBe('ETH')
    expect(cryptoTypeForDb('USDT')).toBe('USDT')
  })
})

describe('CRYPTO_ASSET_LABELS', () => {
  it('labels BTC as WBTC on Ethereum', () => {
    expect(CRYPTO_ASSET_LABELS.BTC).toMatch(/WBTC/)
  })
})
