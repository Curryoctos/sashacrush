import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { createReceipt } from './createReceipt.ts'
import {
  writePaymentConfirmAudit,
  type ConfirmAuditContext,
} from './paymentAudit.ts'

export interface ConfirmPaymentResult {
  receiptNumber: string
  alreadyConfirmed: boolean
}

/**
 * Confirm a payment and issue a receipt PDF (BR-02).
 * Safe to call from staff invoke or payment-gateway webhooks.
 *
 * Receipt creation is delegated entirely to createReceipt —
 * the single source of truth for number allocation, PDF, storage, and DB.
 */
export async function confirmPaymentAndIssueReceipt(
  supabase: SupabaseClient,
  paymentId: string,
  audit?: ConfirmAuditContext,
): Promise<ConfirmPaymentResult> {
  const { data: payment, error: paymentError } = await supabase
    .from('payments')
    .select(
      'id, land_id, project_id, amount_usd, amount_ugx, rate_used, status, method',
    )
    .eq('id', paymentId)
    .single()

  if (paymentError || !payment) {
    throw new ConfirmPaymentError('Payment not found', 404)
  }

  if (payment.status === 'failed') {
    throw new ConfirmPaymentError(
      'This payout failed at the gateway. Create a new payout instead of confirming.',
      400,
    )
  }

  // Gateway payouts must confirm only via provider webhook (verified success + amount).
  if (
    audit?.source === 'staff' &&
    (payment.method === 'flutterwave' || payment.method === 'stripe')
  ) {
    throw new ConfirmPaymentError(
      payment.method === 'flutterwave'
        ? 'Flutterwave payouts confirm automatically when Flutterwave reports success. Manual confirm is not allowed.'
        : 'Stripe payments confirm automatically via webhook. Manual confirm is not allowed.',
      400,
    )
  }

  // Crypto Convert deposits company capital — it must not mint seller receipts.
  // Legacy crypto seller payouts require an on-chain-verified ledger row.
  if (audit?.source === 'staff' && payment.method === 'crypto') {
    const { data: cryptoRow, error: cryptoError } = await supabase
      .from('transactions_crypto')
      .select('id, tx_hash, status, purpose, verified_at')
      .eq('payment_id', paymentId)
      .maybeSingle()

    if (cryptoError) {
      throw new ConfirmPaymentError(
        `Could not verify crypto ledger: ${cryptoError.message}`,
        500,
      )
    }

    if (!cryptoRow?.tx_hash) {
      throw new ConfirmPaymentError(
        'Crypto Convert credits company capital via verify-crypto-deposit. Pay sellers with MoMo or wire — do not confirm crypto as a seller payout without an on-chain-verified ledger row.',
        400,
      )
    }

    if (cryptoRow.purpose === 'treasury_deposit') {
      throw new ConfirmPaymentError(
        'This crypto transfer is a treasury capital deposit, not a seller payout. Pay the seller separately via MoMo or wire.',
        400,
      )
    }

    if (cryptoRow.status !== 'confirmed' || !cryptoRow.verified_at) {
      throw new ConfirmPaymentError(
        'Crypto seller payouts require on-chain verification (verified_at) before confirm.',
        400,
      )
    }
  }

  const { data: existingReceipt } = await supabase
    .from('receipts')
    .select('receipt_number')
    .eq('payment_id', paymentId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (payment.status === 'confirmed' && existingReceipt?.receipt_number) {
    return {
      receiptNumber: existingReceipt.receipt_number,
      alreadyConfirmed: true,
    }
  }

  let payeeId: string | null = null

  if (!payment.project_id) {
    throw new ConfirmPaymentError('Payment has no project target.', 400)
  }

  if (payment.land_id) {
    const { data: land } = await supabase
      .from('land_records')
      .select('seller_id')
      .eq('id', payment.land_id)
      .maybeSingle()
    payeeId = land?.seller_id ?? null
  }

  if (!payeeId) {
    const { data: counterpart } = await supabase
      .from('project_participants')
      .select('user_id')
      .eq('project_id', payment.project_id)
      .eq('role', 'counterpart')
      .order('joined_at', { ascending: true })
      .limit(1)
      .maybeSingle()

    if (counterpart?.user_id) {
      payeeId = counterpart.user_id
    } else {
      const { data: project, error: projectError } = await supabase
        .from('projects')
        .select('owner_id, created_by')
        .eq('id', payment.project_id)
        .single()

      if (projectError || !project) {
        throw new ConfirmPaymentError('Project not found for this purchase.', 400)
      }
      payeeId = project.owner_id ?? project.created_by
    }
  }

  if (!payeeId) {
    throw new ConfirmPaymentError(
      'Assign a project payee (counterpart, owner, or linked land seller) before confirming.',
      400,
    )
  }

  const amountUsd = Number(payment.amount_usd)
  const amountUgx =
    payment.amount_ugx != null
      ? Number(payment.amount_ugx)
      : payment.rate_used != null
        ? amountUsd * Number(payment.rate_used)
        : 0
  const rateUsed =
    payment.rate_used != null
      ? Number(payment.rate_used)
      : amountUsd > 0 && amountUgx > 0
        ? amountUgx / amountUsd
        : 0

  const now = new Date().toISOString()

  try {
    const { receiptNumber } = await createReceipt({
      supabase,
      paymentId: payment.id,
      landId: payment.land_id,
      projectId: payment.project_id,
      sellerId: payeeId,
      amountUsd,
      amountUgx,
      rateUsed,
      transactionId: payment.id,
      confirmedAt: now,
    })

    if (audit) {
      await writePaymentConfirmAudit(supabase, payment.id, {
        ...audit,
        receiptNumber,
      })
    }

    return {
      receiptNumber,
      alreadyConfirmed: Boolean(existingReceipt?.receipt_number),
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new ConfirmPaymentError(message)
  }
}

export class ConfirmPaymentError extends Error {
  status: number

  constructor(message: string, status = 500) {
    super(message)
    this.name = 'ConfirmPaymentError'
    this.status = status
  }
}
