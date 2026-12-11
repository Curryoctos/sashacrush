import { PageHeader } from '@/components/ui/PageHeader'
import { ProjectsPortfolioPanel } from '@/features/projects/components/ProjectsPortfolioPanel'

export function ExecutiveFundingPage() {
  return (
    <div className="ui-page">
      <PageHeader
        title="Funding projects"
        description="Published funding projects across the portfolio — read-only."
        backTo="/executive/portfolio"
        backLabel="Portfolio"
      />
      <ProjectsPortfolioPanel
        detailBasePath="/executive/funding"
        emptyDescription="Published funding projects appear here."
      />
    </div>
  )
}
