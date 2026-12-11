/// <reference path="../_shared/deno.d.ts" />
import { authErrorResponse, requireAuthenticatedAdmin } from '../_shared/auth.ts'
import { fetchServerCryptoRates } from '../_shared/fetchCryptoRates.ts'
import { handleCorsPreflight, errorResponse, jsonResponse } from '../_shared/http.ts'
import { assertRateLimit, RateLimitError } from '../_shared/rateLimit.ts'
import { createServiceClient } from '../_shared/supabaseAdmin.ts'
import {
  OnChainVerifyError,
  normalizeTxHash,
  onChainAssetFromClient,
  verifyOnChainTransfer,
} from '../_shared/verifyOnChainTransfer.ts'

interface ConfirmCryptoContributionPayload {
  contributionId?: string
  /** Override / supply hash if not already stored on the contribution. */
  txHash?: string
  /** Asset the contributor said they sent. Default USDT. */
  asset?: string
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
      await assertRateLimit(
        supabase,
        `confirm-crypto-contribution:${admin.userId}`,
        40,
        3_600,
      )
    } catch (error) {
      if (error instanceof RateLimitError) {
        return errorResponse(error.message, 429)
      }
      throw error
    }

    const payload = (await req.json()) as ConfirmCryptoContributionPayload
    const contributionId = payload.contributionId?.trim()
    if (!contributionId) {
      return errorResponse('contributionId is required', 400)
    }

    const { data: contribution, error: loadError } = await supabase
      .from('project_contributions')
      .select(
        'id, status, method, amount_usd, crypto_tx_hash, reference, contributor_name',
      )
      .eq('id', contributionId)
      .single()

    if (loadError || !contribution) {
      return errorResponse('Contribution not found', 404)
    }

    if (contribution.method !== 'crypto') {
      return errorResponse('Only crypto contributions use this confirm path', 400)
    }

    if (contribution.status === 'confirmed') {
      return jsonResponse({
        success: true,
        alreadyConfirmed: true,
        contributionId: contribution.id,
      })
    }

    if (contribution.status !== 'pending') {
      return errorResponse(`Contribution is ${contribution.status}`, 400)
    }

    const txHash = normalizeTxHash(
      payload.txHash?.trim() || contribution.crypto_tx_hash || '',
    )
    const asset = onChainAssetFromClient(payload.asset ?? 'USDT')
    const amountUsd = Number(contribution.amount_usd)
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
      return errorResponse('Contribution amount is invalid', 400)
    }

    // Fetch live unit USD so ETH/WBTC pledges cannot clear with dust.
    let unitUsd: number
    try {
      const rates = await fetchServerCryptoRates()
      unitUsd = rates[asset]
    } catch (rateError) {
      return errorResponse(
        rateError instanceof Error
          ? `Could not fetch rates for crypto verify: ${rateError.message}`
          : 'Could not fetch rates for crypto verify',
        502,
      )
    }

    const expectedCryptoAmount = Math.max(amountUsd * 0.95 / unitUsd, asset === 'USDT' ? 0.01 : 1e-8)

    const verified = await verifyOnChainTransfer({
      txHash,
      asset,
      expectedAmount: expectedCryptoAmount,
    })

    const receivedUsd = verified.cryptoAmount * unitUsd
    if (receivedUsd + 0.01 < amountUsd * 0.9) {
      return errorResponse(
        `On-chain value ~$${receivedUsd.toFixed(2)} is below 90% of pledged $${amountUsd.toFixed(2)}.`,
        400,
      )
    }

    const now = new Date().toISOString()
    const { data: updated, error: updateError } = await supabase
      .from('project_contributions')
      .update({
        status: 'confirmed',
        confirmed_at: now,
        updated_at: now,
        crypto_tx_hash: verified.txHash,
        notes: `On-chain verified ${verified.asset} → treasury (${verified.confirmations} conf).`,
        rejection_reason: null,
      })
      .eq('id', contributionId)
      .eq('status', 'pending')
      .eq('method', 'crypto')
      .select('id')
      .maybeSingle()

    if (updateError) {
      return errorResponse(updateError.message, 500)
    }

    if (!updated) {
      const { data: again } = await supabase
        .from('project_contributions')
        .select('status')
        .eq('id', contributionId)
        .maybeSingle()
      if (again?.status === 'confirmed') {
        return jsonResponse({
          success: true,
          alreadyConfirmed: true,
          contributionId,
        })
      }
      return errorResponse('Could not confirm contribution', 409)
    }

    try {
      const { error: auditError } = await supabase.rpc('write_audit_log_as', {
        p_actor_id: admin.userId,
        p_action: 'crypto_contribution_confirmed',
        p_entity_type: 'project_contributions',
        p_entity_id: contributionId,
        p_metadata: {
          txHash: verified.txHash,
          asset: verified.asset,
          cryptoAmount: verified.cryptoAmount,
          confirmations: verified.confirmations,
          amountUsd,
        },
      })
      if (auditError) {
        console.error('crypto contribution audit failed', auditError.message)
      }
    } catch (auditError) {
      console.error('crypto contribution audit failed', auditError)
    }

    return jsonResponse({
      success: true,
      alreadyConfirmed: false,
      contributionId,
      txHash: verified.txHash,
      confirmations: verified.confirmations,
      cryptoAmount: verified.cryptoAmount,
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
