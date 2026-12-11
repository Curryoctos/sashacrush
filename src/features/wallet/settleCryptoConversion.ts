import { cryptoTypeForDb, sendTreasuryTransfer } from '@/features/wallet/sendTransfer'
import type { CryptoAsset } from '@/features/wallet/constants'
import { extractEdgeFunctionError } from '@/lib/edgeFunctionError'
import { supabase } from '@/lib/supabase'
import type { BrowserProvider } from 'ethers'

export interface SettleCryptoConversionInput {
  provider: BrowserProvider
  userId: string
  projectId: string
  /** Optional land linkage for land_acquisition projects. */
  landId?: string | null
  depositNote: string
  asset: CryptoAsset
  cryptoAmount: number
  /** Client lock-time rates — audit only; server recomputes capital USD. */
  cryptoUsdRate: number
  usdToUgxRate: number
  treasuryAddress: string
  chainId: number
}

export interface SettleCryptoConversionResult {
  depositId: string
  txHash: string
  amountUsd: number
  amountUgx: number
  alreadyVerified: boolean
  recovered: boolean
}

/**
 * C-09: wallet transfer to treasury → server on-chain verify → capital deposit.
 * Does NOT create a seller payment or receipt. Pay sellers via MoMo/wire after capital is funded.
 * Private keys never leave the device.
 */
export async function settleCryptoConversion(
  input: SettleCryptoConversionInput,
): Promise<SettleCryptoConversionResult> {
  const note = input.depositNote.replace(/\s+/g, ' ').trim()
  if (note.length < 3) {
    throw new Error('Enter a deposit note (at least 3 characters).')
  }

  const { txHash, fromAddress } = await sendTreasuryTransfer({
    provider: input.provider,
    asset: input.asset,
    amount: input.cryptoAmount,
    treasuryAddress: input.treasuryAddress,
    expectedChainId: input.chainId,
  })

  // Best-effort local ledger row before server verify (recovery if edge call fails).
  const { error: cryptoError } = await supabase.from('transactions_crypto').insert({
    payment_id: null,
    wallet_address: fromAddress,
    crypto_type: cryptoTypeForDb(input.asset),
    crypto_amount: input.cryptoAmount,
    usd_rate: input.cryptoUsdRate,
    ugx_rate: input.usdToUgxRate,
    tx_hash: txHash,
    chain_id: input.chainId,
    status: 'submitted',
    purpose: 'treasury_deposit',
    project_id: input.projectId,
    note,
    to_address: input.treasuryAddress,
    created_by: input.userId,
  })

  if (cryptoError) {
    // Unique tx_hash → recovery path below still works.
    const isDuplicate =
      cryptoError.code === '23505' ||
      cryptoError.message.toLowerCase().includes('duplicate')
    if (!isDuplicate) {
      throw new Error(
        cryptoError.message ||
          `On-chain transfer succeeded (${txHash}) but ledger insert failed. Use Recover with this hash.`,
      )
    }
  }

  return verifyCryptoDepositOnServer({
    txHash,
    asset: input.asset,
    expectedCryptoAmount: input.cryptoAmount,
    projectId: input.projectId,
    note,
    walletAddress: fromAddress,
    clientUsdRate: input.cryptoUsdRate,
    clientUgxRate: input.usdToUgxRate,
    chainId: input.chainId,
  })
}

/** Re-verify an existing hash after a DB/edge failure (tx already on-chain). */
export async function recoverCryptoDeposit(input: {
  txHash: string
  asset: CryptoAsset
  expectedCryptoAmount: number
  projectId?: string | null
  note?: string | null
  walletAddress?: string | null
  cryptoUsdRate?: number
  usdToUgxRate?: number
  chainId?: number
}): Promise<SettleCryptoConversionResult> {
  return verifyCryptoDepositOnServer({
    txHash: input.txHash,
    asset: input.asset,
    expectedCryptoAmount: input.expectedCryptoAmount,
    projectId: input.projectId ?? null,
    note: input.note ?? null,
    walletAddress: input.walletAddress ?? null,
    clientUsdRate: input.cryptoUsdRate ?? null,
    clientUgxRate: input.usdToUgxRate ?? null,
    chainId: input.chainId ?? 1,
    recoverOnly: true,
  })
}

async function verifyCryptoDepositOnServer(input: {
  txHash: string
  asset: CryptoAsset
  expectedCryptoAmount: number
  projectId: string | null
  note: string | null
  walletAddress: string | null
  clientUsdRate: number | null
  clientUgxRate: number | null
  chainId: number
  recoverOnly?: boolean
}): Promise<SettleCryptoConversionResult> {
  const { data, error } = await supabase.functions.invoke('verify-crypto-deposit', {
    body: {
      txHash: input.txHash,
      asset: input.asset,
      expectedCryptoAmount: input.expectedCryptoAmount,
      projectId: input.projectId,
      note: input.note,
      walletAddress: input.walletAddress,
      clientUsdRate: input.clientUsdRate,
      clientUgxRate: input.clientUgxRate,
      chainId: input.chainId,
      recoverOnly: input.recoverOnly ?? false,
    },
  })

  if (
    data &&
    typeof data === 'object' &&
    'success' in data &&
    data.success &&
    'depositId' in data &&
    'txHash' in data
  ) {
    return {
      depositId: String(data.depositId),
      txHash: String(data.txHash),
      amountUsd: Number('amountUsd' in data ? data.amountUsd : 0),
      amountUgx: Number('amountUgx' in data ? data.amountUgx : 0),
      alreadyVerified: Boolean(
        'alreadyVerified' in data ? data.alreadyVerified : false,
      ),
      recovered: Boolean('recovered' in data ? data.recovered : false),
    }
  }

  throw new Error(
    await extractEdgeFunctionError(
      error,
      data,
      `On-chain transfer may have succeeded (${input.txHash}). Use Recover with this hash if the deposit was not recorded.`,
    ),
  )
}
