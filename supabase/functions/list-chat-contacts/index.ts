/// <reference path="../_shared/deno.d.ts" />
import { requireAuthenticatedUser } from '../_shared/auth.ts'
import { errorResponse, handleCorsPreflight, jsonResponse } from '../_shared/http.ts'
import { createServiceClient } from '../_shared/supabaseAdmin.ts'

interface ListPayload {
  channel?: 'seller_channel' | 'executive_channel'
  landId?: string | null
  projectId?: string | null
  query?: string
}

interface ContactRow {
  id: string
  email: string
  full_name: string | null
  role: string
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req)
  if (preflight) return preflight

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405)
  }

  try {
    const caller = await requireAuthenticatedUser(req)
    const body = (await req.json()) as ListPayload
    const channel = body.channel
    const landId = body.landId ?? null
    const projectId = body.projectId ?? null
    const needle = (body.query ?? '').trim().toLowerCase()

    if (channel !== 'seller_channel' && channel !== 'executive_channel') {
      return errorResponse('channel is required', 400)
    }

    if (caller.role === 'community') {
      return errorResponse('Forbidden', 403)
    }

    let roleFilter: string[] = []

    if (channel === 'executive_channel') {
      if (landId || projectId) {
        return errorResponse('Executive chat cannot be land/project scoped', 400)
      }
      if (caller.role === 'admin') roleFilter = ['executive']
      else if (caller.role === 'executive') roleFilter = ['admin']
      else return errorResponse('Forbidden', 403)
    } else if (projectId) {
      if (caller.role !== 'admin' && caller.role !== 'agent') {
        return errorResponse('Forbidden', 403)
      }
      roleFilter = ['admin', 'agent']
    } else if (landId) {
      if (caller.role === 'seller') {
        roleFilter = ['admin', 'agent']
      } else if (caller.role === 'admin' || caller.role === 'agent') {
        roleFilter = ['admin', 'agent', 'seller']
      } else {
        return errorResponse('Forbidden', 403)
      }
    } else {
      return errorResponse('landId or projectId is required for seller_channel', 400)
    }

    // Directory lookup via service role; eligibility still gated by chat_peer_allowed under caller JWT.
    const supabase = createServiceClient()
    const { data: users, error } = await supabase
      .from('users')
      .select('id, email, full_name, role, is_active')
      .in('role', roleFilter)
      .eq('is_active', true)
      .neq('id', caller.userId)
      .order('full_name', { ascending: true, nullsFirst: false })
      .limit(200)

    if (error) {
      return errorResponse(error.message, 500)
    }

    let candidates = (users ?? []) as ContactRow[]

    if (needle) {
      candidates = candidates.filter((c) => {
        const hay = `${c.full_name ?? ''} ${c.email} ${c.role}`.toLowerCase()
        return hay.includes(needle)
      })
    }

    const contacts: ContactRow[] = []
    for (const c of candidates) {
      const { data: allowed, error: allowError } = await caller.client.rpc(
        'chat_peer_allowed',
        {
          p_channel: channel,
          p_land_id: landId,
          p_project_id: projectId,
          p_peer_id: c.id,
        },
      )
      if (allowError) {
        console.error('chat_peer_allowed failed:', allowError.message)
        continue
      }
      if (allowed === true) {
        contacts.push({
          id: c.id,
          email: c.email,
          full_name: c.full_name,
          role: c.role,
        })
      }
    }

    return jsonResponse({ success: true, contacts })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected error'
    if (message === 'Unauthorized' || message === 'Forbidden') {
      return errorResponse(message, message === 'Unauthorized' ? 401 : 403)
    }
    console.error('list-chat-contacts crashed:', message)
    return errorResponse(message, 500)
  }
})
