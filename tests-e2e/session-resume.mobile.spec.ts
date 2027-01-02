import type { Page } from '@playwright/test'
import { loadEnv } from 'vite'
import { expect, test } from './fixtures'

test.use({ serviceWorkers: 'block' })

const user = { id: 'buyer-1', email: 'buyer@example.test', role: 'authenticated', app_metadata: {}, user_metadata: {} }
const account = { id: 'account-1', parent_id: 'parent-1', account_name: 'Example', status: 'active' }
const profile = { id: user.id, account_id: account.id, role: 'customer', full_name: 'Example Buyer' }
const hour = 3600
const supabaseURL = loadEnv('development', process.cwd(), 'VITE_SUPABASE_URL').VITE_SUPABASE_URL

function session(issued: number, refresh_token: string) {
  const expires_at = issued + hour
  const payload = { session_id: 'session-1', sub: user.id, exp: expires_at, iat: issued, role: user.role }
  const access_token = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.c2ln'
  return { access_token, refresh_token, expires_at, expires_in: hour, user, token_type: 'bearer' }
}

// Exercise the installed SDK, including its persistence, refresh retries and SIGNED_OUT events.
// Only the network is mocked. No Supabase or other external connection leaves the browser.
async function openSettings(
  page: Page,
  origin: string,
  scenario: 'resume' | 'cold' | 'pageshow' | 'login' | 'profile',
  firstFailure?: 408 | 429 | 'offline' | 'revoked',
  beforeVerification?: () => Promise<void>,
) {
  const key = 'sb-' + new URL(supabaseURL).hostname.split('.')[0] + '-auth-token'
  const now = Math.floor(Date.now() / 1000)
  const resumeAt = now + 2 * hour
  const initial = session(now, 'first')
  const rotated = session(resumeAt, 'second')
  const refreshes: string[] = []
  const loginVisits: string[] = []
  let profileInterrupted = scenario === 'profile'
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame() && new URL(frame.url()).pathname === '/login') loginVisits.push(frame.url())
  })
  await page.routeWebSocket(
    (url) => url.host !== new URL(origin).host,
    (socket) => socket.close(),
  )
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin) return route.continue()
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      refreshes.push(request.postDataJSON().refresh_token)
      const headers = { 'X-Supabase-Api-Version': '2024-01-01' }
      if (firstFailure === 'revoked') {
        return route.fulfill({
          status: 400,
          headers,
          json: { code: 'refresh_token_not_found', message: 'Invalid Refresh Token: Refresh Token Not Found' },
        })
      }
      if (refreshes.length === 1 && firstFailure) {
        if (firstFailure === 'offline') return route.abort('internetdisconnected')
        return route.fulfill({ status: firstFailure, headers, json: { message: 'Try again' } })
      }
      return route.fulfill({ json: rotated })
    }
    if (url.pathname === '/auth/v1/user') {
      await beforeVerification?.()
      return route.fulfill({ json: user })
    }
    if (profileInterrupted && url.pathname.startsWith('/rest/v1/')) {
      if (url.pathname === '/rest/v1/accounts') profileInterrupted = false
      return route.fulfill({ status: 408, json: { message: 'Timeout' } })
    }
    if (url.pathname === '/rest/v1/rpc/catalog_startup_preview') {
      return route.fulfill({ json: { profile, account, categories: [], rows: [] } })
    }
    if (url.pathname.endsWith('/uzi-erp-customers')) return route.fulfill({ json: { accounts: [account] } })
    if (/^\/(auth|rest|functions)\/v1\//.test(url.pathname)) return route.fulfill({ json: [] })
    return route.abort()
  })
  await page.clock.install({ time: (scenario === 'cold' ? resumeAt : now) * 1000 })
  await page.addInitScript(
    ({ key, initial }) => {
      if (sessionStorage.getItem('seeded')) return
      sessionStorage.setItem('seeded', '1')
      localStorage.setItem('app:locale', 'zh')
      localStorage.setItem(key, JSON.stringify(initial))
    },
    { key, initial },
  )
  await page.goto(scenario === 'login' ? '/login?reason=expired&redirect=%2Fsettings' : '/settings')
  if (scenario === 'resume' || scenario === 'pageshow') {
    await expect(page.locator('#current-pwd')).toBeVisible({ timeout: 10_000 })
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    })
    // Jump past expiry without executing two hours of background timers.
    await page.clock.setSystemTime(resumeAt * 1000)
    expect(refreshes).toEqual([])
    await page.evaluate((withVisibilityChange) => {
      Reflect.deleteProperty(document, 'visibilityState')
      Reflect.deleteProperty(document, 'hidden')
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
      window.dispatchEvent(new Event('online'))
      if (withVisibilityChange) document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    }, scenario === 'resume')
  }
  const stored = () =>
    page.evaluate((key) => {
      const session = JSON.parse(localStorage.getItem(key) ?? 'null')
      return session && { id: session.user.id, refresh: session.refresh_token }
    }, key)
  return { stored, refreshes, loginVisits }
}

