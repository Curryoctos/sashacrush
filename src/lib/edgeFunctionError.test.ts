import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { extractEdgeFunctionError } from '@/lib/edgeFunctionError'

describe('extractEdgeFunctionError', () => {
  it('prefers data.error when present', async () => {
    await expect(
      extractEdgeFunctionError(null, { error: 'from data' }, 'fallback'),
    ).resolves.toBe('from data')
  })

  it('hides secret/env names from FunctionsHttpError payloads', async () => {
    const error = new FunctionsHttpError(
      new Response(JSON.stringify({ error: 'STRIPE_SECRET_KEY is not configured' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    await expect(
      extractEdgeFunctionError(error, null, 'Could not start gateway checkout.'),
    ).resolves.toBe('Could not start gateway checkout.')
  })

  it('reads JSON message when error key is absent and safe', async () => {
    const error = new FunctionsHttpError(
      new Response(JSON.stringify({ message: 'Checkout already completed.' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    await expect(
      extractEdgeFunctionError(error, null, 'Could not load contacts.'),
    ).resolves.toBe('Checkout already completed.')
  })

  it('falls back when response body is not JSON', async () => {
    const error = new FunctionsHttpError(new Response('oops', { status: 500 }))

    await expect(
      extractEdgeFunctionError(error, null, 'Could not start gateway checkout.'),
    ).resolves.toBe('Could not start gateway checkout.')
  })

  it('explains FunctionsFetchError reachability failures without ops jargon', async () => {
    const error = new FunctionsFetchError({})

    const message = await extractEdgeFunctionError(
      error,
      null,
      'Could not send magic link.',
    )
    expect(message).toMatch(/Could not reach the server/)
    expect(message).not.toMatch(/service worker|Supabase/i)
  })
})
