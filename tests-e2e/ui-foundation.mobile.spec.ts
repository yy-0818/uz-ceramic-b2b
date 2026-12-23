import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

for (const theme of ['light', 'dark']) {
  test(`${theme} foundation fits mobile and desktop and keeps dialogs usable`, async ({ page, baseURL, isMobile }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
    await page.addInitScript((value) => {
      localStorage.setItem('app:theme', value)
      localStorage.setItem('app:locale', 'en')
    }, theme)
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({ contentType: 'application/javascript', body: uiSupabaseModule }),
    )
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('/settings/staff')
    const create = page.getByRole('button', { name: 'Add member', exact: true })
    await expect(create).toBeVisible()
    await page.screenshot({
      path: `/tmp/ios-foundation-desktop-${theme}.png`,
      fullPage: true,
      animations: 'disabled',
      scale: 'css',
    })
    await create.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    if (!isMobile) await expect(create).toBeFocused()
    await page.setViewportSize({ width: 320, height: 740 })
    await expect(
      page.getByRole('navigation', { name: /^(Mobile navigation|移动端导航|Мобильная навигация|Mobil navigatsiya)$/ }),
    ).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await create.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeFocused()
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.screenshot({
      path: `/tmp/ios-foundation-mobile-dialog-${theme}.png`,
      animations: 'disabled',
      scale: 'css',
    })
    await page.keyboard.press('Escape')
    await expect(page.locator('body')).not.toHaveCSS('pointer-events', 'none')
    await page.screenshot({
      path: `/tmp/ios-foundation-mobile-${theme}.png`,
      fullPage: true,
      animations: 'disabled',
      scale: 'css',
    })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await create.click()
    await expect(dialog).toHaveCSS('animation-duration', /0s|0.00001s/)
    await page.keyboard.press('Escape')
  })
}
