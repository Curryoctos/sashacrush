import { Component, type ErrorInfo, type ReactNode } from 'react'
import { ErrorRecoveryScreen } from '@/components/errors/ErrorRecoveryScreen'
import {
  classifyAppError,
  isChunkLoadError,
  reloadOnceForChunkError,
} from '@/lib/chunkLoadError'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

/**
 * Catches render crashes outside (or beneath) the router so users never see
 * a blank screen or the default React Router developer dump.
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error('[AppErrorBoundary]', error, info.componentStack)
    }
    if (isChunkLoadError(error)) {
      reloadOnceForChunkError()
    }
  }

  private reset = () => {
    this.setState({ error: null })
  }

  render() {
    const { error } = this.state
    if (!error) {
      return this.props.children
    }

    const kind = classifyAppError(error)

    return (
      <ErrorRecoveryScreen
        kind={kind}
        detail={error.message}
        useDocumentLinks
        onPrimary={() => {
          if (kind === 'chunk' || kind === 'generic') {
            window.location.reload()
            return
          }
          this.reset()
          window.location.assign('/')
        }}
        onSecondary={() => {
          this.reset()
          window.location.assign('/')
        }}
        secondaryLabel="Return to workspace"
      />
    )
  }
}
