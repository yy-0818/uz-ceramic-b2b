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
    const width = locale === 'zh' ? 1440 : locale === 'en' ? 1024 : 768
    await page.setViewportSize({ width, height: 850 })
    await page.addInitScript((lang) => {
      localStorage.setItem('app:locale', lang)
      if (lang === 'uz' || lang === 'en') {
        // A returning user has the same hidden task shortcut locally and in the cloud.
        const desktop = { blocks: [{ id: 'tasks', hidden: true }] }
        localStorage.setItem('tileport:desk:admin-1:v2', JSON.stringify({ version: 1, desktop }))
        sessionStorage.setItem(
          'mock-layout',
          JSON.stringify({ user_id: 'admin-1', layout_version: 1, desktop_layout: desktop }),
        )
      }
    }, locale)
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({
        contentType: 'application/javascript',
        body: body.replace('Admin User', 'Tashkent Central Regional Ceramic Distribution'),
      }),
    )
    await page.goto('/workspace')
    const desk = page.locator('.desk')
    const header = desk.locator('h1').locator('../..')
    const button = header.locator('.desk-refresh')
    const status = header.getByRole('status')
    const layout = () =>
      header.evaluate((el) => [
        el.clientHeight,
        ...Array.from(el.querySelectorAll('h1, button, a'), (node) => {
          const { x, y, width, height } = node.getBoundingClientRect()
          return [x, y, width, height]
        }),
      ])
    const calls = () => page.evaluate(() => Reflect.get(window, 'deskCalls'))
    const expected = (n: number) => ({ workspace_queue: n, workspace_exceptions: n, save_workspace: 0 })
    await expect(desk.locator('.exceptions strong')).toHaveText('0')
    if (locale === 'uz' || locale === 'en') await expect(header.locator('.desk-tasks')).toContainText('0')
    else await expect(desk.locator('.queue strong')).toHaveText('0')
    await expect(desk.locator('.message-list')).toBeVisible()
    await expect(button).toHaveAccessibleName(words.common.refresh)
    await expect(status).toBeEmpty()
    await page.evaluate(() => document.fonts.ready)
    const initial = await layout()
    const exceptions = desk.locator('.exceptions')
    const exceptionHeight = await exceptions.evaluate((el) => el.clientHeight)
    await button.press('Enter')
    await expect(button).toBeDisabled()
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(status).toHaveText(words.desk.pullRefresh.refreshing)
    await expect(button).toBeFocused()
    if (width >= 1024) {
      const gap = await header.evaluate(
        (el) =>
          el.querySelector('.desk-refresh')!.getBoundingClientRect().left -
          el.querySelector('[role=status]')!.getBoundingClientRect().right,
      )
      expect(gap).toBeGreaterThanOrEqual(0)
      expect(gap).toBeLessThanOrEqual(16)
    }
    expect(await layout()).toEqual(initial)
    await page.keyboard.press('Enter')
    await button.dispatchEvent('click')
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    expect(await calls()).toEqual(expected(2))
    await page.evaluate(() => Reflect.get(window, 'finishException')())
    await expect(status).toHaveText(words.desk.pullRefresh.failed)
    await expect(exceptions.getByRole('alert')).toBeVisible()
    expect(await exceptions.evaluate((el) => el.clientHeight)).toBe(exceptionHeight)
    await expect(button).toHaveAccessibleName(words.desk.retryRefresh)
    await expect(button).toBeEnabled()
    await expect(button).toBeFocused()
    expect(await layout()).toEqual(initial)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.keyboard.press('Space')
    await expect(status).toHaveText(words.desk.pullRefresh.done)
    await expect(button).toBeFocused()
    expect(await layout()).toEqual(initial)
    expect(await calls()).toEqual(expected(3))
    await expect(button).toBeEnabled()
    await button.click()
    await expect.poll(calls).toEqual(expected(4))
    await expect(status).toHaveText(words.desk.pullRefresh.done)
    await expect(status).toBeEmpty()
    await expect(button).toHaveAccessibleName(words.common.refresh)
    expect(await page.evaluate(() => performance.getEntriesByName('tileport.workspace.tasks'))).toEqual([])
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect.poll(calls).toEqual(expected(5))
    await expect(status).toBeEmpty()
    await page.setViewportSize({ width: 390, height: 850 })
    await expect(button).toHaveCount(0)
    await expect(page.locator('main > .tile-pull')).toHaveCount(1)
  })
}

