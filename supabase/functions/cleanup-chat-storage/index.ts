/// <reference path="../_shared/deno.d.ts" />
import { requireServiceRole } from '../_shared/auth.ts'
import { errorResponse, handleCorsPreflight, jsonResponse } from '../_shared/http.ts'
import { createServiceClient } from '../_shared/supabaseAdmin.ts'

const DEFAULT_RETENTION_DAYS = 90
const CHAT_BUCKET = 'chat'
const BATCH_SIZE = 100

/**
 * Purge expired chat attachment objects and clear message refs.
 * Invoke with service-role bearer (cron / ops), optional body:
 *   { "retentionDays": 90, "dryRun": false }
 */
Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req)
  if (preflight) return preflight

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405)
  }

  try {
    requireServiceRole(req)

    let retentionDays = DEFAULT_RETENTION_DAYS
    let dryRun = false
    try {
      const body = (await req.json()) as {
        retentionDays?: number
        dryRun?: boolean
      }
      if (typeof body.retentionDays === 'number' && body.retentionDays >= 1) {
        retentionDays = Math.floor(body.retentionDays)
      }
      dryRun = Boolean(body.dryRun)
    } catch {
      // empty body is fine
    }

    const supabase = createServiceClient()
    const { data: expired, error: listError } = await supabase.rpc(
      'list_expired_chat_attachments',
      { p_retention_days: retentionDays },
    )

    if (listError) {
      return errorResponse(listError.message, 500)
    }

    const rows = (expired ?? []) as Array<{
      message_id: string
      attachment_path: string
      created_at: string
    }>

    const paths = [...new Set(rows.map((row) => row.attachment_path).filter(Boolean))]

    if (paths.length === 0) {
      return jsonResponse({
        success: true,
        retentionDays,
        dryRun,
        candidates: 0,
        deletedObjects: 0,
        clearedRefs: 0,
      })
    }

    if (dryRun) {
      return jsonResponse({
        success: true,
        retentionDays,
        dryRun: true,
        candidates: paths.length,
        samplePaths: paths.slice(0, 10),
      })
    }

    let deletedObjects = 0
    for (let i = 0; i < paths.length; i += BATCH_SIZE) {
      const chunk = paths.slice(i, i + BATCH_SIZE)
      const { error: removeError, data: removed } = await supabase.storage
        .from(CHAT_BUCKET)
        .remove(chunk)
      if (removeError) {
        console.error('chat storage remove failed:', removeError.message)
        return errorResponse(
          `Storage delete failed after ${deletedObjects} objects: ${removeError.message}`,
          500,
        )
      }
      deletedObjects += removed?.length ?? chunk.length
    }

    const { data: cleared, error: clearError } = await supabase.rpc(
      'clear_chat_attachment_refs',
      { p_paths: paths },
    )

    if (clearError) {
      return errorResponse(
        `Objects deleted but refs not cleared: ${clearError.message}`,
        500,
      )
    }

    return jsonResponse({
      success: true,
      retentionDays,
      dryRun: false,
      candidates: paths.length,
      deletedObjects,
      clearedRefs: Number(cleared ?? 0),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected error'
    if (message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401)
    }
    console.error('cleanup-chat-storage crashed:', message)
    return errorResponse(message, 500)
  }
})
