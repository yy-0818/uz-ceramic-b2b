import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

async function setup(page: Page, baseURL: string | undefined, locale = 'zh') {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mock only')
  await page.addInitScript((lang) => localStorage.setItem('app:locale', lang), locale)
  const body =
    uiSupabaseModule +
    `
    admin.role = 'customer'
    admin.is_super_admin = false
    const invoke = supabase.functions.invoke
    window.asked = []
    supabase.functions.invoke = async (name, options) => {
      if (name !== 'tileport-ai-chat') return invoke(name,options)
      window.asked.push([options.body.question,options.body.previous?.model])
      const frames = [
        {type:'delta',delta:'现货 16 箱。'},
        {type:'done',complete:true,mode:'ai',language:'zh',accessVerified:true,cards:[],choices:[],context:{model:'A12F000'}}
      ]
      return {data:new Response(frames.map(f=>'data: '+JSON.stringify(f)+'\\n\\n').join(''))}
    }`
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body }),
  )
  return {
    input: page.locator('.chat-desk form input'),
    last: page.locator('[data-turn]').last(),
    calls: () => page.evaluate(() => Reflect.get(window, 'asked')),
    ask: async (question: string) => {
      const input = page.locator('.chat-desk form input')
      await input.fill(question)
      await input.press('Enter')
      await expect(page.locator('[data-turn]').last().locator('small')).toBeVisible()
    },
    shot: async (name: string) => {
      if (process.env.GUIDE_SHOTS)
        await page.screenshot({
          path: process.env.GUIDE_SHOTS + '/' + locale + '-' + name + '-' + page.viewportSize()!.width + '.png',
          animations: 'disabled',
          scale: 'css',
        })
    },
  }
}
test('welcome, guided steps, live stock follow-up, privacy and draft retention', async ({ page, baseURL }) => {
  const { input, last, ask, calls, shot } = await setup(page, baseURL)
  await page.goto('/chat?room=ai')
  await expect(page.locator('[data-guide-open]')).toBeInViewport()
  await expect(page.locator('[data-guide-pick="order"]')).toBeVisible()
  await shot('welcome')
  await ask('我是新手')
  await last.locator('[data-guide-pick="order"]').click()
  await expect(last.locator('[data-guide-link]')).toHaveAttribute('href', '/catalog')
  await last.getByRole('button', { name: /核对购物车/ }).click()
  await expect(last.locator('[data-guide-link]')).toHaveAttribute('href', '/checkout')
  await expect(last.locator('[data-answer]')).toContainText('确认提交')
  await shot('steps')
  await ask('接下来呢？')
  await expect(last.locator('[data-guide-link]')).toHaveAttribute('href', '/orders')
  await ask('怎么添加子账号？')
  await expect(last.locator('[data-guide-link]')).toHaveAttribute('href', '/settings?tab=children')
  await expect(last.locator('[data-answer]')).toContainText('默认可查非预留库存')
  await ask('我收藏的商品在哪里？')
  await expect(last.locator('[data-guide-link]')).toHaveAttribute('href', '/catalog?hub=fav')
  await ask('我的账户余额在哪里看？')
  await expect(last.locator('[data-answer]')).toContainText('无权')
  await expect(last.locator('a')).toHaveCount(0)
  expect(await calls()).toEqual([])
  await ask('A12F000 有多少箱')
  await expect(last.locator('[data-answer]')).toContainText('16 箱')
  await input.fill('草稿内容')
  await page.locator('[data-guide-open]').click()
  await expect(page.locator('[data-guide-directory]')).toBeVisible()
  await shot('directory')
  await page.locator('[data-guide-topic="orders"]').click()
  await expect(last.locator('[data-guide-link]')).toHaveAttribute('href', '/orders')
  await expect(input).toHaveValue('草稿内容')
  await ask('同色号呢？')
  expect(await calls()).toEqual([
    ['A12F000 有多少箱', undefined],
    ['同色号呢？', 'A12F000'],
  ])
})

test('global search opens local guide and deep links directly to the password tab without sending text', async ({
  page,
  baseURL,
}) => {
  const { last, calls, shot } = await setup(page, baseURL)
  await page.goto('/settings')
  await page.locator('.quick-launch').click()
  await page.locator('.quick-dialog input').fill('怎么改密码')
  await page.locator('[data-search-guide]').click()
  await expect(page).toHaveURL(/\/chat\?room=ai$/)
  await expect(page.locator('[data-guide-directory] input')).toHaveValue('怎么改密码')
  await expect(page.locator('[data-guide-topic]')).toHaveCount(1)
  await page.locator('[data-guide-topic="password"]').click()
  await expect(last.locator('[data-guide-link]')).toHaveAttribute('href', '/settings?tab=password')
  await shot('answer')
  expect(await calls()).toEqual([])
  await last.locator('[data-guide-link]').click()
  await expect(page.locator('main input[type="password"]').first()).toBeVisible()
  await page.goBack()
  await expect(last.locator('[data-guide-link]')).toBeVisible()
  await expect(page.locator('[data-guide-directory]')).toHaveCount(0)
})

test('floating assistant understands the current page and can dismiss on same-page links', async ({
  page,
  baseURL,
}) => {
  const { ask, last, calls, shot } = await setup(page, baseURL)
  await page.goto('/settings')
  await page.locator('.chat-fab').click()
  await page.locator('#global-chat-panel [data-ai-room]').click()
  await expect(page.locator('[data-guide-open]')).toBeVisible()
  await shot('widget')
  await ask('这个页面怎么用？')
  await expect(last.locator('[data-guide-link]')).toHaveAttribute('href', '/settings')
  await last.locator('[data-guide-link]').click()
  await expect(page.locator('#global-chat-panel')).toHaveCount(0)
  await page.locator('.chat-fab').click()
  await page.locator('[data-ai-room]').click()
  await ask('我想查订单，去哪看？')
  await last.locator('[data-guide-link]').click()
  await expect(page).toHaveURL(/\/orders$/)
  await expect(page.locator('#global-chat-panel')).toHaveCount(0)
  expect(await calls()).toEqual([])
})

for (const [lang, question] of [
  ['ru', 'Где посмотреть остатки?'],
  ['uz', 'Ombor qayerda?'],
  ['en', 'Where can I check stock?'],
]) {
  test('localized ' + lang + ' guide fits mobile and resolves task', async ({ page, baseURL, isMobile }) => {
    const { ask, last, calls, shot } = await setup(page, baseURL, lang)
    if (isMobile) await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/chat?room=ai')
    await expect(page.locator('[data-guide-open]')).toBeVisible()
    await shot('welcome')
    await ask(question)
    await expect(last.locator('[data-guide-link]')).toHaveAttribute('href', '/inventory')
    await page.locator('[data-guide-open]').click()
    const directory = page.locator('[data-guide-directory]')
    await expect(directory).toBeVisible()
    expect(await directory.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await expect(directory).not.toContainText('__MISSING')
    expect(await calls()).toEqual([])
  })
}