test.beforeEach(({ baseURL }) => {
  test.skip(
    !['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname) || !supabaseURL,
    'Local configured Vite only',
  )
})

for (const [scenario, failure] of [
  ['resume', 429],
  ['resume', 'offline'],
  ['cold', 408],
  ['pageshow', undefined],
] as const) {
  const trigger = failure
    ? `${scenario} recovers from ${failure}`
    : 'pageshow and online recover without visibilitychange'
  test(`${trigger} without leaving settings`, async ({ page, baseURL }) => {
    const { stored, refreshes, loginVisits } = await openSettings(page, new URL(baseURL!).origin, scenario, failure)
    await expect.poll(stored, { timeout: 10_000 }).toEqual({ id: user.id, refresh: 'second' })
    await expect(page.locator('#current-pwd')).toBeVisible()
    await expect(page).toHaveURL(/\/settings$/)
    expect(loginVisits).toEqual([])
    expect(refreshes).toEqual(failure ? ['first', 'first'] : ['first'])
  })
}

test('a stale expired-session link returns a valid signed-in user to settings', async ({ page, baseURL }) => {
  const { stored } = await openSettings(page, new URL(baseURL!).origin, 'login')
  await expect(page).toHaveURL(/\/settings$/, { timeout: 10_000 })
  await expect(page.locator('#current-pwd')).toBeVisible()
  expect(await stored()).toMatchObject({ id: user.id })
})

test('a profile read interrupted at startup can recover without another password', async ({ page, baseURL }) => {
  const { stored } = await openSettings(page, new URL(baseURL!).origin, 'profile')
  await expect(page.locator('#current-pwd')).toBeVisible({ timeout: 10_000 })
  await expect(page).toHaveURL(/\/settings$/)
  expect(await stored()).toMatchObject({ id: user.id })
})

test('a late verification cannot interrupt a new login form', async ({ page, baseURL }) => {
  let finish!: () => void
  const verify = new Promise<void>((resolve) => {
    finish = resolve
  })
  const started = page.waitForRequest((request) => new URL(request.url()).pathname === '/auth/v1/user')
  await openSettings(page, new URL(baseURL!).origin, 'login', undefined, () => verify)
  await started
  await page.locator('#email').fill('new@example.test')
  const verified = page.waitForResponse((response) => new URL(response.url()).pathname === '/auth/v1/user')
  finish()
  await verified
  await page.clock.runFor(500)
  await expect(page.locator('#email')).toHaveValue('new@example.test')
  await expect(page).toHaveURL(/\/login\?/)
})

test('a revoked refresh token on resume still requires sign-in', async ({ page, baseURL }) => {
  const { stored, refreshes } = await openSettings(page, new URL(baseURL!).origin, 'resume', 'revoked')
  await expect(page).toHaveURL(/\/login(?:\?|$)/)
  await expect.poll(stored).toBeNull()
  expect(refreshes).toEqual(['first'])
})
