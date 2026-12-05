/// <reference path="../_shared/deno.d.ts" />
import { RateLimitError, assertRateLimit } from '../_shared/rateLimit.ts'
import { errorResponse, handleCorsPreflight, jsonResponse } from '../_shared/http.ts'
import { createServiceClient, getAppUrl } from '../_shared/supabaseAdmin.ts'

interface PinPayload {
  email?: string
  pin?: string
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req)
  if (preflight) return preflight

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405)
  }

  try {
    const body = (await req.json()) as PinPayload
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const pin = typeof body.pin === 'string' ? body.pin.trim() : ''

    if (!email || !pin) {
      return errorResponse('Email and PIN are required', 400)
    }

    const supabase = createServiceClient()
    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      req.headers.get('x-real-ip') ??
      'unknown'

    try {
      await assertRateLimit(supabase, `agent-pin:email:${email}`, 10, 3_600)
      await assertRateLimit(supabase, `agent-pin:ip:${clientIp}`, 40, 3_600)
    } catch (error) {
      if (error instanceof RateLimitError) {
        return errorResponse('Too many PIN attempts. Try again later.', 429)
      }
      throw error
    }

    const { data: userId, error: verifyError } = await supabase.rpc('verify_agent_pin', {
      p_email: email,
      p_pin: pin,
    })

    if (verifyError) {
      console.error('verify_agent_pin failed:', verifyError.message)
      return errorResponse('Could not verify PIN', 500)
    }

    if (!userId) {
      return errorResponse('Invalid email or PIN', 401)
    }

    const { data: profile } = await supabase
      .from('users')
      .select('email')
      .eq('id', userId)
      .maybeSingle()

    if (!profile?.email) {
      return errorResponse('Invalid email or PIN', 401)
    }

    const appUrl = getAppUrl().replace(/\/$/, '')
    const callbackUrl = `${appUrl}/auth/callback`
    const { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({
      type: 'magiclink',
      email: profile.email,
      options: { redirectTo: callbackUrl },
    })

    const hashedToken = linkData?.properties?.hashed_token
    if (linkError || !hashedToken) {
      return errorResponse('Could not start PIN session', 500)
    }

    return jsonResponse({
      success: true,
      token_hash: hashedToken,
      type: 'magiclink',
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected error'
    console.error('sign-in-with-pin crashed:', message)
    return errorResponse(message, 500)
  }
})
