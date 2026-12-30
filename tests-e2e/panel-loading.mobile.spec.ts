import type { Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

// Stop reads in the local mock, leaving both the chunk and data transitions observable.
const gate = 'await new Promise(resolve => window.finishPanelRead = resolve);'
const client = uiSupabaseModule
  .replace(
    "if (name === 'catalog_compact')",
    `
    if (name === 'catalog_compact') {
      ${gate}
      return {data:Array.from({length:6},(_,i)=>['id'+i,'MODEL-'+i,'12F',null,'',1,1,1,10,0,[]])}
    }
    if (name === 'managed_accounts') { ${gate} }
    if (name === 'account_usage' && window.__directoryGate) { ${gate} }
    $&`,
  )
  .replace(
    'window.__directoryCalls =',
    `
    if(body.action==='inventory'){
      ${gate}
      return {data:{rows:[{model:'A12F',series:'12F',physical:100,held:45,pending:5,available:50,first:50}]},error:null}
    }
    if(body.action==='balances'){
      ${gate}
      return {data:{retrieved_at:now,rows:['UZS','USD'].map((currency,i)=>({id:i+1,name:'SHOWROOM',level:1,category:'A',currency,balance:10,active:true}))},error:null}
    }
    if(body.action==='prices'){
      ${gate}
      return {data:{date:'2026-12-01',accounts:[{id:'1',category:'A',name:'Store',level:1,inn:'123',company:'Ceramics',sheets:[{id:1,no:'N01',grade:1,country:'UZ',from:'2026-01-01'}]}],prices:[{table:1,code:'12J',kind:'标准',value:14}]},error:null}
    }
    $&`,
  )

test.beforeEach(async ({ page, baseURL, isMobile }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: isMobile ? 320 : 375, height: 740 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: client }),
  )
})

async function rect(locator: Locator) {
  await expect(locator).toBeVisible()
  return locator.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return [x, y, width, height].map(Math.round)
  })
}

async function ready(page: Page) {
  await page.waitForFunction(() => !!Reflect.get(window, 'finishPanelRead'))
  await expect(page.locator('main .loading-placeholder').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
}

async function finish(page: Page) {
  await page.evaluate(() => Reflect.get(window, 'finishPanelRead')())
  await expect(page.locator('main .loading-placeholder')).toHaveCount(0)
  await expect(page.locator('.loading-fade')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
}

async function holdModule(page: Page, pattern: RegExp) {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(pattern, async (route) => {
    await pending
    await route.continue()
  })
  return release
}

for (const mode of ['list', 'grid', 'table']) {
  test('finder preserves ' + mode + ' across the data and component waits', async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('finder:admin-1:phone', value), mode)
    const release = await holdModule(page, /\/finder\/Finder\.vue(?:\?t=\d+)?$/)
    await page.goto('/catalog?hub=find')
    await ready(page)
    const placeholder = page.locator('.finder-skeleton > :last-child > :first-child')
    const start = await rect(placeholder)
    await page.evaluate(() => Reflect.get(window, 'finishPanelRead')())
    await expect(page.locator('.finder-skeleton[aria-busy=true]')).toHaveCount(0)
    expect(await rect(placeholder)).toEqual(start)
    release()
    const end = await rect(page.locator('.tiles.' + mode + ' article').first())
    expect(end.slice(0, 3)).toEqual(start.slice(0, 3))
    expect(Math.abs(start[3] - end[3])).toBeLessThanOrEqual(3)
    await expect(page.locator('.loading-fade,.finder-skeleton')).toHaveCount(0)
  })
}

for (const tab of ['staff', 'test-customers']) {
  test('settings keeps the first member in place across both waits on ' + tab, async ({ page }) => {
    const release = await holdModule(page, /\/(StaffManagementPage|TestCustomerAccounts)\.vue(?:\?t=\d+)?$/)
    await page.goto('/settings/' + tab)
    const avatar = page.locator('main [role=status] .loading-placeholder.rounded-full').first()
    const before = await rect(avatar)
    release()
    await ready(page)
    expect(await rect(avatar)).toEqual(before)
    const form = page.locator('main form').first()
    const formTop = tab === 'test-customers' ? (await rect(form))[1] : null
    await finish(page)
    expect(await rect(page.locator('main li[data-reveal-parts] > :first-child').first())).toEqual(before)
    if (formTop !== null) expect((await rect(form))[1]).toBe(formTop)
  })
}

