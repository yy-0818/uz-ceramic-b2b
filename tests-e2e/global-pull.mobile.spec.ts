import { drag } from './support/pagePull'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const mock = uiSupabaseModule
  .replace(
    'rpc: async (name, args) => {',
    `rpc: async (name, args) => {
    if(name==='rpc_notifications_unread_count') return {data:2,error:null}
    if(name==='rpc_notifications_list') {
      window.listReads = (window.listReads || 0) + 1
      if(window.failList) return {error:{message:'offline'}}
      return {data:Array.from({length:18},(_,i) => ({
        id:'event-'+i,kind:'system',title:'库存更新 '+window.listReads+'-'+i,created_at:now,read_at:null,body:'瓷砖展厅'
      })),error:null}
    }
    if(name==='trade_book'){
      window.tradeOps=[...(window.tradeOps||[]),args.op]
      return {data:{scope:'demo',rev:1,body:null,main:true},error:null}
    }
    if(name==='catalog_compact'){
      window.catalogReads=(window.catalogReads||0)+1
      const boxes=window.catalogReads===1?20:34
      records.v_products_with_colors=[{product_id:'tile-01',model:'A12F004',category:'12F',conversion_rate:1.44,total_boxes_level1:boxes,total_boxes_level2:0,colors:[{color_code:'D1',stock_level:1,boxes}]}]
      return {data:[['tile-01','A12F004','12F',null,null,1.44,null,0,boxes,0,['D1']]],error:null}
    }
    if(name==='platform_order_page') window.platformReads=(window.platformReads||0)+1
    `,
  )
  .replace(
    'window.__directoryCalls =',
    `
    if(body.action==='prices'){
      window.priceReads=(window.priceReads||0)+1
      if(window.holdPrices)await new Promise(resolve=>window.releasePrices=resolve)
      return {error:null,data:{
        date:new Date(Date.now()+18000000).toISOString().slice(0,10),
        accounts:[{id:'demo',category:'展厅',name:'塔什干门店',level:1,inn:'123456789',company:'Ceramics',sheets:[
          {id:1,no:'N01',grade:1,country:'UZ',from:'2026-01-01',trends:[{code:'12J',points:[{from:'2026-01-01',value:14}]}]}
        ]}],
        prices:[{table:1,code:'12J',kind:'标准',value:14+window.priceReads},{table:1,code:'12B',kind:'标准',value:15}]
      }}
    }
    if(body.action==='balances'){
      window.balanceReads=(window.balanceReads||0)+1
      return {error:null,data:{rows:[{id:1,category:'展厅',name:'塔什干门店',level:1,active:true,currency:'UZS',balance:100,as_of:'2026-12-01'}]}}
    }
    if(body.action==='statement' && body.review?.op==='differences'){
      window.diffReads=(window.diffReads||0)+1
      if(window.diffReads===2) await new Promise(resolve=>window.releaseDiff=resolve)
      return {error:null,data:{rows:[],status:'missing_rpc'}}
    }
    window.__directoryCalls =`,
  )

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
})

const reads = (page: Page, name: string) => page.evaluate((key) => Reflect.get(window, key) || 0, name)
const navigate = (page: Page, path: string) =>
  page.evaluate((url) => {
    history.pushState({}, '', url)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, path)
test('refresh controls follow the mobile breakpoint on connected pages', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tp:purchase-tour:v1:admin-1', 'seen'))
  const main = page.locator('main')
  const button = main.getByRole('button', { name: '刷新', exact: true })
  const tray = main.locator('.tile-pull')
  for (const path of [
    '/prices',
    '/inventory',
    '/receipts',
    '/admin/products',
    '/admin/accounts',
    '/admin/assign',
    '/orders?tab=platform',
    '/settings/staff',
    '/settings/test-customers',
    '/finance',
    '/purchase',
  ]) {
    await page.goto(path)
    await expect(tray, path).toHaveCount(1)
    await expect(button, path).toHaveCount(0)
    await page.setViewportSize({ width: 768, height: 800 })
    await expect(tray, path).toHaveCount(0)
    await expect(button.first(), path).toBeVisible()
    await page.setViewportSize({ width: 767, height: 800 })
    await expect(tray, path).toHaveCount(1)
    await expect(button, path).toHaveCount(0)
  }
})

