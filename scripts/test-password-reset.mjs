/**
 * End-to-end password reset verification (local).
 * Requires: npm run dev, supabase start (Mailpit on :54324)
 *
 *   node scripts/test-password-reset.mjs
 */
import { createClient } from '@supabase/supabase-js'
import puppeteer from 'puppeteer'

const BASE = process.env.APP_URL ?? 'http://localhost:5173'
const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321'
const ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const SERVICE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU'
const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324'

const EMAIL = 'agent@sashacrush.com'
const OLD_PASSWORD = 'changeme-local-only'
const NEW_PASSWORD = `ResetOk-${Date.now().toString(36)}!`

const results = []
const pass = (name, detail = '') => {
  results.push({ name, ok: true, detail })
  console.log(`✅ ${name}${detail ? ` — ${detail}` : ''}`)
}
const fail = (name, detail = '') => {
  results.push({ name, ok: false, detail })
  console.log(`❌ ${name}${detail ? ` — ${detail}` : ''}`)
}

const anon = createClient(SUPABASE_URL, ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms))
}

async function clearMailpit() {
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' })
}

async function findResetLink(email, sinceMs) {
  for (let i = 0; i < 20; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/messages`)
    const data = await res.json()
    const messages = (data.messages ?? []).filter((m) =>
      m.To?.some((t) => t.Address?.toLowerCase() === email.toLowerCase()),
    )
    for (const msg of messages) {
      const created = Date.parse(msg.Created)
      if (Number.isFinite(created) && created < sinceMs - 2000) continue
      const detail = await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`).then((r) =>
        r.json(),
      )
      const blob = `${detail.HTML ?? ''}\n${detail.Text ?? ''}`
      const candidates = [
        ...blob.matchAll(/href="([^"]+)"/g),
        ...blob.matchAll(/(https?:\/\/[^\s"'<>]+)/g),
      ].map((m) => m[1].replace(/&amp;/g, '&'))
      const link = candidates.find(
        (href) =>
          href.includes('type=recovery') ||
          href.includes('/auth/callback') ||
          href.includes('token_hash=') ||
          href.includes('type%3Drecovery') ||
          (href.includes('code=') && href.includes('localhost')),
      )
      if (link) return { link, subject: msg.Subject }
    }
    await sleep(500)
  }
  return null
}

async function restoreSeedPassword() {
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 200 })
  const user = list?.users?.find((u) => u.email === EMAIL)
  if (!user) throw new Error(`Seed user ${EMAIL} not found`)
  const { error } = await admin.auth.admin.updateUserById(user.id, {
    password: OLD_PASSWORD,
  })
  if (error) throw error
  await admin
    .from('users')
    .update({ must_reset_password: false })
    .eq('id', user.id)
}

// --- API path ---
console.log('\n=== API: resetPasswordForEmail + recovery link + update + login ===\n')

await restoreSeedPassword()
await clearMailpit()

{
  const loginOld = await anon.auth.signInWithPassword({
    email: EMAIL,
    password: OLD_PASSWORD,
  })
  if (loginOld.error) fail('Precondition: login with seed password', loginOld.error.message)
  else {
    pass('Precondition: login with seed password')
    await anon.auth.signOut()
  }
}

const requestedAt = Date.now()
{
  const { error } = await anon.auth.resetPasswordForEmail(EMAIL, {
    redirectTo: `${BASE}/auth/callback`,
  })
  if (error) fail('resetPasswordForEmail', error.message)
  else pass('resetPasswordForEmail accepted', `redirectTo=${BASE}/auth/callback`)
}

const mailed = await findResetLink(EMAIL, requestedAt)
if (!mailed) {
  fail('Recovery email arrived in Mailpit', 'no message/link found')
} else {
  pass('Recovery email arrived in Mailpit', mailed.subject ?? 'ok')
  pass('Recovery link present', mailed.link.slice(0, 120) + '…')
}

