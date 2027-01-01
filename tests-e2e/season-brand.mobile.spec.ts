import { expect, test } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const customer = uiSupabaseModule
  .replace("role: 'admin', is_super_admin: !window.__ordinaryAdmin", "role: 'customer', is_super_admin: false")
  .replace(
    "if(name==='save_workspace')",
    "if(name==='rpc_notifications_unread_count')return {data:0,error:null}; if(name==='save_workspace')",
  )
  .replace(
    "if(name==='workspace_queue'){",
    `if(name==='workspace_queue'){
      if (window.brandRefreshGate) await window.brandRefreshGate`,
  )

test.use({ serviceWorkers: 'block' })
test.beforeEach(async ({ page, baseURL }) => {
  const local = new URL(baseURL!)
  test.skip(!['localhost', '127.0.0.1'].includes(local.hostname), 'Local mocks only')
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== local.origin) return route.abort()
    if (url.pathname === '/src/lib/supabase.ts')
      return route.fulfill({ contentType: 'application/javascript', body: customer })
    return route.continue()
  })
  await page.addInitScript(() => {
    if (!localStorage.getItem('app:locale')) localStorage.setItem('app:locale', 'zh')
  })
})

for (const locale of ['zh', 'ru', 'uz', 'en']) {
  test(`pull mark stays anchored across translated states and small reversals (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: locale === 'zh' ? 390 : 320, height: 740 })
    await page.addInitScript((lang) => localStorage.setItem('app:locale', lang), locale)
    await page.goto('/workspace')
    const desk = page.locator('.desk')
    const tray = page.locator('main > .tile-pull')
    await expect(desk.locator('.tasks .queue strong')).toHaveText('0')
    await expect(page.locator('html')).toHaveAttribute('lang', new RegExp('^' + locale))
    await page.evaluate(() => window.scrollTo(0, 0))
    const touch = (type: string, dy = 0) =>
      desk.evaluate(
        (el, [type, dy]) => {
          const e = new Event(type, { bubbles: true, cancelable: true })
          Object.defineProperty(e, 'touches', {
            value: type === 'touchend' ? [] : [{ clientX: 150, clientY: 120 + dy }],
          })
          el.dispatchEvent(e)
        },
        [type, dy] as const,
      )
    const center = async (state: string) => {
      await expect.poll(() => tray.getAttribute('data-state'), { intervals: [50] }).toBe(state)
      return tray.evaluate((el) => {
        const rect = el.querySelector('[data-refresh-mark]')!.getBoundingClientRect()
        const text = el.querySelector('.pull-caption > span')!
        if (text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > el.clientHeight)
          throw Error('clipped caption')
        return rect.left + rect.width / 2
      })
    }
    const deskTop = () => desk.evaluate((el) => el.getBoundingClientRect().top)
    const initial = await deskTop()
    await touch('touchstart')
    // Chrome can deliver the first move only after the finger has already travelled 19px.
    await touch('touchmove', 19)
    const firstStep = (await deskTop()) - initial
    expect(firstStep).toBeGreaterThan(0)
    expect(firstStep).toBeLessThan(10)
    await touch('touchmove', 98)
    const x = await center('pull')
    for (const dy of [104, 102, 108, 96]) {
      await touch('touchmove', dy)
      expect(Math.abs((await center('release')) - x)).toBeLessThan(1)
    }
    const beforeDisarm = await deskTop()
    expect(beforeDisarm - initial).toBeCloseTo((86 * 96) / 104, 1)
    await touch('touchmove', 95)
    await expect(tray).toHaveAttribute('data-state', 'pull')
    // Disarming must not move the workspace farther than the one-pixel drag.
    expect(Math.abs(beforeDisarm - (await deskTop()))).toBeLessThanOrEqual(1)
    await touch('touchmove', 268)
    expect((await deskTop()) - initial).toBeCloseTo(110, 1)
    await touch('touchend')
    expect(Math.abs((await center('refreshing')) - x)).toBeLessThan(1)
    expect(Math.abs((await center('done')) - x)).toBeLessThan(1)
    // The caption and mark should remain visible until the panel is nearly closed.
    const emptyHeight = await tray.evaluate(async (el) => {
      while (el.getBoundingClientRect().height > 0) {
        const stage = el.querySelector('.pull-stage')
        if (!stage || Number(getComputedStyle(stage).opacity) < 0.05) return el.getBoundingClientRect().height
        await new Promise(requestAnimationFrame)
      }
      return 0
    })
    expect(emptyHeight).toBeLessThan(12)
    await expect(tray).toHaveCSS('height', '0px')
  })
}

test('season changes at Tashkent midnight preserve the open customer workspace draft', async ({ page, isMobile }) => {
  const width = isMobile ? 390 : 1440
  await page.setViewportSize({ width, height: 844 })
  await page.clock.setFixedTime(new Date('2026-12-19T18:59:59Z'))
  await page.goto('/workspace')
  const root = page.locator('html')
  const logo = page
    .locator(isMobile ? 'header.app-header img[src^="/icon-"]' : 'aside.app-sidebar img[src^="/icon-"]')
    .first()
  await expect(root).toHaveAttribute('data-season', 'winter')
  await expect(logo).toBeVisible()
  await expect(logo).toHaveAttribute('src', '/icon-winter-192.png')
  const desk = page.locator('.desk')
  await desk.getByRole('button', { name: '编辑', exact: true }).click()
  const prices = desk.locator('#desk-pins').getByRole('button', { name: '价格表', exact: true })
  await prices.click()
  for (const [timestamp, theme, icon] of [
    ['2026-12-19T19:00:00Z', 'new-year', '/icon-new-year-192.png'],
    ['2027-02-06T00:00:00Z', 'spring-festival', '/icon-spring-festival-192.png'],
    ['2027-03-21T00:00:00Z', 'navruz', '/icon-navruz-192.png'],
    ['2027-04-15T00:00:00Z', 'spring', '/icon-192.png'],
    ['2027-07-15T00:00:00Z', 'summer', '/icon-192.png'],
    ['2027-10-15T00:00:00Z', 'autumn', '/icon-192.png'],
  ] as const) {
    await page.clock.setFixedTime(new Date(timestamp))
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
    await expect(root).toHaveAttribute('data-season', theme)
    await expect(logo).toHaveAttribute('src', icon)
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', icon)
    await expect(prices).toHaveAttribute('aria-pressed', 'true')
    expect(await root.evaluate((el) => el.scrollWidth), theme).toBeLessThanOrEqual(width)
  }
  expect(await page.evaluate(() => sessionStorage.getItem('mock-layout'))).toBeNull()
})

test('seasonal pull mark tracks the gesture and finishes the customer refresh with reduced motion', async ({
  page,
  isMobile,
}) => {
  const width = isMobile ? 320 : 390
  await page.setViewportSize({ width, height: 780 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.setFixedTime(new Date('2027-03-21T00:00:00Z'))
  await page.goto('/workspace')
  await expect(page.locator('header.app-header img[src^="/icon-"]')).toHaveAttribute('src', '/icon-navruz-192.png')
  const desk = page.locator('.desk')
  const tray = page.locator('main > .tile-pull')
  const mark = tray.locator('[data-refresh-mark]')
  await expect(desk.locator('.tasks .queue strong')).toHaveText('0')
  await expect(tray).toHaveAttribute('data-state', 'idle')
  await page.evaluate(() => {
    window.scrollTo(0, 0)
    Reflect.set(
      window,
      'brandRefreshGate',
      new Promise<void>((resolve) => Reflect.set(window, 'finishBrandRead', resolve)),
    )
  })
  const touch = (type: 'touchstart' | 'touchmove' | 'touchend', y: number) =>
    desk.evaluate(
      (el, [type, y]) => {
        const event = new Event(type, { bubbles: true, cancelable: true })
        Object.defineProperty(event, 'touches', { value: y ? [{ clientX: 150, clientY: y }] : [] })
        el.dispatchEvent(event)
      },
      [type, y] as const,
    )
  await touch('touchstart', 120)
  await touch('touchmove', 172)
  await expect(tray).toHaveAttribute('data-state', 'pull')
  await expect(mark).toHaveAttribute('data-progress', '50')
  const tile = mark.locator('img')
  await expect(tile).toHaveAttribute('src', '/icon-navruz-192.png')
  const pieces = mark.locator('.tile')
  await expect(pieces).toHaveCount(4)
  await expect(pieces.first()).toBeHidden()
  // WebKit may still report a zero-height tray on the first frame. Measure both centers in the same layout pass.
  await expect(tile).toBeVisible()
  const offset = await tile.evaluate((img) => {
    const frame = img.closest('[data-refresh-mark]')!.getBoundingClientRect()
    const face = img.getBoundingClientRect()
    return Math.abs(face.y + face.height / 2 - (frame.y + frame.height / 2))
  })
  expect(offset).toBeLessThan(1)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(pieces.first()).toBeVisible()
  await expect(pieces.first()).toHaveCSS('background-image', /icon-navruz-192\.png/)
  const position = () => pieces.first().evaluate((el) => getComputedStyle(el).transform)
  const halfway = await position()
  await touch('touchmove', 202)
  await expect.poll(position).not.toBe(halfway)
  await touch('touchmove', 172)
  await expect.poll(position).toBe(halfway)
  await touch('touchmove', 260)
  await expect(tray).toHaveAttribute('data-state', 'release')
  await expect(mark).toHaveAttribute('data-progress', '100')
  await expect(tile).toBeVisible()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await touch('touchend', 0)
  await expect(tray).toHaveAttribute('data-state', 'refreshing')
  await expect(mark).toBeVisible()
  expect(
    await mark.evaluate((el) =>
      el
        .getAnimations({ subtree: true })
        .some(
          (animation) => animation.playState === 'running' && animation.effect?.getTiming().iterations === Infinity,
        ),
    ),
  ).toBe(false)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(pieces.first()).not.toHaveCSS('animation-name', 'none')
  const delays = await pieces.evaluateAll((tiles) => tiles.map((el) => getComputedStyle(el).animationDelay))
  expect(new Set(delays).size).toBe(4)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(pieces.first()).toHaveCSS('animation-name', 'none')
  await expect(tile).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  await page.evaluate(() => Reflect.get(window, 'finishBrandRead')())
  // The success mark lasts 380ms, shorter than the default visibility retry interval.
  const doneMark = page.locator('main > .tile-pull[data-state="done"] [data-refresh-mark]')
  await expect.poll(() => doneMark.isVisible(), { intervals: [50] }).toBe(true)
  await expect(tray).toHaveAttribute('data-state', 'idle')
  await expect(tray).toHaveCSS('height', '0px')
})
