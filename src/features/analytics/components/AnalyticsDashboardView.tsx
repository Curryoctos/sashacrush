import { useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, Stat } from '@/components/ui/Card'
import { PageHeader } from '@/components/ui/PageHeader'
import { downloadCsv } from '@/features/analytics/exportAnalyticsCsv'
import { useAnalyticsDashboard } from '@/features/analytics/useAnalyticsDashboard'
import { useReceiptDownload } from '@/features/payments/useReceiptDownload'
import { formatPct, formatUsd } from '@/lib/formatters'
import { formatSupabaseError } from '@/lib/supabase-errors'
import { supabase } from '@/lib/supabase'

const CHART_GREEN = '#12512e'
const CHART_MUTED = '#6b7280'
const CHART_INK = '#1c1917'
const DOC_COLORS = ['#9ca3af', '#a16207', CHART_GREEN, '#57534e']

export type AnalyticsPortal = 'admin' | 'executive' | 'agent' | 'seller'

interface AnalyticsDashboardViewProps {
  portal: AnalyticsPortal
}

interface MonthReceiptRow {
  id: string
  receipt_number: string
  amount_usd: number
  created_at: string
  land_title: string | null
  pdf_path: string | null
}

export function AnalyticsDashboardView({ portal }: AnalyticsDashboardViewProps) {
  const query = useAnalyticsDashboard()
  const data = query.data
  const readOnly = portal === 'seller'
  const { downloadReceipt, isDownloading } = useReceiptDownload()
  const [monthReceipts, setMonthReceipts] = useState<MonthReceiptRow[] | null>(null)
  const [monthLabel, setMonthLabel] = useState<string | null>(null)
  const [receiptError, setReceiptError] = useState<string | null>(null)
  const [receiptLoading, setReceiptLoading] = useState(false)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)

  const openMonthReceipts = async (month: string) => {
    setReceiptLoading(true)
    setReceiptError(null)
    setMonthLabel(month)
    try {
      const start = `${month}-01T00:00:00.000Z`
      const endDate = new Date(Date.UTC(
        Number(month.slice(0, 4)),
        Number(month.slice(5, 7)),
        1,
      ))
      endDate.setUTCMonth(endDate.getUTCMonth() + 1)
      const { data: rows, error } = await supabase
        .from('receipts')
        .select('id, receipt_number, amount_usd, created_at, land_title, pdf_path')
        .gte('created_at', start)
        .lt('created_at', endDate.toISOString())
        .order('created_at', { ascending: false })

      if (error) {
        throw error
      }

      setMonthReceipts(
        (rows ?? []).map((row) => ({
          id: row.id,
          receipt_number: row.receipt_number,
          amount_usd: Number(row.amount_usd ?? 0),
          created_at: row.created_at,
          land_title: row.land_title,
          pdf_path: row.pdf_path,
        })),
      )
    } catch (err) {
      setMonthReceipts([])
      setReceiptError(
        err instanceof Error ? err.message : 'Could not load receipts for that month.',
      )
    } finally {
      setReceiptLoading(false)
    }
  }

  const exportCsv = () => {
    if (!data || readOnly) {
      return
    }
    downloadCsv(
      `sashacrush-analytics-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Deal',
        'Status',
        'Total USD',
        'Paid USD',
        'Pending USD',
        'Outstanding USD',
        'Pct Paid',
        'Photos',
        'Last Payment',
        'Delayed',
      ],
      data.deals.map((deal) => [
        deal.title,
        deal.status,
        deal.totalValueUsd.toFixed(2),
        deal.paidUsd.toFixed(2),
        deal.pendingUsd.toFixed(2),
        deal.outstandingUsd.toFixed(2),
        deal.pctPaid.toFixed(2),
        deal.photoCount,
        deal.lastPaymentAt ?? '',
        deal.delayed ? 'yes' : 'no',
      ]),
    )
  }

  return (
    <div className="ui-page">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          eyebrow="Analytics"
          title={readOnly ? 'Your deal charts' : 'Portfolio charts'}
          description={
            readOnly
              ? 'Read-only progress for your lands — payments, photos, and documents.'
              : 'Payment progress, delays, photos, and documents.'
          }
        />
        {!readOnly ? (
          <Button type="button" variant="secondary" disabled={!data} onClick={exportCsv}>
            Export CSV
          </Button>
        ) : null}
      </div>

      {query.isLoading ? <p className="text-sm text-muted">Loading analytics…</p> : null}
      {query.error ? (
        <p className="ui-alert-danger" role="alert">
          {formatSupabaseError(query.error as Error)}
        </p>
      ) : null}

      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Active deals" value={String(data.totals.dealCount)} />
            <Stat label="Confirmed paid" value={formatUsd(data.totals.paidUsd)} />
            <Stat label="Outstanding" value={formatUsd(data.totals.outstandingUsd)} />
            <Stat
              label="Delayed (30+ days)"
              value={String(data.totals.delayedCount)}
            />
          </div>

          {data.delayedDeals.length > 0 ? (
            <Card>
              <CardHeader
                title="Delay indicators"
                description="Deals with outstanding balance and no payment activity for 30+ days."
              />
              <ul className="space-y-2 text-sm">
                {data.delayedDeals.map((deal) => (
                  <li key={deal.landId} className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium text-ink">{deal.title}</span>
                    <span className="text-amber-800">
                      {formatUsd(deal.outstandingUsd)} outstanding · {formatPct(deal.pctPaid)} paid
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Payment progress"
                description="Paid vs outstanding as a share of each deal’s total value."
              />
              <div className="h-72 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.deals.map((deal) => ({
                      name: truncate(deal.title, 18),
                      paid: Math.round(deal.pctPaid * 100) / 100,
                      outstanding: Math.max(0, Math.round((100 - deal.pctPaid) * 100) / 100),
                    }))}
                    layout="vertical"
                    margin={{ top: 8, right: 12, left: 8, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 12 }} />
                    <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(value) => `${Number(value).toFixed(1)}%`}
                      contentStyle={{ fontSize: 12 }}
                    />
                    <Bar dataKey="paid" stackId="progress" fill={CHART_GREEN} name="Paid" />
                    <Bar
                      dataKey="outstanding"
                      stackId="progress"
                      fill="#d6d3d1"
                      name="Outstanding"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Monthly payments"
                description="Confirmed payout volume over the last 12 months. Click a month to open receipts."
              />
              <div className="h-72 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.paymentsMonthly}
                    margin={{ top: 8, right: 12, left: 8, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(value) => formatUsd(Number(value))}
                      contentStyle={{ fontSize: 12 }}
                    />
                    <Bar
                      dataKey="paid_usd"
                      fill={CHART_GREEN}
                      name="Paid USD"
                      radius={[4, 4, 0, 0]}
                      cursor="pointer"
                      onClick={(entry) => {
                        const payload = entry as {
                          month?: string
                          payload?: { month?: string }
                        }
                        const month = payload.payload?.month ?? payload.month
                        if (month) {
                          void openMonthReceipts(month)
                        }
                      }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {monthLabel ? (
                <div className="mt-4 border-t border-border pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-ink">
                      Receipts · {monthLabel}
                    </p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setMonthLabel(null)
                        setMonthReceipts(null)
                        setReceiptError(null)
                      }}
                    >
                      Close
                    </Button>
                  </div>
                  {receiptLoading ? (
                    <p className="mt-2 text-sm text-muted">Loading receipts…</p>
                  ) : null}
                  {receiptError ? (
                    <p className="ui-alert-danger mt-2" role="alert">
                      {receiptError}
                    </p>
                  ) : null}
                  {!receiptLoading && monthReceipts && monthReceipts.length === 0 ? (
                    <p className="mt-2 text-sm text-muted">No receipts in this month.</p>
                  ) : null}
                  {monthReceipts && monthReceipts.length > 0 ? (
                    <ul className="mt-2 space-y-2 text-sm">
                      {monthReceipts.map((receipt) => (
                        <li
                          key={receipt.id}
                          className="flex flex-wrap items-center justify-between gap-2"
                        >
                          <span>
                            <span className="font-medium text-ink">
                              {receipt.receipt_number}
                            </span>
                            {receipt.land_title ? (
                              <span className="text-muted"> · {receipt.land_title}</span>
                            ) : null}
                          </span>
                          <span className="flex items-center gap-3">
                            <span className="text-muted">
                              {formatUsd(receipt.amount_usd)}
                            </span>
                            {receipt.pdf_path ? (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={isDownloading && downloadingId === receipt.id}
                                onClick={() => {
                                  setDownloadingId(receipt.id)
                                  void downloadReceipt(receipt.pdf_path!).finally(() =>
                                    setDownloadingId(null),
                                  )
                                }}
                              >
                                {isDownloading && downloadingId === receipt.id
                                  ? 'Opening…'
                                  : 'Open PDF'}
                              </Button>
                            ) : (
                              <span className="text-[12px] text-muted">No PDF</span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </Card>

            <Card>
              <CardHeader
                title="Photo upload frequency"
                description="Field photos captured per month."
              />
              <div className="h-72 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.photosMonthly}
                    margin={{ top: 8, right: 12, left: 8, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip contentStyle={{ fontSize: 12 }} />
                    <Bar
                      dataKey="photo_count"
                      fill={CHART_INK}
                      name="Photos"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Document status"
                description="Deal documents by workflow stage."
              />
              <div className="h-72 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.documents}
                      dataKey="count"
                      nameKey="status"
                      cx="50%"
                      cy="50%"
                      outerRadius={90}
                      label={(props) => {
                        const status = String(props.name ?? '')
                        const count = Number(props.value ?? 0)
                        return `${status} (${count})`
                      }}
                    >
                      {data.documents.map((entry, index) => (
                        <Cell
                          key={entry.status}
                          fill={DOC_COLORS[index % DOC_COLORS.length] ?? CHART_MUTED}
                        />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader
              title="Deal table"
              description={`Visible to ${portal} staff. CSV export includes delay flags.`}
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs uppercase tracking-wide text-muted">
                    <th className="py-2 pr-3 font-medium">Deal</th>
                    <th className="py-2 pr-3 font-medium">Paid</th>
                    <th className="py-2 pr-3 font-medium">Outstanding</th>
                    <th className="py-2 pr-3 font-medium">Progress</th>
                    <th className="py-2 font-medium">Flag</th>
                  </tr>
                </thead>
                <tbody>
                  {data.deals.map((deal) => (
                    <tr key={deal.landId} className="border-b border-border/70">
                      <td className="py-2.5 pr-3 font-medium text-ink">{deal.title}</td>
                      <td className="py-2.5 pr-3">{formatUsd(deal.paidUsd)}</td>
                      <td className="py-2.5 pr-3">{formatUsd(deal.outstandingUsd)}</td>
                      <td className="py-2.5 pr-3">{formatPct(deal.pctPaid)}</td>
                      <td className="py-2.5">
                        {deal.delayed ? (
                          <span className="text-amber-800">Delayed</span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {data.deals.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-muted">
                        No active deals yet.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  )
}

function truncate(value: string, max: number): string {
  if (value.length <= max) {
    return value
  }
  return `${value.slice(0, max - 1)}…`
}
