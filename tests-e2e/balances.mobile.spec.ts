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
    `if(body.action==='balances')return {data:{retrieved_at:now,rows:Array.from({length:24},(_,i)=>({id:i===0?98765:i+1,tax_number:i===0?'001234567':null,category:'Tashkent Ceramics',name:'Showroom '+(i+1),level:i%2?2:1,company:i%2?'Hidden Company':'Public Factory',currency:i%2?'USD':'UZS',balance:i%2?-20:10000000000,active:true,as_of:'2026-12-01'}))},error:null}
window.__directoryCalls =`,
  )
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local only')
  await page.addInitScript(() => localStorage.setItem('app:locale', localStorage.getItem('app:locale') || 'zh'))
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
  const panel = page.locator('.funds-details')
  await expect(panel.locator('table')).toHaveCount(0)
  const first = panel.locator('details').first()
  await expect(first.locator('summary')).toContainText('10 000 000 000.00 UZS')
  await expect(first.locator('dl')).toBeHidden()
  await first.locator('summary').click()
  await expect(first.locator('dl')).toContainText('Public Factory')
  await expect(first.locator('dl')).toContainText('001234567')
  await expect(first.locator('dl')).toBeVisible()
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await first.locator('summary').click()
  await expect(first.locator('dl')).toBeHidden()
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

test('customer pages keep actions in content without duplicate toolbars', async ({ page, isMobile }) => {
  if (process.env.CI && isMobile) test.setTimeout(60_000)
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock.replace("role: 'admin'", "role: 'customer'") }),
  )
  for (const path of ['/settings', '/finance/balances', '/orders', '/notifications']) {
    await page.goto(path)
    await expect(page.locator('header.app-header')).toBeVisible()
    await expect(page.locator('main .page-toolbar')).toHaveCount(0)
    for (const width of [1440, 360, 320]) {
      await page.setViewportSize({ width, height: 760 })
      await expect.poll(() => page.evaluate(() => window.innerWidth), path).toBe(width)
      if (path === '/orders' || path === '/finance/balances') {
        const refresh = page.getByRole('button', { name: '刷新', exact: true })
        if (width < 768) {
          await expect(page.locator('main > .tile-pull')).toHaveCount(1)
          await expect(refresh).toHaveCount(0)
        } else {
          await expect(page.locator('main .tile-pull'), path).toHaveCount(0)
          await expect(refresh, path).toBeVisible()
          await expect(refresh, path).toBeInViewport()
          await expect(refresh.locator('..').getByRole('searchbox')).toBeVisible()
        }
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
  await expect(rows.locator('tbody tr')).toHaveCount(20)
  await aligned()
  await expect(rows.getByRole('columnheader')).toHaveText([
    '账户',
    '余额',
    '状态',
    '公司名称',
    '税号',
    '最后发货',
    '截至',
  ])
  await expect(page.locator('.funds-panel')).not.toContainText('UTC+5')
  await expect(rows.locator('tbody tr').nth(0)).toContainText('Public Factory')
  await expect(rows).not.toContainText('Hidden Company')
  await expect(
    rows
      .locator('tbody tr')
      .filter({ has: page.getByText('Showroom 10', { exact: true }) })
      .locator('td')
      .nth(2),
  ).toHaveText('—')
  await rows.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  expect(await rows.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await panel.getByRole('button', { name: '下一页' }).click()
  await expect(rows.locator('tbody tr')).toHaveCount(4)
  expect(await rows.evaluate((el) => el.scrollTop)).toBe(0)
  await page.setViewportSize({ width: 1024, height: 700 })
  await page.getByRole('searchbox').fill('Showroom 24')
  await expect(rows.locator('tbody tr')).toHaveCount(1)
  await aligned()
})

test('company search filters totals and excludes cash company names', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock.replace("role: 'admin'", "role: 'customer'") }),
  )
  await page.goto('/finance/balances')
  const search = page.getByRole('searchbox', { name: /公司名称/ })
  await expect(page.locator('.funds-details :is(tbody tr, details)')).toHaveCount(20)
  await expect(search).toHaveAttribute('placeholder', '搜索账户、公司名称或税号')
  await search.fill('98765')
  await expect(page.locator('.funds-details :is(tbody tr, details)')).toHaveCount(0)
  await search.fill(' 001234567 ')
  await expect(page.locator('.funds-details :is(tbody tr, details)')).toHaveCount(1)
  await expect(page.getByText('Showroom 1', { exact: true })).toBeVisible()
  await expect(page.locator('.funds-summary dd')).toHaveText(['10 000 000 000.00', '0.00'])
  await search.fill('  LiC Fac  ')
  await expect(page.locator('.funds-details :is(tbody tr, details)')).toHaveCount(12)
  await expect(page.locator('.funds-summary dd')).toHaveText(['120 000 000 000.00', '0.00'])
  await search.fill('Hidden Company')
  await expect(page.locator('.funds-details :is(tbody tr, details)')).toHaveCount(0)
  await expect(page.locator('.funds-summary')).toHaveCount(0)
})