test('filter menus stay in the phone viewport and block page pulls', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.addInitScript(() => localStorage.setItem('app:theme', 'dark'))
  await page.goto('/notifications')
  const main = page.locator('main')
  const selector = main.locator('section').getByRole('combobox')
  await expect(main.locator('li').first()).toBeVisible()
  const before = await reads(page, 'listReads')
  await selector.click()
  const menu = page.getByRole('listbox')
  await expect(menu).toBeInViewport({ ratio: 0.99 })
  await expect(menu.getByRole('option')).toHaveCount(5)
  // WebKit may cancel the touch to lock background scrolling while the menu is open.
  await drag(main.locator('li').first())
  await expect(main.locator('section .tile-pull')).toHaveAttribute('data-state', 'idle')
  await menu.getByRole('option').last().click()
  await expect(menu).toBeHidden()
  expect(await reads(page, 'listReads')).toBe(before)
  await page.goto('/prices')
  await main.getByRole('button', { name: /最低价/ }).click()
  const range = page.getByRole('dialog', { name: 'USD' })
  await expect(range).toBeInViewport({ ratio: 0.99 })
  const count = await reads(page, 'priceReads')
  await drag(main)
  await expect(main.locator(':scope > .tile-pull')).toHaveAttribute('data-state', 'idle')
  expect(await reads(page, 'priceReads')).toBe(count)
  const minimum = range.getByLabel('最低价')
  await minimum.fill('500')
  await range.getByRole('button').click()
  await expect(minimum).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(range).toBeHidden()
})

test('global pull respects nested scrolling, touch cancellation, retries and the desktop breakpoint', async ({
  page,
}) => {
  await page.goto('/notifications')
  const tray = page.locator('main section .tile-pull')
  const list = page.locator('main section ul').first()
  const first = list.locator('li').first()
  await expect(first).toContainText('库存更新')
  const before = await reads(page, 'listReads')
  await page.evaluate(() => window.scrollTo(0, 0))
  await list.evaluate((el) => (el.scrollTop = 64))
  expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  expect(await drag(first)).toBe(false)
  await list.evaluate((el) => (el.scrollTop = 0))
  expect(await drag(page.locator('main section [role=combobox]').first())).toBe(false)
  expect(await drag(first, 'horizontal')).toBe(false)
  expect(await drag(first, 'multi')).toBe(false)
  expect(await drag(first, 'cancel')).toBe(true)
  await expect(tray).toHaveAttribute('data-state', 'idle')
  await expect(tray).not.toHaveAttribute('role', 'status')
  await expect(tray).toHaveAttribute('aria-live', 'polite')
  expect(await reads(page, 'listReads')).toBe(before)
  await page.evaluate(() => Reflect.set(window, 'failList', true))
  expect(await drag(first)).toBe(true)
  await expect(tray).toHaveAttribute('data-state', 'failed')
  await expect(first).toContainText('库存更新 ' + before + '-0')
  await expect(tray).toHaveAttribute('data-state', 'idle')
  await expect(tray).toHaveCSS('height', '0px')
  await page.evaluate(() => Reflect.set(window, 'failList', false))
  await drag(first)
  await expect(tray).toHaveText('已更新')
  await expect(first).toContainText('库存更新 ' + (before + 2) + '-0')
  await page.setViewportSize({ width: 768, height: 844 })
  await expect(tray).toHaveCount(0)
  expect(await drag(first)).toBe(false)
  expect(await reads(page, 'listReads')).toBe(before + 2)
})