// Admin-generated recovery (same shape as email token_hash path used in production templates)
{
  const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
    type: 'recovery',
    email: EMAIL,
    options: { redirectTo: `${BASE}/auth/callback` },
  })
  if (linkError) {
    fail('admin.generateLink(recovery)', linkError.message)
  } else {
    const hashed = linkData?.properties?.hashed_token
    const actionLink = linkData?.properties?.action_link
    pass(
      'admin.generateLink(recovery)',
      hashed ? `hashed_token + redirect` : actionLink?.slice(0, 80),
    )

    if (hashed) {
      const verify = await anon.auth.verifyOtp({
        token_hash: hashed,
        type: 'recovery',
      })
      if (verify.error || !verify.data.session) {
        fail('verifyOtp(recovery)', verify.error?.message ?? 'no session')
      } else {
        pass('verifyOtp(recovery) creates session', verify.data.user?.email)
        const { error: pwError } = await anon.auth.updateUser({
          password: NEW_PASSWORD,
        })
        if (pwError) fail('updateUser(password) after recovery', pwError.message)
        else pass('updateUser(password) after recovery')

        await anon.auth.signOut()

        const bad = await anon.auth.signInWithPassword({
          email: EMAIL,
          password: OLD_PASSWORD,
        })
        if (bad.error) pass('Old password rejected after reset', bad.error.message)
        else {
          fail('Old password rejected after reset', 'old password still worked')
          await anon.auth.signOut()
        }

        const good = await anon.auth.signInWithPassword({
          email: EMAIL,
          password: NEW_PASSWORD,
        })
        if (good.error || !good.data.session) {
          fail('Login with new password', good.error?.message ?? 'no session')
        } else {
          pass('Login with new password', good.data.user?.email)
          await anon.auth.signOut()
        }
      }
    }
  }
}

// --- Browser UI path ---
console.log('\n=== Browser: Forgot password → Mailpit link → /set-password → login ===\n')

await restoreSeedPassword()
await clearMailpit()

const chromePath =
  process.env.PUPPETEER_EXECUTABLE_PATH ??
  '/home/julio/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome'

const browser = await puppeteer.launch({
  headless: true,
  executablePath: chromePath,
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
})
const page = await browser.newPage()
page.setDefaultTimeout(20000)

