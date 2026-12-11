import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { FolderKanban, Landmark, Wallet } from 'lucide-react'
import { Card, CardHeader, Stat } from '@/components/ui/Card'
import { FolderCards, type FolderCardItem } from '@/components/hierarchy/Hierarchy'
import { PageHeader } from '@/components/ui/PageHeader'
import { useCompanyCapital } from '@/features/investments/useInvestments'
import { formatUsd } from '@/lib/formatters'
import { supabase } from '@/lib/supabase'

export function AdminFinanceHubPage() {
  const navigate = useNavigate()
  const { capital, isLoading: capitalLoading } = useCompanyCapital()

  const projectMoney = useQuery({
    queryKey: ['finance-hub-project-money'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('projects')
        .select('id, funding_goal_usd, funding_raised_usd, status')
        .neq('status', 'cancelled')
      if (error) throw error
      const rows = data ?? []
      const goalUsd = rows.reduce(
        (sum, row) => sum + Number(row.funding_goal_usd ?? 0),
        0,
      )
      const raisedUsd = rows.reduce(
        (sum, row) => sum + Number(row.funding_raised_usd ?? 0),
        0,
      )
      return {
        projectCount: rows.length,
        goalUsd,
        raisedUsd,
        remainingUsd: Math.max(0, goalUsd - raisedUsd),
      }
    },
  })

  const folders: FolderCardItem[] = [
    {
      id: 'capital',
      title: 'Capital pool',
      description:
        'Agent money into the company. Available balance is what you can pay sellers.',
      icon: <Landmark className="h-5 w-5" />,
      count:
        capitalLoading || !capital ? undefined : formatUsd(capital.availableUsd),
      onSelect: () => navigate('/admin/capital'),
    },
    {
      id: 'payments',
      title: 'Seller payouts',
      description:
        'Send deal funds to sellers (MoMo, wire/WU, or manual). Uses capital available and respects each project budget.',
      icon: <FolderKanban className="h-5 w-5" />,
      onSelect: () => navigate('/admin/payments'),
    },
    {
      id: 'wallet',
      title: 'Crypto capital (optional)',
      description:
        'Deposit crypto to company capital from a connected wallet, then pay sellers via MoMo or wire.',
      icon: <Wallet className="h-5 w-5" />,
      onSelect: () => navigate('/admin/wallet'),
    },
  ]

  return (
    <div className="ui-page">
      <PageHeader
        title="Finance"
        description="Three ledgers: company capital pays sellers; project raised tracks public fundraising; project budget caps outbound payouts."
        backTo="/admin/dashboard"
        backLabel="Dashboard"
      />

      <Card>
        <CardHeader
          title="Money at a glance"
          description="Capital funds payouts. Project raised is separate public fundraising and does not refill capital."
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Capital available"
            value={
              capitalLoading || !capital ? '…' : formatUsd(capital.availableUsd)
            }
            hint={
              capital
                ? `${formatUsd(capital.raisedUsd)} raised − ${formatUsd(capital.disbursedUsd)} paid`
                : 'Company capital pool'
            }
            emphasize
          />
          <Stat
            label="Capital pending"
            value={
              capitalLoading || !capital
                ? '…'
                : formatUsd(capital.pendingCapitalUsd)
            }
            hint="Agent contributions awaiting confirm"
          />
          <Stat
            label="Project raised"
            value={
              projectMoney.isLoading
                ? '…'
                : formatUsd(projectMoney.data?.raisedUsd ?? 0)
            }
            hint={
              projectMoney.data
                ? `${projectMoney.data.projectCount} active projects · goal ${formatUsd(projectMoney.data.goalUsd)}`
                : 'Public + offline contributions'
            }
          />
          <Stat
            label="Project budget left"
            value={
              projectMoney.isLoading
                ? '…'
                : formatUsd(projectMoney.data?.remainingUsd ?? 0)
            }
            hint="Sum of goals minus raised (not company capital)"
          />
        </div>
      </Card>

      <FolderCards folders={folders} />
    </div>
  )
}