test('finance groups non-Chinese balances with commas in the summary and table', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/finance')
  await expect(page.locator('.funds-details :is(tbody tr, details)')).toHaveCount(20)
  for (const lang of ['ru', 'uz', 'en']) {
    await page.evaluate((code) => localStorage.setItem('app:locale', code), lang)
    await page.reload()
    await expect(page.locator('.funds-summary dd').first()).toHaveText('120,000,000,000.00')
    await expect(page.locator('.funds-details :is(tbody td, summary strong)').first()).toHaveText(
      '10,000,000,000.00 UZS',
    )
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width)
  }
})

test('customer sees largest debts first across pages', async ({ page }) => {
  const body = mock.replace("role: 'admin'", "role: 'customer'").replace('i%2?-20:10000000000', '-(i+1)')
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/finance/balances')
  const rows = page.locator('.funds-details summary')
  await expect(rows.first()).toContainText('Showroom 1')
  await page.getByRole('combobox', { name: '全部余额' }).click()
  await page.getByRole('option', { name: '欠款', exact: true }).click()
  await expect(rows.first()).toContainText('Showroom 24')
  await expect(rows.nth(1)).toContainText('Showroom 23')
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(rows.last()).toContainText('-1.00 UZS')
})

test('customer exports all filtered balances with text tax IDs and hidden cash companies', async ({ page }) => {
  const body = mock.replace("role: 'admin'", "role: 'customer'")
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/finance/balances')
  const button = page.getByRole('button', { name: '导出 Excel' })
  async function workbook() {
    const pending = page.waitForEvent('download', { timeout: 6000 })
    await button.click()
    const file = await pending
    expect(file.suggestedFilename()).toMatch(/\.xlsx$/)
    const { readFile } = await import('node:fs/promises')
    const { default: JSZip } = await import('jszip')
    const zip = await JSZip.loadAsync(await readFile(await file.path()))
    return Promise.all(
      ['worksheets/sheet1', 'worksheets/sheet2', 'sharedStrings'].map((name) =>
        zip.file('xl/' + name + '.xml')!.async('string'),
      ),
    )
  }
  const [details, summary, strings] = await workbook()
  expect(details.match(/<row /g)).toHaveLength(25)
  expect(strings).toContain('001234567')
  expect(strings).not.toContain('Hidden Company')
  expect(summary).toContain('<v>-240</v>')
  await page.getByRole('combobox', { name: '全部余额' }).click()
  await page.getByRole('option', { name: '欠款', exact: true }).click()
  const [debts, totals] = await workbook()
  expect(debts.match(/<row /g)).toHaveLength(13)
  expect(totals).not.toContain('120000000000')
  await page.getByRole('searchbox').fill('No matches')
  await expect(button).toBeDisabled()
})

test('details reuse requests, export all pages and refresh on explicit search', async ({ page }) => {
  const body = mock.replace("role: 'admin'", "role: 'customer'").replace(
    'window.__directoryCalls =',
    `
    if(body.action==='statement'){
      if(body.mode==='statements')return {data:{accounts:[],more:false,rows:[]}}
      const calls=Number(sessionStorage.getItem('calls')||0)+1
      sessionStorage.setItem('calls',String(calls))
      return {data:{accounts:[],more:body.page===1,rows:[{customer:body.customer,day:'2026-12-01',doc:'TEST-'+body.page,kind:'sale',amount:-25,lines:[{model:'MODEL-'+body.page,boxes:2,sqm:3}]}]}}
    }
    window.__directoryCalls =`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('/finance/balances')
  await page.getByRole('button', { name: '明细', exact: true }).first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('TEST-1')).toBeVisible()
  await expect(dialog.locator('.dialog-body').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).resolves.toBe(
    true,
  )
  await dialog.getByRole('button', { name: '下一页' }).click()
  await expect(dialog.getByText('TEST-2')).toBeVisible()
  const download = page.waitForEvent('download', { timeout: 8000 })
  const button = dialog.getByRole('button', { name: '导出 Excel' })
  await button.click()
  const file = await download
  const { readFile } = await import('node:fs/promises')
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(await readFile(await file.path()))
  const strings = await zip.file('xl/sharedStrings.xml')!.async('string')
  for (const label of ['TEST-1', 'TEST-2', 'MODEL-1', 'MODEL-2']) expect(strings).toContain(label)
  await dialog.getByRole('button', { name: '上一页' }).click()
  await expect(dialog.getByText('TEST-1')).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('calls'))).toBe('2')
  await dialog.getByRole('searchbox').fill('TEST')
  await expect(button).toBeDisabled()
  await dialog.getByRole('searchbox').press('Enter')
  await expect(button).toBeEnabled()
  await dialog.getByRole('button', { name: '筛选', exact: true }).click()
  await dialog.getByRole('button', { name: '近 7 天' }).click()
  await expect(dialog.getByText(/\d{4}-\d{2}-\d{2} – \d{4}-\d{2}-\d{2}/)).toBeVisible()
  await expect(button).toBeEnabled()
})

