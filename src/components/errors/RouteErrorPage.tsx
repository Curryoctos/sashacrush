import { useEffect } from 'react'
import {
  isRouteErrorResponse,
  useNavigate,
  useRouteError,
} from 'react-router-dom'
import { ErrorRecoveryScreen } from '@/components/errors/ErrorRecoveryScreen'
import {
  classifyAppError,
  isChunkLoadError,
  reloadOnceForChunkError,
} from '@/lib/chunkLoadError'

function errorDetail(error: unknown): string | null {
  if (isRouteErrorResponse(error)) {
    const data = error.data
    if (typeof data === 'string' && data.trim()) return data.trim()
    if (error.statusText) return error.statusText
    return null
  }
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string') return error
  return null
}

export function RouteErrorPage() {
  const error = useRouteError()
  const navigate = useNavigate()
  const status = isRouteErrorResponse(error) ? error.status : undefined
  const kind = classifyAppError(error, status)

  useEffect(() => {
    if (isChunkLoadError(error)) {
      reloadOnceForChunkError()
    }
  }, [error])

  const detail = errorDetail(error)

  return (
    <ErrorRecoveryScreen
      kind={kind}
      detail={detail}
      onPrimary={() => {
        if (kind === 'chunk' || kind === 'generic') {
          window.location.reload()
          return
        }
        navigate('/', { replace: true })
      }}
      onSecondary={
        kind === 'chunk' || kind === 'generic'
          ? () => {
              window.location.assign('/')
            }
          : undefined
      }
      secondaryLabel="Return to workspace"
    />
  )
}
