import { pullPage } from './support/pagePull'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
test('price picker searches long names and reuses prices until explicit refresh', async ({
  page,
  baseURL,
  isMobile,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local only')
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  if (isMobile) await page.setViewportSize({ width: 320, height: 740 })
  const mock = uiSupabaseModule.replace(
    'window.__directoryCalls =',
    `
 if(body.action==='prices'){
 window.priceReads=(window.priceReads||0)+1
 await new Promise(resolve=>setTimeout(resolve,400))
 return {error:null,data:{
 date:new Date(Date.now()+18000000).toISOString().slice(0,10),
 accounts:Array.from({length:90},(_,i)=>({id:String(i),category:'W客户',name:'1账户 W客户 门店 '+i+' 账务中心',level:1,inn:String(300000000+i),company:'Ceramics LLC '+i,sheets:[{id:1,no:'N'+i,grade:1,country:'UZ',trends:i===0?[{code:'12J',points:[{from:'2025-09-01',value:12,no:'N01',invoice:11,cash:1},{from:'2026-01-01',value:14,no:'N02',invoice:12,cash:2}]}]:[],from:'2026-01-01'}]})),
 prices:[{table:1,code:'12J',kind:'标准',value:14},{table:1,code:'12B',kind:'标准',value:15}]
 }}
 }
 window.__directoryCalls =`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/prices')
  const input = page.getByRole('combobox', { name: '客户账户' })
  await expect(input).toBeVisible()
  await expect(input).toHaveValue(/门店 0/)
  const search = page.getByRole('searchbox', { name: '产品系列' })
  if (isMobile) {
    for (const width of [410, 320]) {
      await page.setViewportSize({ width, height: 740 })
      const bounds = async (locator: typeof input) =>
        locator.evaluate((el) => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2)
      expect(await bounds(page.getByText('12J', { exact: true }))).toBeCloseTo(
        await bounds(page.getByText('12B', { exact: true })),
        0,
      )
      expect(await bounds(search)).toBeCloseTo(await bounds(page.getByRole('combobox', { name: '价格表' })), 0)
      await expect(page.getByRole('button', { name: '刷新', exact: true })).toHaveCount(0)
    }
  }
  await search.fill('12j')
  await expect(page.getByText('12B', { exact: true })).toHaveCount(0)
  const trend = page.getByRole('button', { name: '12J 总价走势' })
  await trend.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('2025-09-01')
  await expect(dialog.getByText('12.00', { exact: true })).toBeVisible()
  await expect(dialog.locator('circle')).toHaveCount(2)
  await expect(dialog).toContainText('N01')
  await expect(dialog).toContainText('+2.00 (+16.67%)')
  await dialog.getByRole('button', { name: '现金部分' }).click()
  await expect(dialog).toContainText('+1.00 (+100.00%)')
  await dialog.getByRole('button', { name: '1 个月', exact: true }).click()
  await expect(dialog).not.toContainText('2025-09-01')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
  await input.click()
  await expect(page.getByRole('listbox')).toBeVisible()
  const bounds = await page.getByRole('listbox').boundingBox()
  expect(bounds!.height).toBeGreaterThan(100)
  expect(bounds!.height).toBeLessThanOrEqual(325)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await input.fill('300000087')
  await expect(page.getByRole('option')).toHaveCount(1)
  await expect(page.getByRole('option')).toContainText('INN 300000087')
  await expect(page.getByRole('option')).toContainText('公司名称 · Ceramics LLC 87')
  await input.fill('ceramics llc 87')
  await expect(page.getByRole('option')).toHaveCount(1)
  await input.fill('门店 87')
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('option').first().click()
  await expect(trend).toHaveCount(0)
  await expect(search).toHaveValue('')
  await expect(page.getByRole('combobox', { name: '价格表' })).toContainText('N87')
  if (isMobile) await pullPage(page)
  else await page.getByRole('button', { name: '刷新', exact: true }).click()
  await expect(input).toHaveValue('1账户 W客户 门店 87 账务中心')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'priceReads'))).toBe(2)
  if (!isMobile) await expect(page.getByRole('button', { name: '刷新', exact: true })).toBeEnabled()
  await page.evaluate(() => {
    history.pushState({}, '', '/notifications')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(input).toHaveCount(0)
  await page.goBack()
  await expect(input).toBeVisible()
  expect(await page.evaluate(() => Reflect.get(window, 'priceReads'))).toBe(2)
})

test('long multi-column prices scroll below fixed filters', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const body = uiSupabaseModule.replace(
    'window.__directoryCalls =',
    `
 if(body.action==='prices')return {data:{date:'2026-12-18',accounts:[{id:'p',category:'A',name:'Demo',level:2,sheets:[{id:1,no:'N1',grade:1,country:'UZ',from:'2026-12-01'}]}],
 prices:Array.from({length:80},(_,i)=>['标准','原价'].map((kind,j)=>({table:1,code:'A'+i,kind,value:10+j}))).flat()}}
 window.__directoryCalls =`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/prices')
  const table = page.locator('main table')
  await expect(table.locator('tbody tr')).toHaveCount(80)
  await expect(table.locator('thead th')).toHaveCount(4)
  await expect(table.locator('tbody tr').first().locator('td')).toHaveCount(3)
  const sidebar = await page.locator('.app-sidebar').boundingBox()
  const card = await page.locator('main .surface-card').boundingBox()
  expect(Math.abs(sidebar!.y + sidebar!.height - card!.y - card!.height)).toBeLessThan(2)
  expect(
    await table.evaluate((el) => {
      const wrap = el.parentElement!
      wrap.scrollTop = wrap.scrollHeight
      return wrap.scrollTop
    }),
  ).toBeGreaterThan(0)
  await expect(table.locator('thead')).toBeInViewport()
  await expect(page.getByRole('searchbox')).toBeInViewport()
})

test('公账缺汇率保留美元价格，刷新取得汇率后可手动切换苏姆', async ({ page, isMobile }) => {
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const mock = uiSupabaseModule.replace(
    'window.__directoryCalls =',
    `
 if(body.action==='prices'){
   const fresh = !!window.priceRead
   window.priceRead = true
   return {data:{date:'2026-12-21',accounts:[{id:'p',category:'W',name:'Demo',level:1,sheets:[{id:4,no:'N04',trends:[{code:'12DE',points:[{from:'2025-01-01',value:6},{from:'2026-01-01',value:6.5}]}],grade:1,country:'UZ',from:'2026-01-01'}]}],
    salesRate:fresh?{eff_date:'2026-12-20',per_usd:12000}:null,
    prices:[{table:4,code:'12DE',kind:'标准',value:5.5},{table:4,code:'12DE',kind:'原价',value:6.5}]}}
 }
 window.__directoryCalls =`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/prices')
  const main = page.locator('main')
  await expect(main.locator('thead th')).toHaveCount(5)
  await expect(main).toContainText('+0.50 (+8.33%)')
  await expect(main).toContainText('当前显示美元原价')
  await expect(main).toContainText('USD /')
  await expect(main).toContainText('12DE')
  await expect(main.getByText('5.50', { exact: true })).toBeVisible()
  if (isMobile) await pullPage(page)
  else await page.getByRole('button', { name: '刷新', exact: true }).click()
  const uzs = main.getByRole('button', { name: 'UZS', exact: true })
  await expect(uzs).toBeEnabled()
  await expect(main).toContainText('USD /')
  await uzs.click()
  await expect(main).toContainText('UZS /')
  await expect(main).toContainText('2026-12-20')
  await expect(main).toContainText(/66[ ,\u00a0\u202f]?000\.00/)
  await expect(main).not.toContainText('当前显示美元原价')
})

test('旧价格接口按子账户 ID 补齐税号及合同公司', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const mock = uiSupabaseModule
    .replace(
      "id: 'sub-1', parent_id: parent.id",
      "id: 'sub-1', inn:'300111222', contract_company:'CKS Ceramics', parent_id: parent.id",
    )
    .replace(
      'window.__directoryCalls =',
      `
    if(body.action==='prices')return {data:{date:'2026-12-21',accounts:[{id:'sub-1',category:'W客户',name:'1账户 W客户 CKS',level:1,sheets:[{id:4,no:'N04',grade:1,country:'UZ',from:'2026-01-01'}]}],prices:[]}}
    window.__directoryCalls =`,
    )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/prices')
  const input = page.getByRole('combobox', { name: '客户账户' })
  await expect(input).toHaveValue('1账户 W客户 CKS')
  await input.click()
  await expect(page.getByRole('option')).toContainText('INN 300111222')
  await expect(page.getByRole('option')).toContainText('公司名称 · CKS Ceramics')
})