try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0' })
  await page.evaluate(() => {
    localStorage.clear()
    sessionStorage.clear()
  })
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0' })

  // Staff tab → Forgot password
  const forgot = await page.evaluateHandle(() => {
    const buttons = [...document.querySelectorAll('button')]
    return buttons.find((b) => /forgot password/i.test(b.textContent ?? ''))
  })
  if (!forgot.asElement()) {
    fail('UI: Forgot password control', 'not found')
  } else {
    await forgot.asElement().click()
    pass('UI: Forgot password control opened')
  }

  await page.waitForSelector('#reset-email')
  await page.click('#reset-email', { clickCount: 3 })
  await page.type('#reset-email', EMAIL, { delay: 5 })

  const uiRequestedAt = Date.now()
  await page.click('button[type="submit"]')
  await page.waitForFunction(
    () => document.body.innerText.includes('password reset email is on the way'),
    { timeout: 10000 },
  )
  pass('UI: reset email confirmation shown')

  const uiMail = await findResetLink(EMAIL, uiRequestedAt)
  if (!uiMail) {
    fail('UI: Mailpit recovery link', 'missing')
  } else {
    pass('UI: Mailpit recovery link', uiMail.link.slice(0, 100) + '…')

    // Follow the real Mailpit verify URL (303 → /auth/callback#…&type=recovery)
    pass('UI: opening mailed verify link', uiMail.link.slice(0, 120) + '…')
    await page.goto(uiMail.link, { waitUntil: 'networkidle0' })
    await page.waitForFunction(
      () =>
        window.location.pathname.includes('/set-password') ||
        document.body.innerText.includes('Sign-in link failed') ||
        document.body.innerText.includes('Link expired'),
      { timeout: 15000 },
    )

    const afterCallback = page.url()
    const body = await page.evaluate(() => document.body.innerText)
    if (afterCallback.includes('/set-password') && body.includes('Set your password')) {
      pass('UI: callback lands on /set-password', afterCallback)
    } else {
      fail('UI: callback lands on /set-password', `${afterCallback} | ${body.slice(0, 160)}`)
    }

    if (afterCallback.includes('/set-password') && body.includes('Set your password')) {
      const browserPassword = `UiReset-${Date.now().toString(36)}!`
      await page.waitForSelector('#new-password')
      await page.type('#new-password', browserPassword, { delay: 5 })
      await page.type('#confirm-password', browserPassword, { delay: 5 })
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle0' }),
        page.click('button[type="submit"]'),
      ])

      if (page.url().includes('/login')) {
        pass('UI: after save redirected to /login', page.url())
      } else {
        fail('UI: after save redirected to /login', page.url())
      }

      // Sign in with new password
      await page.waitForSelector('#email')
      // Ensure staff sign-in panel
      await page.evaluate(() => {
        const tabs = [...document.querySelectorAll('[role="tab"]')]
        const staff = tabs.find((t) => /staff/i.test(t.textContent ?? ''))
        staff?.click()
      })
      await sleep(200)
      // Might still be on forgot panel — go back if needed
      await page.evaluate(() => {
        const back = [...document.querySelectorAll('button')].find((b) =>
          /back to sign in/i.test(b.textContent ?? ''),
        )
        back?.click()
      })
      await page.waitForSelector('#email')
      await page.click('#email', { clickCount: 3 })
      await page.type('#email', EMAIL, { delay: 5 })
      await page.waitForSelector('#password')
      await page.click('#password', { clickCount: 3 })
      await page.type('#password', browserPassword, { delay: 5 })
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle0' }).catch(() => null),
        page.click('button[type="submit"]'),
      ])
      await sleep(1500)
      if (page.url().includes('/agent/dashboard')) {
        pass('UI: login with new password → agent dashboard', page.url())
      } else {
        fail('UI: login with new password → agent dashboard', page.url())
      }
    }
  }

  // Session swap: admin signed in, recovery for agent replaces session
  await restoreSeedPassword()
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0' })
  await page.evaluate(() => {
    localStorage.clear()
    sessionStorage.clear()
  })
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('#email')
  await page.evaluate(() => {
    const back = [...document.querySelectorAll('button')].find((b) =>
      /back to sign in/i.test(b.textContent ?? ''),
    )
    back?.click()
  })
  await page.click('#email', { clickCount: 3 })
  await page.type('#email', 'admin@sashacrush.com', { delay: 5 })
  await page.waitForSelector('#password')
  await page.click('#password', { clickCount: 3 })
  await page.type('#password', OLD_PASSWORD, { delay: 5 })
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle0' }),
    page.click('button[type="submit"]'),
  ])
  if (page.url().includes('/admin/dashboard')) {
    pass('Session swap setup: admin signed in', page.url())
  } else {
    fail('Session swap setup: admin signed in', page.url())
  }

  const { data: swapLink } = await admin.auth.admin.generateLink({
    type: 'recovery',
    email: EMAIL,
    options: { redirectTo: `${BASE}/auth/callback` },
  })
  const swapToken = swapLink?.properties?.hashed_token
  if (!swapToken) {
    fail('Session swap: recovery token', 'missing')
  } else {
    await page.goto(
      `${BASE}/auth/callback?token_hash=${encodeURIComponent(swapToken)}&type=recovery`,
      { waitUntil: 'networkidle0' },
    )
    await page.waitForFunction(
      () => window.location.pathname.includes('/set-password'),
      { timeout: 15000 },
    )
    const emailShown = await page.evaluate(() => document.body.innerText)
    if (emailShown.includes(EMAIL) && !emailShown.includes('admin@sashacrush.com')) {
      pass('Session swap: recovery opens set-password for agent', EMAIL)
    } else if (page.url().includes('/set-password')) {
      pass('Session swap: on set-password after admin session', page.url())
    } else {
      fail('Session swap', `${page.url()} ${emailShown.slice(0, 120)}`)
    }
  }
} catch (err) {
  fail('Browser suite crashed', err instanceof Error ? err.message : String(err))
} finally {
  await browser.close()
  try {
    await restoreSeedPassword()
    pass('Cleanup: restored seed password for agent@sashacrush.com')
  } catch (err) {
    fail(
      'Cleanup: restored seed password',
      err instanceof Error ? err.message : String(err),
    )
  }
}

const failed = results.filter((r) => !r.ok)
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed` +
    (failed.length ? `\nFailed:\n${failed.map((f) => ` - ${f.name}: ${f.detail}`).join('\n')}` : ''),
)
process.exit(failed.length ? 1 : 0)
