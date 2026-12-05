import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { extractEdgeFunctionError } from '@/lib/edgeFunctionError'

describe('extractEdgeFunctionError', () => {
  it('prefers data.error when present', async () => {
    await expect(
      extractEdgeFunctionError(null, { error: 'from data' }, 'fallback'),
    ).resolves.toBe('from data')
  })

  it('reads JSON error from FunctionsHttpError Response context', async () => {
    const error = new FunctionsHttpError(
      new Response(JSON.stringify({ error: 'STRIPE_SECRET_KEY is not configured' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    await expect(
      extractEdgeFunctionError(error, null, 'Could not start gateway checkout.'),
    ).resolves.toBe('STRIPE_SECRET_KEY is not configured')
  })

  it('reads JSON message when error key is absent', async () => {
    const error = new FunctionsHttpError(
      new Response(JSON.stringify({ message: 'name resolution failed' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    await expect(
      extractEdgeFunctionError(error, null, 'Could not load contacts.'),
    ).resolves.toBe('name resolution failed')
  })

  it('falls back when response body is not JSON', async () => {
    const error = new FunctionsHttpError(new Response('oops', { status: 500 }))

    await expect(
      extractEdgeFunctionError(error, null, 'Could not start gateway checkout.'),
    ).resolves.toContain('Could not start gateway checkout.')
  })

  it('explains FunctionsFetchError reachability failures', async () => {
    const error = new FunctionsFetchError({})

    await expect(
      extractEdgeFunctionError(error, null, 'Could not send magic link.'),
    ).resolves.toMatch(/Could not reach the server/)
  })
})
