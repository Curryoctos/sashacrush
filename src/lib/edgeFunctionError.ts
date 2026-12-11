/**
 * Supabase FunctionsHttpError.message is always the generic
 * "Edge Function returned a non-2xx status code". The real payload lives on
 * error.context as a Response — read it so callers can show actionable text.
 *
 * FunctionsFetchError ("Failed to send a request to the Edge Function") means
 * the browser never got a usable HTTP response (network, CORS, SW, wrong URL).
 */

const FETCH_FAIL =
  /Failed to send a request to the Edge Function|Failed to fetch|NetworkError|Load failed/i

const GENERIC_HTTP =
  /Edge Function returned a non-2xx status code/i

/** Hide secret names, env keys, and ops jargon from end users. */
const UNSAFE_DETAIL =
  /\b[A-Z][A-Z0-9_]*(?:_KEY|_SECRET|_TOKEN|_PASSWORD|_URL|_DSN)\b|not configured|VITE_|SUPABASE_|service.?worker|npx supabase|\.env/i

function sanitizeUserFacingDetail(detail: string, fallback: string): string {
  const trimmed = detail.trim()
  if (!trimmed) return fallback
  if (UNSAFE_DETAIL.test(trimmed)) {
    return fallback
  }
  return trimmed
}

export async function extractEdgeFunctionError(
  error: unknown,
  data: unknown,
  fallback: string,
): Promise<string> {
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    return sanitizeUserFacingDetail(String(data.error), fallback)
  }

  if (error && typeof error === 'object' && 'context' in error) {
    const context = (error as { context?: unknown }).context

    if (context instanceof Response) {
      try {
        const body: unknown = await context.clone().json()
        if (body && typeof body === 'object') {
          if ('error' in body && body.error) {
            return sanitizeUserFacingDetail(String(body.error), fallback)
          }
          if ('message' in body && body.message) {
            return sanitizeUserFacingDetail(String(body.message), fallback)
          }
        }
      } catch {
        // Fall through to other extractors.
      }
    }

    if (context && typeof context === 'object' && 'body' in context) {
      const body = (context as { body?: unknown }).body
      if (body && typeof body === 'object' && 'error' in body && body.error) {
        return sanitizeUserFacingDetail(
          String((body as { error: unknown }).error),
          fallback,
        )
      }
    }
  }

  if (error instanceof Error && error.message) {
    if (FETCH_FAIL.test(error.message)) {
      return `${fallback} Could not reach the server. Check your connection and try again.`
    }
    if (!GENERIC_HTTP.test(error.message)) {
      return sanitizeUserFacingDetail(error.message, fallback)
    }
    return fallback
  }

  return fallback
}

export function isEdgeReachabilityError(message: string): boolean {
  return FETCH_FAIL.test(message) || /Could not reach the server/i.test(message)
}
