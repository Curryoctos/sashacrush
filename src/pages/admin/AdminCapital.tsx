import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, statusTone } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, Stat } from '@/components/ui/Card'
import { EmptyState, PageHeader } from '@/components/ui/PageHeader'
import { InvestmentList } from '@/features/investments/components/InvestmentList'
import {
  useAdminInvestments,
  useCompanyCapital,
} from '@/features/investments/useInvestments'
import {
  investmentMethodLabel,
  isStripeInvestmentMethod,
} from '@/features/investments/validation'
import {
  notifyInfo,
  notifySuccess,
} from '@/features/notifications/useNotifications'
import { formatDate, formatUsd } from '@/lib/formatters'
import { formatSupabaseError } from '@/lib/supabase-errors'
import type { InvestmentStatus } from '@/types/database'

type StatusFilter = InvestmentStatus | 'all'

export function AdminCapitalPage() {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)

  const {
    capital,
    isLoading: capitalLoading,
    error: capitalError,
  } = useCompanyCapital()
  const {
    investments,
    pending,
    allInvestments,
    isLoading,
    error,
    confirmInvestment,
    rejectInvestment,
  } = useAdminInvestments(statusFilter)

  const pendingCount = pending.length

  const filterOptions = useMemo(
    () =>
      [
        { id: 'all' as const, label: 'All', count: allInvestments.length },
        { id: 'pending' as const, label: 'Pending', count: pendingCount },
        {
          id: 'confirmed' as const,
          label: 'Confirmed',
          count: allInvestments.filter((row) => row.status === 'confirmed')
            .length,
        },
        {
          id: 'rejected' as const,
          label: 'Rejected',
          count: allInvestments.filter((row) => row.status === 'rejected')
            .length,
        },
      ] as const,
    [allInvestments, pendingCount],
  )

  const handleConfirm = async (investmentId: string) => {
    setActionError(null)
    setConfirmingId(investmentId)
    try {
      await confirmInvestment(investmentId)
      notifySuccess('Investment confirmed and added to company capital.')
    } catch (confirmError) {
      const message =
        confirmError instanceof Error
          ? confirmError.message
          : 'Could not confirm investment.'
      setActionError(message)
      notifyInfo(message)
    } finally {
      setConfirmingId(null)
    }
  }

  const handleReject = async (investmentId: string) => {
    setActionError(null)
    setRejectingId(investmentId)
    try {
      await rejectInvestment({
        investmentId,
        reason: rejectReason.trim() || null,
      })
      notifySuccess('Investment rejected.')
      setRejectReason('')
    } catch (rejectError) {
      const message =
        rejectError instanceof Error
          ? rejectError.message
          : 'Could not reject investment.'
      setActionError(message)
      notifyInfo(message)
    } finally {
      setRejectingId(null)
    }
  }

  return (
    <div className="ui-page">
      <PageHeader
        backTo="/admin/finance"
        backLabel="Finance"
        eyebrow="Treasury"
        title="Capital pool"
        description="Money agents invest toward deals. Raised minus seller payouts = available to pay out."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/admin/investor-documents">
              <Button variant="secondary">Agent agreements</Button>
            </Link>
            <Link to="/admin/payments">
              <Button variant="secondary">Seller payouts</Button>
            </Link>
          </div>
        }
      />

      {(capitalLoading || capital) && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Raised"
            value={formatUsd(capital?.raisedUsd ?? 0)}
            hint="Confirmed investments"
          />
          <Stat
            label="Pending capital"
            value={formatUsd(capital?.pendingCapitalUsd ?? 0)}
            hint="Awaiting confirmation"
          />
          <Stat
            label="Disbursed"
            value={formatUsd(capital?.disbursedUsd ?? 0)}
            hint="Confirmed seller payouts"
          />
          <Stat
            label="Available"
            value={formatUsd(capital?.availableUsd ?? 0)}
            hint="Raised minus disbursed"
            emphasize
          />
        </div>
      )}

      {capital &&
      capital.availableUsd <= 0 &&
      (capital.raisedUsd > 0 || capital.disbursedUsd > 0) ? (
        <p className="ui-alert-warning" role="status">
          Available is $0 because confirmed seller payouts (
          {formatUsd(capital.disbursedUsd)}) already cover or exceed raised
          capital ({formatUsd(capital.raisedUsd)}). Raise more capital or reduce
          new payouts — this is expected pool math, not a broken meter.
        </p>
      ) : null}

      {capital && capital.raisedUsd === 0 && capital.disbursedUsd === 0 ? (
        <p className="text-sm text-muted" role="status">
          No confirmed capital yet. Agents fund deal capital under their Capital
          hub; you confirm offline rows here. Card investments confirm
          automatically when payment succeeds.
        </p>
      ) : null}

      {(error || capitalError || actionError) && (
        <p className="ui-alert-danger" role="alert">
          {actionError ?? formatSupabaseError((error ?? capitalError) as Error)}
        </p>
      )}

      <Card>
        <CardHeader
          title="Pending confirmation"
          description="Offline transfers need admin confirm. Card (Stripe) contributions confirm automatically when Stripe reports success."
        />
        {isLoading ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : pending.length === 0 ? (
          <EmptyState title="No pending investments." />
        ) : (
          <div className="space-y-3">
            {pending.map((investment) => {
              const stripePending = isStripeInvestmentMethod(investment.method)
              return (
                <div
                  key={investment.id}
                  className="rounded-lg border border-border bg-surface px-4 py-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium text-ink">
                        {formatUsd(Number(investment.amount_usd))} ·{' '}
                        {investmentMethodLabel(investment.method)}
                      </p>
                      <p className="text-sm text-muted">
                        {investment.land_title || 'Deal'} ·{' '}
                        {investment.agent_name ||
                          investment.agent_email ||
                          'Agent'}{' '}
                        · {formatDate(investment.created_at)}
                      </p>
                      <p className="font-mono text-xs text-ink">
                        {investment.reference}
                      </p>
                      {investment.notes ? (
                        <p className="text-xs text-muted">{investment.notes}</p>
                      ) : null}
                      {stripePending ? (
                        <p className="text-xs text-muted">
                          Waiting for Stripe — capital updates automatically on
                          successful payment.
                        </p>
                      ) : null}
                    </div>
                    <Badge tone={statusTone(investment.status)}>
                      {investment.status}
                    </Badge>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {!stripePending && (
                      <Button
                        size="sm"
                        disabled={
                          confirmingId === investment.id ||
                          rejectingId === investment.id
                        }
                        onClick={() => void handleConfirm(investment.id)}
                      >
                        {confirmingId === investment.id
                          ? 'Confirming…'
                          : 'Confirm'}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={
                        confirmingId === investment.id ||
                        rejectingId === investment.id
                      }
                      onClick={() => void handleReject(investment.id)}
                    >
                      {rejectingId === investment.id ? 'Rejecting…' : 'Reject'}
                    </Button>
                  </div>
                </div>
              )
            })}
            <label className="block space-y-1.5 pt-1">
              <span className="ui-label">Rejection reason (optional)</span>
              <input
                className="ui-input"
                type="text"
                value={rejectReason}
                onChange={(event) => setRejectReason(event.target.value)}
                placeholder="Applied to the next reject action"
              />
            </label>
          </div>
        )}
      </Card>

      <div className="flex flex-wrap gap-2">
        {filterOptions.map((option) => (
          <button
            key={option.id}
            type="button"
            className={
              statusFilter === option.id
                ? 'rounded-lg bg-ink px-3 py-1.5 text-[12px] font-medium text-ink-inverse'
                : 'rounded-md bg-surface px-3 py-1.5 text-xs font-medium text-muted'
            }
            onClick={() => setStatusFilter(option.id)}
          >
            {option.label}
            {option.count > 0 ? ` (${option.count})` : ''}
          </button>
        ))}
      </div>

      {isLoading ? (
        <p className="text-sm text-muted">Loading history…</p>
      ) : (
        <InvestmentList
          investments={investments}
          title="Investment history"
          description="Deal-earmarked investments. Confirmed amounts fund the company capital pool for disbursements."
          emptyTitle="No investments match this filter."
          showDeal
          dealLabel={(row) => {
            const withMeta = allInvestments.find((item) => item.id === row.id)
            return withMeta?.land_title || null
          }}
          showAgent
          agentLabel={(row) => {
            const withAgent = allInvestments.find((item) => item.id === row.id)
            return withAgent?.agent_name || withAgent?.agent_email || null
          }}
        />
      )}
    </div>
  )
}
