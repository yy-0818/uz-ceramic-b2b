import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const mock =
  uiSupabaseModule +
  `
  admin.is_super_admin = false
  admin.staff_permissions = ['chat', 'inventory']
  window.aiCalls = []
  const invoke = supabase.functions.invoke
  supabase.functions.invoke = async (name, options) => {
    if (name !== 'tileport-ai-chat') return invoke(name, options)
    const q = options.body.question
    window.aiCalls.push(q)
    if (q === '查白砖') return {error: Object.assign(new Error(), {context: new Response(null, {status: 403})})}
    // Deliberately ignore the abort signal, as a blocked SDK call can outlive the deadline.
    if (q === '查灰砖') await new Promise(resolve => window.addEventListener('release-ai', resolve, {once:true}))
    const stream = new ReadableStream({start(c) {
      const emit = frame => c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(frame)+'\\n\\n'))
      if (q === '查黑砖' && window.aiCalls.length === 1) {
        emit({type:'delta', delta:'不完整的库存'})
        window.addEventListener('disconnect-ai', () => c.error(new TypeError('disconnect')), {once:true})
        return
      }
      emit({type:'delta', delta:q === '查灰砖' ? '迟到的回复' : '库存 120 箱'})
      emit({type:'done', complete:true, accessVerified:true, mode:'ai', language:'zh', cards:[], choices:[]})
      c.close()
    }})
    return {data: new Response(stream), error: null}
  }
`

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
  await page.clock.install()
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/settings')
  await page.locator('.chat-fab').click()
  await page.locator('#global-chat-panel [data-ai-room]').click()
})

const calls = (page: Page) => page.evaluate(() => Reflect.get(window, 'aiCalls'))
const input = (page: Page) => page.locator('#global-chat-panel form input')

async function ask(page: Page, question: string) {
  await input(page).fill(question)
  await input(page).press('Enter')
}

test('a stalled request releases the queue and its late response cannot overwrite the draft or answers', async ({
  page,
}) => {
  await ask(page, '查灰砖')
  await ask(page, '查蓝砖')
  await input(page).fill('接着查色号')
  const rows = page.locator('[data-turn]')
  await expect(rows).toHaveCount(2)
  expect(await calls(page)).toEqual(['查灰砖'])
  await page.clock.fastForward(16_000)
  await expect(rows.first().locator('[data-answer]')).toContainText('连接超时')
  await expect(rows.first().getByRole('button', { name: /重试/ })).toBeVisible()
  await expect(rows.last().locator('[data-answer]')).toHaveText('库存 120 箱')
  await page.evaluate(() => window.dispatchEvent(new Event('release-ai')))
  await page.clock.fastForward(16_000)
  expect(await calls(page)).toEqual(['查灰砖', '查蓝砖'])
  await expect(page.locator('[data-answer]')).toHaveText([/连接超时/, '库存 120 箱'])
  await expect(rows.first()).not.toContainText('迟到的回复')
  await expect(input(page)).toHaveValue('接着查色号')
})

test('a 403 shows a visible permission error without retry', async ({ page }) => {
  await ask(page, '查白砖')
  const row = page.locator('[data-turn]')
  await expect(row.locator('small')).toHaveText('TilePort')
  await expect(row.locator('small')).toBeVisible()
  await expect(row.locator('[data-answer]')).toContainText('权限')
  await expect(row.getByRole('button', { name: /重试/ })).toHaveCount(0)
})

test('a broken stream discards partial text and only retries on demand', async ({ page }) => {
  await ask(page, '查黑砖')
  const first = page.locator('[data-turn]').first()
  await expect(first.locator('[data-answer]')).toContainText('不完整的库存')
  await page.evaluate(() => window.dispatchEvent(new Event('disconnect-ai')))
  const retry = first.getByRole('button', { name: /重试/ })
  await expect(retry).toBeVisible()
  await expect(first).not.toContainText('不完整的库存')
  expect(await calls(page)).toEqual(['查黑砖'])
  await retry.click()
  await expect(page.locator('[data-answer]').last()).toHaveText('库存 120 箱')
  expect(await calls(page)).toEqual(['查黑砖', '查黑砖'])
})
