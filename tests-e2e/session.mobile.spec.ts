import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

test('revocation exits a protected view and explains how to sign in again', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: uiSupabaseModule }),
  )
  await page.goto('/settings')
  await expect(page.locator('main').first()).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('mock-revoke-session')))
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === '/login' &&
      url.searchParams.get('reason') === 'expired' &&
      url.searchParams.get('redirect') === '/settings',
  )
  await expect(page.getByText('登录状态已失效，请重新登录。')).toBeVisible()
})
