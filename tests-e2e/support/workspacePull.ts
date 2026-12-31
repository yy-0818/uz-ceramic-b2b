import { expect, type Page } from '@playwright/test'
import { expectPullResult } from './pagePull'

export async function dragWorkspace(page: Page, distance = 140) {
  await page.locator('.desk').evaluate((el, dy) => {
    for (const [type, y] of [
      ['touchstart', 130],
      ['touchmove', 150],
      ['touchmove', 130 + dy],
      ['touchend', 0],
    ] as const) {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'touches', { value: y ? [{ clientX: 180, clientY: y }] : [] })
      el.dispatchEvent(event)
    }
  }, distance)
}

export async function pullWorkspace(page: Page) {
  const desk = page.locator('.desk')
  const tray = page.locator('main > .tile-pull')
  await expect(desk.getByRole('button', { name: /刷新/ })).toHaveCount(0)
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await dragWorkspace(page)
  await expectPullResult(tray, 'done')
  await expect(tray).toHaveCSS('height', '0px')
}
