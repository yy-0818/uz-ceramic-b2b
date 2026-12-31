import { expect, type Locator, type Page } from '@playwright/test'

export async function drag(locator: Locator, mode: 'pull' | 'cancel' | 'horizontal' | 'multi' = 'pull') {
  return locator.evaluate((el, mode) => {
    const start = { clientX: 95, clientY: 120 }
    let blocked = false
    for (const type of ['touchstart', 'touchmove', mode === 'cancel' ? 'touchcancel' : 'touchend']) {
      const event = new Event(type, { bubbles: true, cancelable: true })
      const point = type === 'touchstart' ? start : { clientX: mode === 'horizontal' ? 290 : 95, clientY: 274 }
      Object.defineProperty(event, 'touches', {
        value: type === 'touchend' || type === 'touchcancel' ? [] : mode === 'multi' ? [point, start] : [point],
      })
      el.dispatchEvent(event)
      if (type === 'touchmove') blocked = event.defaultPrevented
    }
    return blocked
  }, mode)
}

export async function startPull(page: Page, target = page.locator('main')) {
  const tray = page.locator('main .tile-pull')
  await expect(tray).toHaveAttribute('data-state', 'idle')
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  expect(await drag(target)).toBe(true)
  return tray
}

// The success state lasts 500 ms. Default retry backoff may skip the entire state on a busy runner.
export async function expectPullResult(tray: Locator, state: 'done' | 'failed', text?: string) {
  await expect
    .poll(() => tray.evaluate((el) => ({ state: el.getAttribute('data-state'), text: el.textContent?.trim() })), {
      intervals: [50],
    })
    .toMatchObject(text === undefined ? { state } : { state, text })
}

export async function pullPage(page: Page, expected: 'done' | 'failed' = 'done') {
  const tray = await startPull(page)
  await expectPullResult(tray, expected)
}
