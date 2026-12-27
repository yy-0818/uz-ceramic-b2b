import { test, expect } from './fixtures'
import { drag } from './support/pagePull'
import { uiSupabaseModule } from './support/ui-supabase.mock'

test('chat keeps each pull in the visible list or thread and never hands it to a new room', async ({
  page,
  baseURL,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: 375, height: 750 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body = uiSupabaseModule.replace(
    'rpc: async (name, args) => {',
    `rpc: async (name, args) => {
    if(name==='im_inbox'){
      window.inboxTarget=args?.target || 'all'
      const rooms = ['A','B'].map((title, i) => ({room:'s:'+title,category:'support',title:'门店 '+title,
        aliases:[],preview:'库存咨询',latest:60-i,unread:0,received:60,seen:60}))
      return {data:rooms.filter(r=>!args?.target || r.room===args.target),error:null}
    }
    if(name==='im_page_versions'){
      window.messageReads = (window.messageReads||0) + 1
      if(window.holdMessages && args.target==='s:A') await new Promise(resolve=>window.releaseMessages=resolve)
      return {data: args.newer ? [] : Array.from({length:60},(_,i)=>({
        id:args.target+i,seq:i+1,sender:'other',author:'经销商',images:[],reactions:{},staff:false,
        created_at:now,body:args.target+' 消息 '+(i+1)
      })),error:null}
    }
  `,
  )
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
  await page.goto('/chat')
  const main = page.locator('main')
  const contacts = main.locator('aside')
  const roomA = contacts.getByText('门店 A', { exact: true })
  const tray = main.locator('.tile-pull')
  await expect(roomA).toBeVisible()
  await expect(contacts.locator('.tile-pull')).toHaveCount(1)
  await expect(main.locator(':scope > .tile-pull')).toHaveCount(0)
  expect(await drag(main)).toBe(false)
  expect(await drag(roomA)).toBe(true)
  await expect(tray).toHaveAttribute('data-state', 'refreshing')
  expect(await page.evaluate(() => Reflect.get(window, 'inboxTarget'))).toBe('all')
  await roomA.click()
  const messages = main.getByRole('log')
  const header = main.locator('header')
  const composer = page.locator('[data-chat-composer]')
  await expect(messages).toContainText('s:A 消息 60')
  await expect(tray).toHaveCount(1)
  await expect(tray).toHaveAttribute('data-state', 'idle')
  await expect(contacts.locator('.tile-pull')).toHaveCount(0)
  await expect.poll(() => messages.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  expect(await drag(messages)).toBe(false)
  await messages.evaluate((el) => (el.scrollTop = 0))
  await composer.fill('继续询价')
  await composer.blur()
  expect(await drag(header)).toBe(false)
  expect(await drag(composer)).toBe(false)
  expect(await drag(messages.locator('button[data-no-pull]'))).toBe(false)
  const headerBefore = await header.boundingBox()
  const inputBefore = await composer.boundingBox()
  const count = await page.evaluate(() => Reflect.get(window, 'messageReads'))
  await page.evaluate(() => Reflect.set(window, 'holdMessages', true))
  expect(await drag(messages)).toBe(true)
  await expect(tray).toHaveAttribute('data-state', 'refreshing')
  await expect(tray).toHaveCSS('height', '86px')
  await expect.poll(() => page.evaluate(() => typeof Reflect.get(window, 'releaseMessages'))).toBe('function')
  expect(await header.boundingBox()).toEqual(headerBefore)
  expect(await composer.boundingBox()).toEqual(inputBefore)
  const position = (await tray.boundingBox())!
  expect(position.y).toBeGreaterThanOrEqual(headerBefore!.y + headerBefore!.height - 1)
  expect(position.y + position.height).toBeLessThanOrEqual((await messages.boundingBox())!.y + 1)
  await expect(composer).toHaveValue('继续询价')
  expect(await page.evaluate(() => Reflect.get(window, 'inboxTarget'))).toBe('s:A')
  expect(await page.evaluate(() => Reflect.get(window, 'messageReads'))).toBe(count + 1)
  await header.getByRole('button', { name: '返回' }).click()
  await contacts.getByText('门店 B', { exact: true }).click()
  await page.evaluate(() => {
    Reflect.set(window, 'holdMessages', false)
    Reflect.get(window, 'releaseMessages')()
  })
  await expect(header).toContainText('门店 B')
  await expect(tray).toHaveAttribute('data-state', 'idle')
  await expect(messages).not.toContainText('s:A 消息')
  await page.setViewportSize({ width: 768, height: 800 })
  await expect(tray).toHaveCount(0)
})
