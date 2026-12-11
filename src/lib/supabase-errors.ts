import type { PostgrestError } from '@supabase/supabase-js'

const UNSAFE_DETAIL =
  /\b[A-Z][A-Z0-9_]*(?:_KEY|_SECRET|_TOKEN|_PASSWORD|_URL|_DSN)\b|not configured|VITE_|SUPABASE_|permission denied for|violates row-level/i

export function formatSupabaseError(error: PostgrestError | Error): string {
  if ('code' in error && error.code === '42501') {
    return 'Permission denied. You do not have access to perform this action.'
  }

  if ('code' in error && error.code === 'PGRST116') {
    return 'Record not found or access denied.'
  }

  const message = error.message?.trim()
  if (!message || UNSAFE_DETAIL.test(message)) {
    return 'Something went wrong. Please try again.'
  }

  return message
}

export function isRlsViolation(error: PostgrestError): boolean {
  return error.code === '42501' || error.code === 'PGRST301'
}
