import { test, expect } from './fixtures'

test('winter decor follows the Tashkent date without resetting the form', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-19T18:58:00Z'))
  await page.goto('/login')
  const flake = page.locator('.snowfall i').first()
  const icon = page.locator('link[rel=icon]')
  const touch = page.locator('link[rel=apple-touch-icon]')
  const email = page.locator('#email')
  await email.fill('tile@example.com')
  await expect(icon).toHaveAttribute('href', '/icon-winter-192.png')
  await expect(flake).toHaveCSS('pointer-events', 'none')
  await expect(flake).toHaveCSS('animation-play-state', 'running')
  const start = await flake.evaluate((el) => getComputedStyle(el).transform)
  await expect.poll(() => flake.evaluate((el) => getComputedStyle(el).transform)).not.toBe(start)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(flake).toHaveCSS('animation-play-state', 'paused')
  await expect(page.locator('.trim')).toHaveCount(0)
  for (const [date, theme] of [
    ['2026-12-20', 'new-year'],
    ['2027-02-06', 'spring-festival'],
    ['2027-03-21', 'navruz'],
  ]) {
    await page.clock.setFixedTime(new Date(date))
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(page.locator('.trim.' + theme)).toBeVisible()
    await expect(icon).toHaveAttribute('href', '/icon-' + theme + '-192.png')
    await expect(touch).toHaveAttribute('href', '/icon-' + theme + '-180.png')
    await expect(page.locator('header h1 img')).toHaveAttribute('src', '/icon-' + theme + '-192.png')
    await expect(page.locator('.snowfall')).toHaveCount(theme === 'navruz' ? 0 : 1)
    await expect(email).toHaveValue('tile@example.com')
    const language = page.locator('.languages')
    const flowers = page.locator('.trim .right img')
    await expect.poll(async () => (await flowers.boundingBox())?.height ?? 0).toBeGreaterThan(0)
    const box = (await language.boundingBox())!
    expect((await flowers.boundingBox())!.y).toBeGreaterThan(box.y + box.height)
  }
  await page.clock.setFixedTime(new Date('2027-07-01'))
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await expect(page.locator('.snowfall, .trim, .snowy')).toHaveCount(0)
  await expect(icon).toHaveAttribute('href', '/icon-192.png')
  await expect(touch).toHaveAttribute('href', '/icon-192.png')
  await expect(email).toHaveValue('tile@example.com')
})

test('the auth pages share snow and remain usable on short screens', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-27'))
  await page.setViewportSize({ width: 320, height: 568 })
  for (const path of ['/login', '/forgot-password', '/reset-password', '/customer-invite']) {
    await page.goto(path)
    await expect(page.locator('.snowy .login-glass')).toBeVisible()
    await expect(page.locator('.trim.new-year')).toBeVisible()
    await expect(page.locator('.snowfall')).toBeVisible()
    await page.getByRole('combobox').click()
    await page.getByRole('option', { name: 'Oʻzbekcha' }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  }
})

test('an open login page updates at Tashkent midnight without a reload', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-31T18:59:00Z') })
  await page.goto('/login')
  await page.locator('#email').fill('tile@example.com')
  await expect(page.locator('.login-panel')).toContainText('© 2026')
  await page.clock.fastForward(61000)
  await expect(page.locator('.login-panel')).toContainText('© 2027')
  await expect(page.locator('.trim.new-year')).toBeVisible()
  await page.clock.fastForward(7 * 86400000)
  await expect(page.locator('.trim')).toHaveCount(0)
  await expect(page.locator('.snowfall')).toBeVisible()
  await expect(page.locator('link[rel=icon]')).toHaveAttribute('href', '/icon-winter-192.png')
  await expect(page.locator('#email')).toHaveValue('tile@example.com')
})
