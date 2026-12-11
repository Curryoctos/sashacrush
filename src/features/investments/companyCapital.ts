export interface CapitalAmountRow {
  amount_usd: number
  status: string
}

export interface CompanyCapital {
  /** Sum of confirmed agent capital contributions. */
  raisedUsd: number
  /** Sum of pending agent contributions awaiting admin confirmation. */
  pendingCapitalUsd: number
  /** Sum of confirmed seller disbursements (payments). */
  disbursedUsd: number
  /** raisedUsd − disbursedUsd (clamped at 0). */
  availableUsd: number
}

export function computeCompanyCapital(
  investments: CapitalAmountRow[],
  disbursements: CapitalAmountRow[],
  /** Confirmed crypto treasury deposits (transactions_crypto purpose=treasury_deposit). */
  cryptoDeposits: CapitalAmountRow[] = [],
): CompanyCapital {
  const investmentRaised = investments
    .filter((row) => row.status === 'confirmed')
    .reduce((sum, row) => sum + Number(row.amount_usd), 0)

  const cryptoRaised = cryptoDeposits
    .filter((row) => row.status === 'confirmed')
    .reduce((sum, row) => sum + Number(row.amount_usd), 0)

  const raisedUsd = investmentRaised + cryptoRaised

  const pendingCapitalUsd = investments
    .filter((row) => row.status === 'pending')
    .reduce((sum, row) => sum + Number(row.amount_usd), 0)

  const disbursedUsd = disbursements
    .filter((row) => row.status === 'confirmed')
    .reduce((sum, row) => sum + Number(row.amount_usd), 0)

  return {
    raisedUsd,
    pendingCapitalUsd,
    disbursedUsd,
    availableUsd: Math.max(0, raisedUsd - disbursedUsd),
  }
}

/**
 * Hard block when a new payout would exceed company capital available
 * (confirmed raised − confirmed disbursed).
 */
export function capitalShortfallWarning(
  availableUsd: number,
  payoutAmountUsd: number,
): string | null {
  if (!Number.isFinite(payoutAmountUsd) || payoutAmountUsd <= 0) {
    return null
  }
  if (!Number.isFinite(availableUsd) || payoutAmountUsd <= availableUsd) {
    return null
  }
  const shortfall = payoutAmountUsd - availableUsd
  return `This payout exceeds company capital available by $${shortfall.toFixed(2)}. Raise capital or reduce the amount before creating this payout.`
}