test('complete ledger serves finance tabs locally and preloads statements once', async ({ page }) => {
  const body = mock.replace("role: 'admin'", "role: 'customer'").replace(
    'window.__directoryCalls =',
    `
 if(body.action==='statement'){
 sessionStorage.setItem('modes',(sessionStorage.getItem('modes')||'')+body.mode+',')
 const kinds=body.mode==='statements'?['statement']:['sale','return','receipt','refund']
 return {data:{more:false,accounts:[],rows:kinds.map((kind,i)=>({customer:body.customer,kind,doc:'DOC-'+kind,day:'2026-12-01',amount:i,unsettled:i===1||i===3}))}}
 }
 window.__directoryCalls =`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/finance/balances')
  await page.getByRole('button', { name: '明细', exact: true }).first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toHaveCSS('animation-name', 'finance-history-enter')
  await expect(dialog.locator('summary strong').filter({ hasText: 'DOC-' })).toHaveCount(4)
  for (const [name, kinds] of [
    ['销售与退货', ['sale', 'return']],
    ['收付款', ['receipt', 'refund']],
    ['未对账', ['return', 'refund']],
    ['历史对账单', ['statement']],
    ['资金流水', ['sale', 'return', 'receipt', 'refund']],
  ] as const) {
    await dialog.getByRole('button', { name, exact: true }).click()
    await expect(dialog.locator('summary strong').filter({ hasText: 'DOC-' })).toHaveText(kinds.map((k) => 'DOC-' + k))
  }
  expect(await page.evaluate(() => sessionStorage.getItem('modes'))).toBe('ledger,statements,')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toHaveCount(0)
})

test('finance panel keeps the close target and paging inside iPhone safe areas', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  const body = mock.replace("role: 'admin'", "role: 'customer'").replace(
    'window.__directoryCalls =',
    `
    if(body.action==='statement')return {data:{accounts:[],more:body.page===1,rows:Array.from({length:25},(_,i)=>({customer:body.customer,doc:'SALE-'+i,day:'2026-12-01',kind:'sale',amount:-20}))}}
    window.__directoryCalls =`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/finance/balances')
  await page.addStyleTag({ content: ':root{--safe-top:59px;--safe-bottom:34px}' })
  await page.getByRole('button', { name: '明细', exact: true }).first().click()
  const dialog = page.getByRole('dialog')
  const close = dialog.getByRole('button', { name: '关闭', exact: true })
  await expect(dialog).toHaveCSS('transform', 'none')
  await expect(dialog.getByRole('button', { name: '下一页' })).toBeVisible()
  expect(
    (await dialog.locator('footer').boundingBox())!.y + (await dialog.locator('footer').boundingBox())!.height,
  ).toBeLessThanOrEqual(818)
  await dialog.locator('.dialog-body').evaluate((el) => (el.scrollTop = 400))
  const box = (await close.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(59)
  expect(box.height).toBeGreaterThanOrEqual(44)
  expect((await dialog.locator('header').boundingBox())!.y).toBeGreaterThanOrEqual(59)
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await close.tap()
  else await close.click()
  await expect(dialog).toHaveCount(0)
})

test('startup uses a continuous background until the shell is removed', async ({ page }) => {
  await page.route(/\/src\/main\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: "import '/src/assets/main.css'" }),
  )
  await page.goto('/')
  const startup = page.locator('#startup')
  await expect(startup).toBeVisible()
  for (const target of [startup, page.locator('html'), page.locator('body')])
    await expect(target).toHaveCSS('background-color', 'rgb(3, 43, 35)')
  await startup.evaluate((el) => el.remove())
  await expect(page.locator('body')).not.toHaveCSS('background-color', 'rgb(3, 43, 35)')
})
