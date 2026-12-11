import { useParams } from 'react-router-dom'
import { projectLibraryPath } from '@/features/projects/projectFolders'
import { ProjectPortfolioDetail } from '@/features/projects/components/ProjectPortfolioDetail'
import { useProject } from '@/features/projects/useProject'

export function AgentProjectDetailPage() {
  const { slug = '' } = useParams()
  const { project } = useProject(slug)
  const messagesTo = project
    ? projectLibraryPath(project.id, 'messages', project.slug, 'agent')
    : null

  return (
    <ProjectPortfolioDetail
      slug={slug}
      backTo="/agent/projects"
      backLabel="Support a project"
      showContribute
      messagesTo={messagesTo}
    />
  )
}
