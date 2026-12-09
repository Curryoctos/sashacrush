#!/usr/bin/env node
/**
 * Live MFA E2E against local/hosted Supabase Auth TOTP.
 *
 * Requires:
 *   - Auth MFA TOTP enroll+verify enabled
 *   - VITE_SUPABASE_URL + service role or anon + admin password
 *   - `otplib` (devDependency)
 *
 * Usage:
 *   node scripts/test-staff-mfa.mjs
 */
import { createClient } from '@supabase/supabase-js'
import { authenticator } from 'otplib'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

function loadEnvFile(name) {
  const path = resolve(process.cwd(), name)
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 0) continue
    const key = trimmed.slice(0, eq).trim()
    const value = trimmed.slice(eq + 1).trim()
    if (!(key in process.env)) process.env[key] = value
  }
}

loadEnvFile('.env.local')
loadEnvFile('.env')

const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
const anon =
  process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY
const email = process.env.MFA_TEST_EMAIL || 'admin@sashacrush.com'
const password = process.env.MFA_TEST_PASSWORD || 'changeme-local-only'

if (!url || !anon) {
  console.error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY')
  process.exit(1)
}

const supabase = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
})

let passed = 0
let failed = 0

function ok(label) {
  passed += 1
  console.log(`  ✓ ${label}`)
}

function fail(label, err) {
  failed += 1
  console.error(`  ✗ ${label}`)
  console.error(`    ${err instanceof Error ? err.message : String(err)}`)
}

async function cleanupFactors(client) {
  const { data, error } = await client.auth.mfa.listFactors()
  if (error) throw error
  for (const factor of data.all ?? []) {
    if (factor.factor_type === 'totp') {
      await client.auth.mfa.unenroll({ factorId: factor.id })
    }
  }
}

console.log(`Staff MFA E2E → ${url} as ${email}`)

const { data: signedIn, error: signInError } =
  await supabase.auth.signInWithPassword({ email, password })
if (signInError || !signedIn.session) {
  fail('sign in', signInError ?? new Error('No session'))
  process.exit(1)
}
ok('sign in (AAL1 password session)')

try {
  await cleanupFactors(supabase)
  ok('clear existing TOTP factors')

  const { data: enroll, error: enrollError } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: 'MFA test',
  })
  if (enrollError || !enroll) throw enrollError ?? new Error('enroll failed')
  ok('enroll TOTP factor')

  const secret = enroll.totp.secret
  const code = authenticator.generate(secret)

  const { data: challenge, error: challengeError } =
    await supabase.auth.mfa.challenge({ factorId: enroll.id })
  if (challengeError || !challenge) {
    throw challengeError ?? new Error('challenge failed')
  }
  ok('challenge issued')

  const { error: verifyError } = await supabase.auth.mfa.verify({
    factorId: enroll.id,
    challengeId: challenge.id,
    code,
  })
  if (verifyError) throw verifyError
  ok('verify enrollment (factor verified + AAL2)')

  const { data: aal, error: aalError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aalError) throw aalError
  if (aal.currentLevel !== 'aal2') {
    throw new Error(`expected aal2, got ${aal.currentLevel}`)
  }
  ok(`assurance level is ${aal.currentLevel}`)

  // Fresh password login returns AAL1 even with enrolled factor.
  await supabase.auth.signOut()
  const { error: againError } = await supabase.auth.signInWithPassword({
    email,
    password,
  })
  if (againError) throw againError

  const { data: aalAgain, error: aalAgainError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aalAgainError) throw aalAgainError
  if (!(aalAgain.currentLevel === 'aal1' && aalAgain.nextLevel === 'aal2')) {
    throw new Error(
      `expected aal1→aal2 after password login, got ${aalAgain.currentLevel}→${aalAgain.nextLevel}`,
    )
  }
  ok('password re-login needs AAL2 challenge')

  const { data: factors } = await supabase.auth.mfa.listFactors()
  const verified = factors?.totp.find((f) => f.status === 'verified')
  if (!verified) throw new Error('verified factor missing after re-login')

  const challengeCode = authenticator.generate(secret)
  const { data: challenge2, error: challenge2Error } =
    await supabase.auth.mfa.challenge({ factorId: verified.id })
  if (challenge2Error || !challenge2) {
    throw challenge2Error ?? new Error('re-challenge failed')
  }
  const { error: verify2Error } = await supabase.auth.mfa.verify({
    factorId: verified.id,
    challengeId: challenge2.id,
    code: challengeCode,
  })
  if (verify2Error) throw verify2Error
  ok('challenge verify after password login restores AAL2')

  await cleanupFactors(supabase)
  ok('cleanup factors after test')
} catch (err) {
  fail('MFA flow', err)
  try {
    await cleanupFactors(supabase)
  } catch {
    // ignore cleanup errors after failure
  }
}

await supabase.auth.signOut()

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed > 0 ? 1 : 0)