test('global pull bypasses price cache, preserves search and leaves real dialogs alone', async ({
  page,
  browserName,
}) => {
  await page.goto('/prices')
  const main = page.locator('main')
  const tray = main.locator('.tile-pull')
  const search = page.getByRole('searchbox', { name: '产品系列' })
  const trend = page.getByRole('button', { name: '12J 总价走势' })
  await expect(trend).toBeVisible()
  await search.fill('12J')
  await trend.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  // WebKit may prevent touchmove itself while Radix locks the background.
  await drag(dialog)
  await drag(main)
  await expect(tray).toHaveAttribute('data-state', 'idle')
  await expect(dialog).toBeVisible()
  expect(await reads(page, 'priceReads')).toBe(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.evaluate(() => {
    window.scrollTo(0, 0)
    Reflect.set(window, 'holdPrices', true)
  })
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await drag(main)
  await expect(tray).toHaveText('正在刷新')
  await expect(tray).toHaveCSS('height', '86px')
  await drag(main)
  expect(await reads(page, 'priceReads')).toBe(2)
  if (browserName === 'chromium')
    await page.screenshot({ path: '/tmp/tileport-global-pull.png', scale: 'css', animations: 'disabled' })
  await page.evaluate(() => Reflect.get(window, 'releasePrices')())
  await expect(tray).toHaveText('已更新')
  await expect(search).toHaveValue('12J')
  await expect(page.getByText('12B', { exact: true })).toHaveCount(0)
})

test('global pull runs only the active route even with a cached catalog', async ({ page }) => {
  await page.goto('/catalog')
  const tray = page.locator('main > .tile-pull')
  await expect.poll(() => reads(page, 'catalogReads')).toBeGreaterThan(0)
  await expect(tray).toHaveCount(1)
  await navigate(page, '/orders?tab=platform')
  await expect.poll(() => reads(page, 'platformReads')).toBeGreaterThan(0)
  const before = await reads(page, 'platformReads')
  const stock = await reads(page, 'catalogReads')
  await page.evaluate(() => window.scrollTo(0, 0))
  await drag(page.locator('main'))
  await expect(tray).toHaveText('已更新')
  expect(await reads(page, 'platformReads')).toBe(before + 1)
  expect(await reads(page, 'catalogReads')).toBe(stock)
  await navigate(page, '/settings')
  await expect(tray).toHaveCount(0)
  await navigate(page, '/catalog')
  await expect(tray).toHaveCount(1)
  await page.evaluate(() => window.scrollTo(0, 0))
  await drag(page.locator('main'))
  await expect(tray).toHaveText('库存已更新')
  expect(await reads(page, 'catalogReads')).toBe(stock + 1)
})

test('global pull waits for the active finance comparison and reports partial failure', async ({ page }) => {
  await page.goto('/finance')
  const tray = page.locator('main > .tile-pull')
  await expect(page.locator('.funds-panel')).toBeVisible()
  await page.locator('main nav').first().getByRole('button').last().click()
  await expect.poll(() => reads(page, 'diffReads')).toBe(1)
  await drag(page.locator('main'))
  await expect.poll(() => reads(page, 'diffReads')).toBe(2)
  expect(await reads(page, 'balanceReads')).toBe(2)
  await expect(tray).toHaveText('正在刷新')
  await page.evaluate(() => Reflect.get(window, 'releaseDiff')())
  await expect(tray).toHaveAttribute('data-state', 'failed')
})

test('global pull updates model shades without resetting the entered quantity', async ({ page }) => {
  await page.goto('/catalog?product=tile-01')
  const quantity = page.locator('#catalog-quantity')
  await expect(quantity).toBeVisible()
  await quantity.fill('7')
  await quantity.blur()
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await drag(page.locator('main'))
  await expect(page.locator('main > .tile-pull')).toHaveText('库存已更新')
  await expect(quantity).toHaveValue('7')
  await expect(page.locator('#catalog-specification')).toContainText('34')
})

test('global pull reads the directory without running sync or writing a purchase draft', async ({ page }) => {
  await page.goto('/admin/accounts')
  await expect(page.getByRole('button', { name: /Tashkent Ceramics.*子账号/ })).toBeVisible()
  const tray = page.locator('main .tile-pull')
  const main = page.locator('main')
  await expect(main.locator('.accounts-main .tile-pull')).toHaveCount(1)
  const before = await reads(page, '__directoryCalls')
  expect(await drag(main.locator('.accounts-list'))).toBe(true)
  await expect(tray).toHaveText('已更新')
  expect(await reads(page, '__directoryCalls')).toBe(before + 1)
  expect(await page.evaluate(() => Reflect.get(window, '__directoryActions').at(-1))).toBe('list')
  await page.evaluate(() => localStorage.setItem('tp:purchase-tour:v1:admin-1', 'seen'))
  await navigate(page, '/purchase')
  const title = page.locator('#documentTitle')
  await expect(title).toBeVisible()
  await title.fill('展厅补货草稿')
  await title.blur()
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(tray).toHaveCount(1)
  const ops = () => page.evaluate(() => Reflect.get(window, 'tradeOps'))
  const prev = await ops()
  await drag(main)
  await expect(tray).toHaveText('已更新')
  await expect(title).toHaveValue('展厅补货草稿')
  expect(await ops()).toEqual([...prev, 'read'])
})
