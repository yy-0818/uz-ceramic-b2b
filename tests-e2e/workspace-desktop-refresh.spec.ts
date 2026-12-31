import { expect, test } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
import zh from '../src/locales/zh'
import en from '../src/locales/en'
import ru from '../src/locales/ru'
import uz from '../src/locales/uz'

const body =
  uiSupabaseModule +
  `
  const read = supabase.rpc
  const calls = window.deskCalls = { workspace_queue: 0, workspace_exceptions: 0, save_workspace: 0 }
  supabase.rpc = async (name, args) => {
    if (Object.hasOwn(calls, name)) calls[name]++
    if (name === 'rpc_notifications_unread_count') return { data: 0, error: null }
    if (name === 'workspace_exceptions' && calls.workspace_exceptions === 2) {
      await new Promise(resolve => { window.finishException = resolve })
      return { error: { message: 'offline' } }
    }
    return read(name, args)
  }
`

for (const [locale, words] of Object.entries({ zh, en, ru, uz })) {
  test(`desktop workspace waits for every panel and retries a failed refresh (${locale})`, async ({
    page,
    baseURL,
  }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    await page.setViewportSize({ width: locale === 'zh' ? 1280 : 768, height: 850 })
    await page.addInitScript((lang) => localStorage.setItem('app:locale', lang), locale)
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body }),
    )
    await page.goto('/workspace')
    const desk = page.locator('.desk')
    const header = desk.locator('h1').locator('../..')
    const button = header.locator('.desk-refresh')
    const status = header.getByRole('status')
    const layout = () =>
      header.evaluate((el) => [el.clientHeight, ...Array.from(el.querySelectorAll('button'), (b) => b.offsetTop)])
    const calls = () => page.evaluate(() => Reflect.get(window, 'deskCalls'))
    const expected = (n: number) => ({ workspace_queue: n, workspace_exceptions: n, save_workspace: 0 })
    await expect(desk.locator('.exceptions strong')).toHaveText('0')
    await expect(desk.locator('.queue strong')).toHaveText('0')
    await expect(desk.locator('.message-list')).toBeVisible()
    await expect(button).toHaveAccessibleName(words.common.refresh)
    await expect(status).toBeEmpty()
    const initial = await layout()
    await button.press('Enter')
    await expect(button).toBeDisabled()
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(status).toHaveText(words.desk.pullRefresh.refreshing)
    expect(await layout()).toEqual(initial)
    await button.dispatchEvent('click')
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    expect(await calls()).toEqual(expected(2))
    await page.evaluate(() => Reflect.get(window, 'finishException')())
    await expect(status).toHaveText(words.desk.pullRefresh.failed)
    await expect(button).toHaveAccessibleName(words.desk.retryRefresh)
    await expect(button).toBeEnabled()
    expect(await layout()).toEqual(initial)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await button.click()
    await expect(status).toHaveText(words.desk.pullRefresh.done)
    expect(await layout()).toEqual(initial)
    expect(await calls()).toEqual(expected(3))
    await expect(button).toBeEnabled()
    await button.click()
    await expect.poll(calls).toEqual(expected(4))
    await expect(status).toHaveText(words.desk.pullRefresh.done)
    await expect(status).toBeEmpty()
    await expect(button).toHaveAccessibleName(words.common.refresh)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect.poll(calls).toEqual(expected(5))
    await expect(status).toBeEmpty()
    await page.setViewportSize({ width: 390, height: 850 })
    await expect(button).toHaveCount(0)
    await expect(page.locator('main > .tile-pull')).toHaveCount(1)
  })
}