test('background recovery clears only the errors of panels that have recovered', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: 1280, height: 840 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: body.replace(
        'return read(name, args)',
        `if (name === 'workspace_queue' && [2, 3].includes(calls.workspace_queue)) return {error: {message: 'offline'}}
       if (name === 'workspace_queue' && calls.workspace_queue === 4)
         await new Promise(resolve => { window.finishQueue = resolve })
       return read(name, args)`,
      ),
    }),
  )
  await page.goto('/workspace?timing=1')
  const header = page.locator('.desk-header')
  const status = header.getByRole('status')
  const button = header.locator('.desk-refresh')
  const reconnect = () => page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.locator('.exceptions strong')).toHaveText('0')
  await expect(page.locator('.queue strong')).toHaveText('0')
  await expect(page.locator('.message-list')).toBeVisible()
  await button.press('Enter')
  await page.waitForFunction(() => !!Reflect.get(window, 'finishException'))
  await page.evaluate(() => Reflect.get(window, 'finishException')())
  await expect(status).toHaveText(zh.desk.pullRefresh.failed)
  await expect(page.locator('.exceptions strong')).toHaveText('—')
  const measures = await page.evaluate(() => performance.getEntriesByType('measure').map((entry) => entry.name))
  expect(measures).toEqual(
    expect.arrayContaining([
      'tileport.workspace.tasks',
      'tileport.workspace.exceptions',
      'tileport.workspace.recent',
      'tileport.workspace.total',
    ]),
  )
  await reconnect()
  await expect(page.locator('.exceptions strong')).toHaveText('0')
  await expect(status).toHaveText(zh.desk.pullRefresh.failed)
  await reconnect()
  await page.waitForFunction(() => !!Reflect.get(window, 'finishQueue'))
  await expect(status).toHaveText(zh.desk.pullRefresh.failed)
  await page.evaluate(() => Reflect.get(window, 'finishQueue')())
  await expect(status).toBeEmpty()
  await expect(button).toHaveAccessibleName(zh.common.refresh)
  await expect(button).toBeFocused()
  await expect(header.locator('p')).toContainText(zh.desk.updated)
  expect(await page.evaluate(() => Reflect.get(window, 'deskCalls'))).toEqual({
    workspace_queue: 4,
    workspace_exceptions: 4,
    save_workspace: 0,
  })
})

test('a slow desk read keeps the header stable and coalesces reconnects without losing later orders', async ({
  page,
  baseURL,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: 768, height: 870 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'uz'))
  const mock = body
    .replace(
      "if (topic === 'account-directory-revision')",
      "if (topic.startsWith('desk-orders-')) window.orderChanged = callback; if (topic === 'account-directory-revision')",
    )
    .replace("return { error: { message: 'offline' } }", 'return read(name, args)')
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/workspace?timing=1')
  const header = page.locator('.desk-header')
  const button = header.locator('.desk-refresh')
  const status = header.getByRole('status')
  const calls = () => page.evaluate(() => Reflect.get(window, 'deskCalls'))
  await expect(page.locator('.exceptions strong')).toHaveText('0')
  await expect(page.locator('.queue strong')).toHaveText('0')
  await page.evaluate(() => document.fonts.ready)
  const box = await button.boundingBox()
  await page.evaluate(() => {
    window.dispatchEvent(new Event('online'))
    document.dispatchEvent(new Event('visibilitychange'))
    document.querySelector<HTMLButtonElement>('.desk-refresh')!.click()
  })
  await expect(status).toHaveText(uz.desk.pullRefresh.refreshing)
  await page.evaluate(() => {
    Reflect.get(window, 'orderChanged')({})
    Reflect.get(window, 'orderChanged')({})
    window.dispatchEvent(new Event('online'))
  })
  await expect(status).toHaveText(uz.desk.refreshSlow)
  await expect(button).toHaveAttribute('aria-busy', 'true')
  expect(await button.boundingBox()).toEqual(box)
  expect(await calls()).toEqual({ workspace_queue: 2, workspace_exceptions: 2, save_workspace: 0 })
  await page.evaluate(() => Reflect.get(window, 'finishException')())
  await expect(status).toHaveText(uz.desk.pullRefresh.done)
  await expect.poll(calls).toEqual({ workspace_queue: 3, workspace_exceptions: 3, save_workspace: 0 })
  await expect(status).toBeEmpty()
  expect(await button.boundingBox()).toEqual(box)
  expect(await calls()).toEqual({ workspace_queue: 3, workspace_exceptions: 3, save_workspace: 0 })
})
