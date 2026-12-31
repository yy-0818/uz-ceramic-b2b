import { test, expect } from './fixtures'
import type { Route } from '@playwright/test'

test('mobile login starts 3D alongside the textures and paints the preview independently', async ({
  page,
  baseURL,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local Vite only')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', { value: { effectiveType: '4g' } })
  })
  await page.clock.install({ time: new Date('2027-07-01T12:00:00Z') })
  await page.clock.pauseAt(new Date('2027-07-01T12:00:10Z'))
  let moduleRequest: Route | undefined
  let lastFace: Route | undefined
  await page.route('**/A12F098-512.webp', (route) => {
    lastFace = route
  })
  await page.route(/\/src\/views\/auth\/loginTiles\.ts(?:\?.*)?$/, (route) => {
    moduleRequest = route
  })
  await page.goto('/login', { waitUntil: 'domcontentloaded' })
  const faces = page.locator('.scene img')
  // Neither asset can finish until both requests have started.
  await expect.poll(() => !!lastFace && !!moduleRequest).toBe(true)
  await expect(page.locator('#email')).toBeEditable()
  await expect(faces.first()).toHaveJSProperty('naturalWidth', 512)
  await lastFace!.continue()
  await expect(faces).toHaveCount(3)
  for (const face of await faces.all()) {
    await expect(face).toBeVisible()
    await expect(face).toHaveJSProperty('naturalWidth', 512)
  }
  await expect(page.locator('.scene canvas')).toHaveCount(0)
  await moduleRequest!.continue()
})

test('mobile login loads textures only after a collapsed scene reopens', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local Vite only')
  const requested: string[] = []
  page.on('request', (r) => {
    if (r.resourceType() === 'image' && r.url().includes('/src/assets/auth/')) requested.push(r.url())
  })
  await page.setViewportSize({ width: 390, height: 420 })
  await page.goto('/login')
  await expect(page.locator('#email')).toBeEditable()
  await expect(page.locator('.scene')).toBeHidden()
  await expect(page.locator('.scene img, .scene canvas')).toHaveCount(0)
  expect(requested).toHaveLength(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.scene')).toBeVisible()
  await expect
    .poll(() =>
      page.locator('.scene img').evaluateAll((imgs: HTMLImageElement[]) => imgs.map((img) => img.naturalWidth)),
    )
    .toEqual([512, 512, 512])
  expect(requested).toHaveLength(3)
  for (const url of requested) expect(new URL(url).pathname).toMatch(/-512\.webp$/)
})

test('auth pages share the mobile language picker and desktop buttons', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  for (const path of ['/login', '/forgot-password', '/reset-password', '/customer-invite']) {
    await page.goto(path)
    const picker = page.getByRole('combobox', { name: /^(Language|语言|Язык|Til)$/ })
    await expect(picker).toBeVisible()
    await expect(page.getByRole('group', { name: /^(Language|语言|Язык|Til)$/ })).toBeHidden()
    await picker.click()
    await page.getByRole('option', { name: 'English' }).click()
    await expect(picker).toHaveText('English')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  }
  await expect(page.getByText('Activate your account')).toBeVisible()
  await page.getByRole('combobox').click()
  await page.getByRole('option', { name: '中文' }).click()
  await expect(page.getByText('客户账号激活')).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.getByRole('combobox')).toBeHidden()
  await page.getByRole('button', { name: 'English' }).click()
  await expect(page.getByText('Activate your account')).toBeVisible()
})

test('login action stays opaque and changes color when enabled', async ({ page }) => {
  await page.goto('/login')
  const action = page.locator('button[type="submit"]')
  await expect(action).toBeDisabled()
  await expect(action).toHaveCSS('opacity', '1')
  const disabled = await action.evaluate((el) => getComputedStyle(el).backgroundColor)
  await page.locator('input[type="email"]').fill('test@example.com')
  await page.locator('input[type="password"]').fill('Example1234')
  await expect(action).toBeEnabled()
  await expect(action).toHaveCSS('opacity', '1')
  await expect(action).not.toHaveCSS('background-color', disabled)
})

test('mobile login follows the keyboard viewport and keeps the card aligned when switching fields', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.clock.setFixedTime(new Date('2026-12-27'))
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.goto('/login')
  const card = page.locator('.login-glass')
  const email = page.locator('#email')
  const password = page.locator('#password')
  const submit = page.locator('button[type=submit]')
  const description = page.getByText('请使用企业邮箱登录')
  await expect(email).toBeVisible()
  await expect(description).toBeHidden()
  const initial = (await card.boundingBox())!
  expect(initial.height).toBeLessThan(270)
  expect(initial.width).toBeLessThan(360)
  await email.fill('mobile@example.com')
  expect(await card.boundingBox()).toEqual(initial)

  // Mobile WebKit can pan or shrink only the visual viewport while the layout stays 844px tall.
  const keyboard = async (height: number, top: number) => {
    await page.evaluate(
      ({ height, top }) => {
        const viewport = window.visualViewport!
        const resized = viewport.height !== height
        Object.defineProperties(viewport, {
          height: { configurable: true, value: height },
          offsetTop: { configurable: true, value: top },
        })
        viewport.dispatchEvent(new Event(resized ? 'resize' : 'scroll'))
      },
      { height, top },
    )
    await expect
      .poll(async () => {
        const { y, height: cardHeight } = (await card.boundingBox())!
        return y >= top && y + cardHeight <= top + height
      })
      .toBe(true)
  }
  await keyboard(560, 104)
  const expanded = (await card.boundingBox())!
  await keyboard(458, 104)
  const editing = (await card.boundingBox())!
  // Collapsing the decor must not add another jump to the viewport movement.
  expect(expanded.y - editing.y).toBeCloseTo(560 - 458)
  await password.fill('Example1234')
  expect(await card.boundingBox()).toEqual(editing)
  await expect(submit).toBeEnabled()
  await keyboard(458, 156)
  expect((await card.boundingBox())!.y).toBeCloseTo(editing.y + 52)
  // The snow mask must move with the panel even on a pan with no resize.
  await expect
    .poll(() => page.locator('.snowfall').evaluate((el) => getComputedStyle(el).clipPath))
    .toContain(`${editing.y + 52}px`)
  await keyboard(284, 170)
  await password.blur()
  await keyboard(844, 0)
  expect(await card.boundingBox()).toEqual(initial)
  await expect(email).toHaveValue('mobile@example.com')
  await expect(password).toHaveValue('Example1234')
})

test('login fits a resized mobile window and keeps its desktop description', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.goto('/login?reason=expired')
  await expect(page.getByRole('alert')).toBeVisible()
  await page.locator('#email').focus()
  await page.setViewportSize({ width: 320, height: 420 })
  const password = page.locator('#password')
  await password.focus()
  await expect(page.locator('button[type=submit]')).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
  const eye = page.locator('.login-glass [aria-pressed]')
  expect((await eye.boundingBox())!.y).toBe((await password.boundingBox())!.y)
  await eye.click()
  await expect(password).toHaveAttribute('type', 'text')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.getByText('请使用企业邮箱登录')).toBeVisible()
})
