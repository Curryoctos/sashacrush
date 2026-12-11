/// <reference path="../_shared/deno.d.ts" />
import { authErrorResponse, requireAuthenticatedAdmin } from '../_shared/auth.ts'
import {
  fetchServerCryptoRates,
  usdFromCryptoAmount,
} from '../_shared/fetchCryptoRates.ts'
import { handleCorsPreflight, errorResponse, jsonResponse } from '../_shared/http.ts'
import { assertRateLimit, RateLimitError } from '../_shared/rateLimit.ts'
import { createServiceClient } from '../_shared/supabaseAdmin.ts'
import {
  OnChainVerifyError,
  normalizeTxHash,
  onChainAssetFromClient,
  verifyOnChainTransfer,
} from '../_shared/verifyOnChainTransfer.ts'

interface VerifyCryptoDepositPayload {
  txHash?: string
  asset?: string
  /** Human crypto amount the wallet was asked to send (lock-time). */
  expectedCryptoAmount?: number
  projectId?: string | null
  note?: string | null
  walletAddress?: string | null
  /** Client lock-time rates — stored for audit; capital USD uses server rates. */
  clientUsdRate?: number | null
  clientUgxRate?: number | null
  chainId?: number
  /** Recovery: skip creating a new client-side payment; re-verify existing hash. */
  recoverOnly?: boolean
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req)
  if (preflight) return preflight

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405)
  }

  try {
    const admin = await requireAuthenticatedAdmin(req, { requireMoneyMfa: true })
    const supabase = createServiceClient()

    try {
      await assertRateLimit(supabase, `verify-crypto-deposit:${admin.userId}`, 40, 3_600)
    } catch (error) {
      if (error instanceof RateLimitError) {
        return errorResponse(error.message, 429)
      }
      throw error
    }

    const payload = (await req.json()) as VerifyCryptoDepositPayload
    const txHash = normalizeTxHash(payload.txHash ?? '')
    const asset = onChainAssetFromClient(payload.asset ?? '')
    const expectedCryptoAmount = Number(payload.expectedCryptoAmount)
    const projectId = payload.projectId?.trim() || null
    const note = payload.note?.replace(/\s+/g, ' ').trim() || null
    const walletAddress = payload.walletAddress?.trim() || null

    if (!Number.isFinite(expectedCryptoAmount) || expectedCryptoAmount <= 0) {
      return errorResponse('expectedCryptoAmount must be a positive number', 400)
    }

    if (projectId) {
      const { data: project, error: projectError } = await supabase
        .from('projects')
        .select('id')
        .eq('id', projectId)
        .maybeSingle()
      if (projectError || !project) {
        return errorResponse('projectId not found', 400)
      }
    }

    // Idempotent recovery: already-confirmed deposit with this hash.
    const { data: existing } = await supabase
      .from('transactions_crypto')
      .select(
        'id, tx_hash, status, purpose, amount_usd, amount_ugx, crypto_amount, verified_at, confirmations, project_id',
      )
      .eq('tx_hash', txHash)
      .maybeSingle()

    if (existing?.status === 'confirmed' && existing.purpose === 'treasury_deposit') {
      return jsonResponse({
        success: true,
        alreadyVerified: true,
        depositId: existing.id,
        txHash: existing.tx_hash,
        amountUsd: existing.amount_usd,
        amountUgx: existing.amount_ugx,
        cryptoAmount: existing.crypto_amount,
        confirmations: existing.confirmations,
        projectId: existing.project_id,
      })
    }

    const verified = await verifyOnChainTransfer({
      txHash,
      asset,
      expectedAmount: expectedCryptoAmount,
      expectedChainId: payload.chainId ?? 1,
    })

    const rates = await fetchServerCryptoRates()
    const amountUsd = usdFromCryptoAmount(asset, verified.cryptoAmount, rates)
    const amountUgx = amountUsd * rates.usdToUgx
    const cryptoType = asset === 'WBTC' ? 'WBTC' : asset
    const now = new Date().toISOString()

    const row = {
      payment_id: null as string | null,
      wallet_address: walletAddress || verified.fromAddress,
      crypto_type: cryptoType,
      crypto_amount: expectedCryptoAmount,
      verified_crypto_amount: verified.cryptoAmount,
      usd_rate: rates[asset],
      ugx_rate: rates.usdToUgx,
      tx_hash: verified.txHash,
      chain_id: verified.chainId,
      status: 'confirmed',
      purpose: 'treasury_deposit',
      project_id: projectId,
      amount_usd: amountUsd,
      amount_ugx: amountUgx,
      to_address: verified.toAddress,
      note,
      verified_at: now,
      confirmations: verified.confirmations,
      created_by: admin.userId,
    }

    if (existing?.id) {
      const { data: updated, error: updateError } = await supabase
        .from('transactions_crypto')
        .update({
          wallet_address: row.wallet_address,
          crypto_type: row.crypto_type,
          crypto_amount: row.crypto_amount,
          verified_crypto_amount: row.verified_crypto_amount,
          usd_rate: row.usd_rate,
          ugx_rate: row.ugx_rate,
          status: row.status,
          purpose: row.purpose,
          project_id: row.project_id,
          amount_usd: row.amount_usd,
          amount_ugx: row.amount_ugx,
          to_address: row.to_address,
          note: row.note,
          verified_at: row.verified_at,
          confirmations: row.confirmations,
        })
        .eq('id', existing.id)
        .select('id')
        .single()

      if (updateError || !updated) {
        return errorResponse(
          updateError?.message ?? 'Could not update crypto deposit ledger',
          500,
        )
      }

      await writeDepositAudit(supabase, updated.id, admin.userId, {
        txHash: verified.txHash,
        amountUsd,
        recovered: true,
        clientUsdRate: payload.clientUsdRate ?? null,
        clientUgxRate: payload.clientUgxRate ?? null,
        serverRatesAt: rates.fetchedAt,
      })

      return jsonResponse({
        success: true,
        alreadyVerified: false,
        recovered: true,
        depositId: updated.id,
        txHash: verified.txHash,
        amountUsd,
        amountUgx,
        cryptoAmount: verified.cryptoAmount,
        confirmations: verified.confirmations,
        projectId,
      })
    }

    const { data: inserted, error: insertError } = await supabase
      .from('transactions_crypto')
      .insert(row)
      .select('id')
      .single()

    if (insertError || !inserted) {
      return errorResponse(
        insertError?.message ?? 'Could not insert crypto deposit ledger',
        500,
      )
    }

    await writeDepositAudit(supabase, inserted.id, admin.userId, {
      txHash: verified.txHash,
      amountUsd,
      recovered: Boolean(payload.recoverOnly),
      clientUsdRate: payload.clientUsdRate ?? null,
      clientUgxRate: payload.clientUgxRate ?? null,
      serverRatesAt: rates.fetchedAt,
    })

    return jsonResponse({
      success: true,
      alreadyVerified: false,
      depositId: inserted.id,
      txHash: verified.txHash,
      amountUsd,
      amountUgx,
      cryptoAmount: verified.cryptoAmount,
      confirmations: verified.confirmations,
      projectId,
    })
  } catch (error) {
    if (error instanceof OnChainVerifyError) {
      return errorResponse(error.message, error.status)
    }
    const message = error instanceof Error ? error.message : 'Unexpected error'
    const mapped = authErrorResponse(message)
    return errorResponse(mapped.message, mapped.status)
  }
})

async function writeDepositAudit(
  supabase: ReturnType<typeof createServiceClient>,
  depositId: string,
  actorId: string,
  meta: Record<string, unknown>,
): Promise<void> {
  try {
    const { error } = await supabase.rpc('write_audit_log_as', {
      p_actor_id: actorId,
      p_action: 'crypto_treasury_deposit_verified',
      p_entity_type: 'transactions_crypto',
      p_entity_id: depositId,
      p_metadata: meta,
    })
    if (error) {
      console.error('crypto deposit audit failed', error.message)
    }
  } catch (error) {
    console.error('crypto deposit audit failed', error)
  }
}
