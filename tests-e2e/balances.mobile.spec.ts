import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
const mock = uiSupabaseModule
  .replace(
    'const admin =',
    `
Object.assign(sub,{contract_company:'Atlas Ceramics',contract_no:'CT-2026',contract_date:'2026-12-01'})
const admin =`,
  )
  .replace(
    'function from(table) {',
    `records.accounts.push({...sub,id:'cash',account_type:'2_cash',account_name:'Cash',contract_company:'Hidden Company',contract_no:'Hidden contract'})
function from(table) {`,
  )
  .replace(
    'window.__directoryCalls =',
    `if(body.action==='balances')return {data:{retrieved_at:now,rows:Array.from({length:24},(_,i)=>({id:i+1,category:'Tashkent Ceramics',name:'Showroom '+(i+1),level:i%2?2:1,company:i%2?'Hidden Company':'Public Factory',currency:i%2?'USD':'UZS',balance:i%2?-20:10000000000,active:true,as_of:'2026-12-01'}))},error:null}
window.__directoryCalls =`,
  )
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local only')
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
})
test('finance opens all balances and accounts hide cash contracts', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/finance')
  await expect(page.getByText('12 个账户')).toHaveCount(2)
  await page.getByRole('combobox', { name: '全部币种' }).click()
  await page.getByRole('option', { name: 'USD', exact: true }).click()
  await expect(page.getByText('Showroom 1', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Showroom 2', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '记账', exact: true })).toHaveCount(0)
  await page.goto('/finance/balances')
  await expect(page).toHaveURL(/\/finance$/)
  await page.goto('/admin/accounts')
  await page.getByRole('button', { name: /Tashkent Ceramics.*子账号/ }).click()
  await expect(page.getByText(/Atlas Ceramics/)).toBeVisible()
  await expect(page.getByText(/CT-2026/)).toBeVisible()
  await expect(page.getByText(/Hidden Company|Hidden contract/)).toHaveCount(0)
})
test('customer has read-only funds, search and paging at 320px', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock.replace("role: 'admin'", "role: 'customer'") }),
  )
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/finance/balances')
  await expect(page.getByText('12 个账户')).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(page.getByText('2 / 2', { exact: false }).first()).toBeVisible()
  await page.getByRole('searchbox').fill('Showroom 24')
  await expect(page.getByText('Showroom 24')).toBeVisible()
  await page.goto('/finance')
  await expect(page).not.toHaveURL(/\/finance$/)
})

test('activity ranks categories and reveals the selected group totals', async ({ page }) => {
  const body = uiSupabaseModule.replace(
    'function from(table) {',
    `
 parent.activity={as_of:'2026-12-13',sale_days:22,sales_usd:92000,receipts_usd:82000,last_sale:'2026-12-13'}
 ;['Atlas','Bravo','Cedar','Delta','East','Fjord','Gem'].forEach((name,i)=>{
 records.accounts.push({...parent,id:name,account_name:name,activity:{...parent.activity,sale_days:2+i,sales_usd:12000+i*5000,receipts_usd:5300+i*2100}},{...sub,parent_id:name,id:name+'-sub'})
 })
 function from(table) {`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/admin/accounts')
  const nav = page.getByRole('navigation', { name: '客户分类' })
  await expect(nav.getByRole('button').nth(1)).toContainText('Tashkent Ceramics')
  await nav.getByRole('button').nth(1).click()
  await expect(page.getByText('销售天数 · 22')).toBeVisible()
  const bar = nav.locator('span[style*="width"]').first()
  const color = () => bar.evaluate((el) => getComputedStyle(el).backgroundColor)
  const light = await color()
  expect(light).not.toBe('rgba(0, 0, 0, 0)')
  if (process.env.ACTIVITY_SHOT)
    await page.screenshot({ path: process.env.ACTIVITY_SHOT + '/' + page.viewportSize()!.width + '.png' })
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  await expect.poll(color).not.toBe(light)
})

test('customer pages keep actions in content without duplicate toolbars', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock.replace("role: 'admin'", "role: 'customer'") }),
  )
  for (const path of ['/settings', '/finance/balances', '/orders', '/notifications']) {
    await page.goto(path)
    await expect(page.locator('header.app-header')).toBeVisible()
    await expect(page.locator('main .page-toolbar')).toHaveCount(0)
    for (const width of [1440, 360, 320]) {
      await page.setViewportSize({ width, height: 760 })
      if (path === '/orders' || path === '/finance/balances') {
        const refresh = page.getByRole('button', { name: '刷新', exact: true })
        await expect(refresh).toBeInViewport()
        await expect(refresh.locator('..').getByRole('searchbox')).toBeVisible()
      }
      expect(await page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth), path).toBe(true)
    }
  }
})

test('currency totals stay compact and show full amounts across widths', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock.replace("role: 'admin'", "role: 'customer'") }),
  )
  await page.goto('/finance/balances')
  const summary = page.locator('.funds-summary')
  await expect(summary.locator('dd')).toHaveText(['120 000 000 000.00', '0.00', '0.00', '-240.00'])
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const size = await summary.boundingBox()
    expect(size!.height).toBeLessThanOrEqual(size!.width >= 992 ? 64 : 128)
    expect(
      await summary
        .locator('dd')
        .evaluateAll((nodes) => nodes.every((el) => el.scrollWidth <= el.clientWidth && el.clientHeight <= 24)),
    ).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
})

test('balance list aligns with sidebar and scrolls independently', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock.replace("role: 'admin'", "role: 'customer'") }),
  )
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/finance/balances')
  const panel = page.locator('.funds-details')
  const rows = panel.locator(':scope > div').first()
  const aligned = async () => {
    const sidebar = await page.locator('.app-sidebar').boundingBox()
    const card = await panel.boundingBox()
    expect(Math.abs(sidebar!.y + sidebar!.height - card!.y - card!.height)).toBeLessThan(2)
  }
  await expect(rows.locator('article')).toHaveCount(20)
  await aligned()
  await expect(rows.locator('article').nth(0)).toContainText('Public Factory')
  await expect(rows).not.toContainText('Hidden Company')
  await expect(rows.locator('article').filter({ hasText: /Showroom 10\b/ })).toContainText(/公司名称\s*—/)
  await rows.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  expect(await rows.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await panel.getByRole('button', { name: '下一页' }).click()
  await expect(rows.locator('article')).toHaveCount(4)
  expect(await rows.evaluate((el) => el.scrollTop)).toBe(0)
  await page.setViewportSize({ width: 1024, height: 700 })
  await page.getByRole('searchbox').fill('Showroom 24')
  await expect(rows.locator('article')).toHaveCount(1)
  await aligned()
})

test('company search filters totals and excludes cash company names', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock.replace("role: 'admin'", "role: 'customer'") }),
  )
  await page.goto('/finance/balances')
  const search = page.getByRole('searchbox', { name: /公司名称/ })
  await expect(page.locator('.funds-details article')).toHaveCount(20)
  await search.fill('  LiC Fac  ')
  await expect(page.locator('.funds-details article')).toHaveCount(12)
  await expect(page.locator('.funds-summary dd')).toHaveText(['120 000 000 000.00', '0.00'])
  await search.fill('Hidden Company')
  await expect(page.locator('.funds-details article')).toHaveCount(0)
  await expect(page.locator('.funds-summary')).toHaveCount(0)
})
