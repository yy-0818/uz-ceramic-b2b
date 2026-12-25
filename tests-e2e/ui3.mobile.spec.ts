import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
test('layout search, access, preferences and return navigation', async ({ page, baseURL, isMobile }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: isMobile ? 390 : 1440, height: isMobile ? 844 : 930 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: uiSupabaseModule }),
  )
  const shot = async (name: string) => {
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
    if (process.env.UI3_SHOTS)
      await page.screenshot({
        path: process.env.UI3_SHOTS + '/' + name + (isMobile ? '-phone' : '-desktop') + '.png',
        animations: 'disabled',
        scale: 'css',
      })
  }
  await page.goto('/settings')
  await expect(page.locator('main input').first()).toBeVisible()
  await shot('settings')
  if (!isMobile) {
    const section = page.locator('.app-sidebar button').filter({ hasText: '商品与库存' })
    await section.click()
    await expect(page.locator('.app-sidebar a[href="/catalog"]')).toBeHidden()
    await page.reload()
    await expect(section).toHaveAttribute('aria-expanded', 'false')
    await section.click()
  }
  await page.locator('.quick-launch').click()
  const palette = page.locator('.quick-dialog')
  await palette.locator('input').fill('QA-882')
  await palette.getByRole('option', { name: '订单', exact: true }).click()
  await expect(page.locator('main input[type=search]').first()).toHaveValue('QA-882')
  await page.locator('main input[type=search]').first().fill('')
  await shot('orders')
  await page.goBack()
  await expect(page).toHaveURL(/settings/)
  await page.locator('.quick-launch').click()
  await palette.locator('input').fill('QA-123')
  await palette.getByRole('option', { name: /^账[号户]$/ }).click()
  await expect(page.locator('main input[type=search]').first()).toHaveValue('QA-123')
  await page.locator('main input[type=search]').first().fill('')
  await shot('accounts')
  await page.context().setOffline(true)
  await expect(page.getByText(/当前离线/)).toBeVisible()
  await page.context().setOffline(false)
  await expect(page.getByText(/当前离线/)).toBeHidden()
})
