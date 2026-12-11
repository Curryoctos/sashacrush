import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  appErrorCopy,
  classifyAppError,
  clearChunkReloadGuard,
  isChunkLoadError,
  reloadOnceForChunkError,
} from '@/lib/chunkLoadError'

describe('chunkLoadError', () => {
  afterEach(() => {
    sessionStorage.clear()
    vi.restoreAllMocks()
  })

  it('detects Vite dynamic import failures', () => {
    expect(
      isChunkLoadError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://example.com/assets/AdminProjectsHub-Bow8n7oq.js',
        ),
      ),
    ).toBe(true)
    expect(isChunkLoadError(new Error('Loading chunk 12 failed'))).toBe(true)
    expect(isChunkLoadError(new Error('Network offline'))).toBe(false)
  })

  it('classifies status and chunk errors', () => {
    expect(classifyAppError(new Error('boom'))).toBe('generic')
    expect(classifyAppError(new Error('x'), 404)).toBe('not-found')
    expect(classifyAppError(new Error('x'), 403)).toBe('forbidden')
    expect(
      classifyAppError(
        new TypeError('Failed to fetch dynamically imported module: /a.js'),
      ),
    ).toBe('chunk')
  })

  it('exposes professional user copy without stack jargon', () => {
    const copy = appErrorCopy('chunk')
    expect(copy.title).toMatch(/update/i)
    expect(copy.body).not.toMatch(/TypeError|developer|stack/i)
  })

  it('reloads only once per session for chunk recovery', () => {
    const reload = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload },
    })

    expect(reloadOnceForChunkError()).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(reloadOnceForChunkError()).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)

    clearChunkReloadGuard()
    expect(reloadOnceForChunkError()).toBe(true)
  })
})