for (const canBuy of [true, false]) {
  test('platform order card reserves the allowed actions, purchase ' + canBuy, async ({ page }) => {
    const orders = client
      .replace(
        'function from(table) {',
        `
      ${canBuy ? '' : "admin.is_clerk = true; admin.staff_permissions = ['orders'];"}
      records.orders = [{
        id:'o1',order_no:'TP-001',account_id:parent.id,account:{...parent, company_name:'Tile Factory'},
        status:'shipped',currency:'USD',created_at:now,
        ledger_progress:{status:'shipped',doc:'XSCK-012',invoice:'signed',shipped_at:now},
        items:[{product_id:'p1',boxes:10,m2_total:14.4,stock_level:1,unit_price:5,line_total:72}]
      }]
      $&`,
      )
      .replace("if (operation !== 'select')", `if (table === 'orders' && operation === 'select') { ${gate} } $&`)
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body: orders }),
    )
    await page.goto('/orders?tab=platform')
    await ready(page)
    const before = await rect(page.locator('main [role=status] .order-tile').first())
    await finish(page)
    const card = page.locator('main article.order-tile').first()
    await expect(card.getByRole('button', { name: '再购到新草稿' })).toHaveCount(canBuy ? 1 : 0)
    const after = await rect(card)
    expect(after.slice(0, 3)).toEqual(before.slice(0, 3))
    // Inline text metrics differ by one CSS pixel between Linux Chromium and macOS.
    expect(Math.abs(after[3] - before[3])).toBeLessThanOrEqual(1)
  })
}

test('inventory reserves its summary, timestamp and sort row above the first result', async ({ page }) => {
  await page.goto('/inventory')
  await ready(page)
  const before = await rect(page.locator('main [role=status] .stock-line').nth(1))
  const input = await rect(page.locator('main input[type=search]'))
  await finish(page)
  expect(await rect(page.locator('.stock-list .stock-line').first())).toEqual(before)
  expect(await rect(page.locator('main input[type=search]'))).toEqual(input)
})

test('account totals and online status do not displace search or the first account', async ({ page }) => {
  await page.addInitScript(() => {
    const pending = new Promise<void>((resolve) => Reflect.set(window, 'finishDirectory', resolve))
    Reflect.set(window, '__directoryGate', pending)
  })
  await page.goto('/admin/accounts')
  await ready(page)
  const search = page.locator('.account-filter input[type=search]')
  const row = page.locator('main .account-row').first()
  const input = await rect(search)
  const before = await rect(row)
  await page.evaluate(() => Reflect.get(window, 'finishDirectory')())
  await expect(page.locator('.accounts-list .account-row .loading-placeholder').first()).toBeVisible()
  const interim = await rect(row)
  expect(await rect(search)).toEqual(input)
  expect(interim.slice(0, 3)).toEqual(before.slice(0, 3))
  // A long name can wrap on a narrow screen. Only its additional lines may increase the row height.
  const wrapped = await row.getByText('Tashkent Ceramics', { exact: true }).evaluate((name) => {
    return name.getBoundingClientRect().height - parseFloat(getComputedStyle(name).lineHeight)
  })
  expect(Math.abs(interim[3] - before[3] - wrapped)).toBeLessThanOrEqual(1)
  await finish(page)
  expect(await rect(search)).toEqual(input)
  expect(await rect(row)).toEqual(interim)
})

test('currency summaries reserve space above balance details', async ({ page }) => {
  await page.goto('/finance')
  await ready(page)
  const placeholders = page.locator('.funds-details [role=status] > div')
  const start = [await rect(placeholders.first()), await rect(placeholders.nth(1))]
  await finish(page)
  const rows = page.locator('.funds-details li')
  expect([await rect(rows.first()), await rect(rows.nth(1))]).toEqual(start)
})

test('price filters occupy the same rows during loading', async ({ page }) => {
  await page.goto('/prices')
  await ready(page)
  const header = page.locator('main .surface-card > :first-child').first()
  const before = await rect(header)
  await finish(page)
  await expect(page.locator('main input[type=search]')).toBeVisible()
  expect(await rect(header)).toEqual(before)
})

for (const quick of [true, false]) {
  test('mobile catalog reserves the selected layout, quick ' + quick, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('catalog:quick', String(value)), quick)
    await page.goto('/catalog')
    await ready(page)
    const panel = page.locator('.catalog [aria-busy=true] > .grid > :last-child').first()
    const before = await rect(panel.locator(':scope > :last-child > :first-child'))
    const toolbar = await rect(page.locator('.catalog-tools'))
    await finish(page)
    const row = page.locator(quick ? '.sample-panel .quick-list > :first-child' : '.sample-panel .photo-card').first()
    const actual = await rect(row)
    expect(await rect(page.locator('.catalog-tools'))).toEqual(toolbar)
    expect(actual.slice(0, 3)).toEqual(before.slice(0, 3))
    expect(Math.abs(actual[3] - before[3])).toBeLessThanOrEqual(quick ? 0 : 1)
  })
}
