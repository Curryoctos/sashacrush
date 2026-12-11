const RELOAD_KEY = 'sc:chunk-reload'

/** True when a Vite/React.lazy chunk (or similar dynamic import) failed to load. */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false

  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String(error)

  const name = error instanceof Error ? error.name : ''

  return (
    /Failed to fetch dynamically imported module/i.test(message) ||
    /Importing a module script failed/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /Loading chunk [\d]+ failed/i.test(message) ||
    /ChunkLoadError/i.test(name) ||
    /ChunkLoadError/i.test(message)
  )
}

/**
 * Soft-reload once per tab session after a stale deploy/chunk miss.
 * Returns true when a reload was triggered (caller should stop rendering).
 */
export function reloadOnceForChunkError(): boolean {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') {
    return false
  }

  try {
    if (sessionStorage.getItem(RELOAD_KEY) === '1') {
      return false
    }
    sessionStorage.setItem(RELOAD_KEY, '1')
  } catch {
    // Private mode / blocked storage — still attempt a single reload via URL flag.
    if (window.location.search.includes('sc_reload=1')) {
      return false
    }
    const url = new URL(window.location.href)
    url.searchParams.set('sc_reload', '1')
    window.location.replace(url.toString())
    return true
  }

  window.location.reload()
  return true
}

/**
 * Drop the `sc_reload` URL flag after a boot that used the storage-blocked fallback.
 * Keep the sessionStorage guard for the tab lifetime so a still-broken asset cannot
 * loop reloads; a new tab can recover again after the next deploy.
 */
export function clearChunkReloadUrlFlag(): void {
  if (typeof window === 'undefined') return
  try {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('sc_reload')) return
    url.searchParams.delete('sc_reload')
    window.history.replaceState({}, '', url.toString())
  } catch {
    /* ignore */
  }
}

/** Test helper — reset the one-shot session guard. */
export function clearChunkReloadGuard(): void {
  if (typeof sessionStorage === 'undefined') return
  try {
    sessionStorage.removeItem(RELOAD_KEY)
  } catch {
    /* ignore */
  }
  clearChunkReloadUrlFlag()
}

export type AppErrorKind = 'chunk' | 'not-found' | 'forbidden' | 'generic'

export function classifyAppError(
  error: unknown,
  status?: number,
): AppErrorKind {
  if (isChunkLoadError(error)) return 'chunk'
  if (status === 404) return 'not-found'
  if (status === 401 || status === 403) return 'forbidden'
  return 'generic'
}

export function appErrorCopy(kind: AppErrorKind): {
  title: string
  body: string
  primary: string
} {
  switch (kind) {
    case 'chunk':
      return {
        title: 'Update available',
        body: 'This workspace was refreshed. Reload to load the latest version.',
        primary: 'Reload page',
      }
    case 'not-found':
      return {
        title: 'Page not found',
        body: 'That route is not part of the SashaCrush workspace.',
        primary: 'Return to workspace',
      }
    case 'forbidden':
      return {
        title: 'Access unavailable',
        body: 'You do not have access to this page, or your session needs a fresh sign-in.',
        primary: 'Return to workspace',
      }
    default:
      return {
        title: 'Something went wrong',
        body: 'We hit an unexpected problem. You can try again or return to your workspace.',
        primary: 'Try again',
      }
  }
}
