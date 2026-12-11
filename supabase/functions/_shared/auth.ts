import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { getEnv, requireEnv } from './env.ts'

export type StaffRole = 'admin' | 'agent'
export type UserRole = StaffRole | 'executive' | 'seller'

export interface AuthenticatedUser {
  userId: string
  role: UserRole
  client: SupabaseClient
  accessToken: string
  aal: 'aal1' | 'aal2' | string
}

export interface AuthenticatedStaff {
  userId: string
  role: StaffRole
  client: SupabaseClient
  accessToken: string
  aal: string
}

function bearerToken(req: Request): string | null {
  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return null
  }

  return authHeader.slice(7)
}

function readJwtAal(token: string): string {
  try {
    const payloadPart = token.split('.')[1]
    if (!payloadPart) return 'aal1'
    const json = atob(payloadPart.replace(/-/g, '+').replace(/_/g, '/'))
    const payload = JSON.parse(json) as { aal?: string }
    return typeof payload.aal === 'string' && payload.aal.length > 0
      ? payload.aal
      : 'aal1'
  } catch {
    return 'aal1'
  }
}

/** Mirror client mfaPolicy: prod / non-local APP_URL requires staff MFA. */
export function isStaffMfaRequiredServer(): boolean {
  const override = getEnv('STAFF_MFA_REQUIRED')?.trim().toLowerCase()
  if (override === 'true' || override === '1') return true
  if (override === 'false' || override === '0') return false

  const appUrl = (getEnv('APP_URL') ?? '').trim().toLowerCase()
  if (!appUrl) return false
  if (
    appUrl.includes('localhost') ||
    appUrl.includes('127.0.0.1') ||
    appUrl.includes('0.0.0.0')
  ) {
    return false
  }
  return true
}

/** Webhook handlers: require service role bearer (Supabase DB webhooks). */
export function requireServiceRole(req: Request): void {
  const token = bearerToken(req)
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY')

  if (!token || !serviceKey || token !== serviceKey) {
    throw new Error('Unauthorized')
  }
}

async function authenticateRequest(req: Request): Promise<AuthenticatedUser> {
  const token = bearerToken(req)
  if (!token) {
    throw new Error('Unauthorized')
  }

  const supabaseUrl = requireEnv('SUPABASE_URL', getEnv('SUPABASE_URL'))
  const anonKey = requireEnv('SUPABASE_ANON_KEY', getEnv('SUPABASE_ANON_KEY'))

  const client = createClient(supabaseUrl, anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  })

  const {
    data: { user },
    error: userError,
  } = await client.auth.getUser(token)

  if (userError || !user) {
    throw new Error('Unauthorized')
  }

  const { data: profile, error: profileError } = await client
    .from('users')
    .select('role, is_active')
    .eq('id', user.id)
    .single()

  if (profileError || !profile?.role) {
    throw new Error('Forbidden')
  }

  if (profile.is_active === false) {
    throw new Error('Forbidden')
  }

  return {
    userId: user.id,
    role: profile.role as UserRole,
    client,
    accessToken: token,
    aal: readJwtAal(token),
  }
}

/**
 * Money-moving staff actions: when MFA is required (or the user already
 * enrolled TOTP), the JWT must be aal2.
 */
export async function assertStaffMoneyMfa(
  user: Pick<AuthenticatedUser, 'client' | 'aal'>,
): Promise<void> {
  const requiredByEnv = isStaffMfaRequiredServer()
  let mustBeAal2 = requiredByEnv

  if (!mustBeAal2) {
    try {
      const { data } = await user.client.auth.mfa.listFactors()
      const hasTotp = (data?.totp ?? []).some(
        (factor) => factor.status === 'verified',
      )
      mustBeAal2 = hasTotp
    } catch {
      // If factor listing fails, fall through to env-only policy.
    }
  }

  if (mustBeAal2 && user.aal !== 'aal2') {
    throw new Error('MFA required')
  }
}

/** Any authenticated portal user. */
export async function requireAuthenticatedUser(req: Request): Promise<AuthenticatedUser> {
  return authenticateRequest(req)
}

/** Client-invoked functions: verify JWT and admin/agent role. */
export async function requireAuthenticatedStaff(req: Request): Promise<AuthenticatedStaff> {
  const user = await authenticateRequest(req)

  if (user.role !== 'admin' && user.role !== 'agent') {
    throw new Error('Forbidden')
  }

  return {
    userId: user.userId,
    role: user.role,
    client: user.client,
    accessToken: user.accessToken,
    aal: user.aal,
  }
}

export interface AuthenticatedAdmin {
  userId: string
  role: 'admin'
  client: SupabaseClient
  accessToken: string
  aal: string
}

export interface AdminAuthOptions {
  /** Require AAL2 when staff MFA policy says so (money-moving edges). */
  requireMoneyMfa?: boolean
}

/** Map auth helper errors to HTTP status + client-safe message. */
export function authErrorResponse(message: string): { status: number; message: string } {
  if (message === 'Unauthorized') {
    return { status: 401, message }
  }
  if (message === 'Forbidden') {
    return { status: 403, message }
  }
  if (message === 'MFA required') {
    return {
      status: 403,
      message: 'Complete staff MFA before performing this money action.',
    }
  }
  return { status: 500, message }
}

/** Client-invoked functions: verify JWT and admin role only. */
export async function requireAuthenticatedAdmin(
  req: Request,
  options?: AdminAuthOptions,
): Promise<AuthenticatedAdmin> {
  const user = await authenticateRequest(req)

  if (user.role !== 'admin') {
    throw new Error('Forbidden')
  }

  if (options?.requireMoneyMfa) {
    await assertStaffMoneyMfa(user)
  }

  return {
    userId: user.userId,
    role: 'admin',
    client: user.client,
    accessToken: user.accessToken,
    aal: user.aal,
  }
}
