import { toolbarAction } from './support/toolbar'
import { startPull } from './support/pagePull'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const workflowMock = uiSupabaseModule
  .replace(
    'function from(table) {',
    `
const makeOrder = (id, status, price = 5) => ({ id, order_no: id, account_id: parent.id,
  status, currency: 'USD', created_at: now, account: parent,
  items: [{ id: id + '-item', product_id: 'tile-1', color_code:'D19', boxes: 10, stock_level: 1,
    m2_per_box: 1.44, m2_total: 14.4, unit_price: price, line_total: price === null ? null : 72 }]
})
records.orders = [makeOrder('NEW-ORDER', 'pending'), makeOrder('OLD-REVIEW', 'audited'),
  makeOrder('NO-PRICE', 'pending', null), makeOrder('BOOKED', 'accounted')]
function from(table) {
`,
  )
  .replace('in: () => chain', 'in: (key, values) => { filters.push([key, values]); return chain }')
  .replace('row[key] === value', 'Array.isArray(value) ? value.includes(row[key]) : row[key] === value')
  .replace(
    'if (patch) rows.forEach',
    `if (patch && table === 'orders') window.__lastOrderUpdate = patch;
    if (patch) rows.forEach`,
  )

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: workflowMock }),
  )
})

test('pending orders include historical orders and block accounting without prices', async ({ page }) => {
  await page.goto('/orders?tab=platform')
  await page.getByRole('button', { name: '待记账', exact: true }).click()
  const link = (id: string) =>
    page.getByRole('link', { name: new RegExp(id) }).or(
      page
        .getByRole('row')
        .filter({ hasText: id })
        .getByRole('button', { name: new RegExp(id) }),
    )
  await expect(link('NEW-ORDER')).toBeVisible()
  await expect(link('OLD-REVIEW')).toBeVisible()
  await expect(link('BOOKED')).toHaveCount(0)
  await link('NO-PRICE').click()
  const account = page.getByRole('button', { name: '记账', exact: true })
  await expect(account).toBeDisabled()
  await page.goto('/orders/OLD-REVIEW')
  await account.click()
  await expect(account).toHaveCount(0)
  expect(await page.evaluate(() => Reflect.get(window, '__lastOrderUpdate'))).toMatchObject({ status: 'accounted' })
})

test('retired review URL opens orders and offers no review status or navigation', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/audit')
  await expect(page).toHaveURL(/\/orders$/)
  await page.getByRole('button', { name: '平台订单', exact: true }).click()
  await expect(page.getByRole('link', { name: '审核', exact: true })).toHaveCount(0)
  await expect(page.getByText('已审核', { exact: true })).toHaveCount(0)
  await expect(page.getByText('待记账', { exact: true }).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('order detail offers accounting directly and has no review action', async ({ page }) => {
  await page.goto('/orders/NEW-ORDER')
  await expect(page.getByRole('button', { name: '审核', exact: true })).toHaveCount(0)
  const account = page.getByRole('button', { name: '记账', exact: true })
  await expect(account).toBeEnabled()
  await account.click()
  await expect(account).toHaveCount(0)
  await expect(page.getByRole('button', { name: '发货', exact: true })).toBeVisible()
  expect(await page.evaluate(() => Reflect.get(window, '__lastOrderUpdate'))).toMatchObject({ status: 'accounted' })
})

test('order columns align on desktop and become labeled fields on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/orders?tab=platform')
  await expect(page.locator('thead > tr > th')).toHaveCount(8)
  await expect(page.getByRole('columnheader', { name: '预估金额' })).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: 'NEW-ORDER' })).toContainText('72.00 USD')
  await expect(page.locator('tr > tr')).toHaveCount(0)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.locator('main a[href="/orders/NEW-ORDER"]').click()
  await expect(page.locator('table.order-lines thead')).toHaveCSS('clip-path', 'inset(100%)')
  await expect(page.locator('table.order-lines td[data-label]')).toHaveCount(5)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('legacy warehouse links open the order center', async ({ page }) => {
  await page.goto('/warehouse')
  await expect(page).toHaveURL(/\/orders$/)
  await expect(page.locator('a[href="/warehouse"]')).toHaveCount(0)
})

test('order detail verifies grade, shade and boxes before shipping', async ({ page }) => {
  await page.goto('/orders/BOOKED')
  await page.getByRole('button', { name: '发货', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('等级 1')
  await expect(dialog).toContainText('D19')
  await expect(dialog).toContainText('10 箱')
  expect(await page.evaluate(() => Reflect.get(window, '__lastOrderUpdate'))).toBeUndefined()
  await dialog.getByRole('button', { name: '发货' }).click()
  await expect(page.getByRole('button', { name: '发货', exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => Reflect.get(window, '__lastOrderUpdate'))).toMatchObject({ status: 'shipped' })
})

test('order editor replaces and restores, merges stock and sends only the reviewed version', async ({
  page,
  isMobile,
}) => {
  // This scenario edits several lines and reviews the full order in one session.
  if (process.env.CI && isMobile) test.setTimeout(60_000)
  const mock = workflowMock
    .replace(
      'function from(table) {',
      `
 const progress={full_edit:true,revision:2,review:'approved',status:'pending'}
 Object.assign(records.orders[0],{ledger_progress:progress,sub_account_id:'sub-1',customer_snapshot:{sub_account:{id:'sub-1',account_name:'账户乙',company_name:'Example LLC',inn:'123456789'}}})
 function from(table) {`,
    )
    .replace(
      "if (name === 'catalog_compact')",
      `
 if(name==='ledger_order_status')return {data:{editing:true,phase:'received',revision:2,tracking:progress}}
 if(name==='order_edit_history')return {data:[{actorRole:'child',actor:'ERP category 972dbaa3-9217-4e5f-abe3-9979d9cbae34',customer:{name:'Ledger customer b2b00000-0000-8000-8000-000000000110',inn:'123456789',company:'Example LLC'},at:'2026-12-18T10:00:00Z',action:'replace_items',revision:1,before:[{model:'A12',level:1,color:'D19',boxes:10}],after:[{model:'A12',level:1,color:'D19',boxes:12}]}]}
 if(name==='order_edit_catalog')return {data:[['tile-1','A12','D19',1.44],['tile-1','A12','D20',1.44,2],['tile-1','A12','D21',1.44,2,0],['tile-2','B12','B1',1.2],['tile-2','B12','B2',1.2]].map(([product_id,model,color_code,area,stock_level=1,available=12])=>({product_id,model,stock_level,color_code,area,available,image:product_id==='tile-1'?'/assets/v1/'+'a'.repeat(64)+'/detail.webp':null}))}
 if(name==='catalog_compact')`,
    )
    .replace(
      'window.__directoryCalls =',
      `
 if(body.action==='edit-order'){window.__edit=body;return {data:{accepted:true}}}
 window.__directoryCalls =`,
    )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.route('**/assets/v1/*/list.webp', (route) => route.fulfill({ status: 404 }))
  await page.route('**/assets/v1/*/detail.webp', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="100"><rect width="180" height="100"/></svg>',
    }),
  )
  await page.goto('/orders/NEW-ORDER')
  await expect(page.getByText(/Example LLC/)).toBeVisible()
  await expect(page.getByText(/123456789/)).toBeVisible()
  await page.getByRole('button', { name: '变更记录' }).click()
  const history = page.getByRole('dialog', { name: '变更记录' })
  for (const value of ['下单子账户', '等级 L1', '色号 D19', '账户乙', '123456789', 'Example LLC', '×10', '×12'])
    await expect(history).toContainText(value)
  await expect(history).not.toContainText(/ERP|Ledger|972dbaa3|b2b00000|V1/)
  expect(await history.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientHeight < innerHeight * 0.85)).toBe(
    true,
  )
  await page.keyboard.press('Escape')
  await expect(history).toBeHidden()
  await page.getByRole('button', { name: '修改订单' }).click()
  const editor = page.getByRole('dialog', { name: '修改订单' })
  await expect(editor.getByText('A12', { exact: true })).toBeVisible()
  expect(await editor.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const thumbnail = editor.locator('.sample-face img')
  await expect(thumbnail).toHaveAttribute('src', /detail\.webp$/)
  // Cover the square frame without stretching the landscape image.
  await expect(thumbnail).toHaveCSS('--tile-visible', '1')
  // Measure the final crop after the progressive photo's focus animation.
  await expect(thumbnail).toHaveClass(/photo-ready/)
  const fit = await thumbnail.evaluate(async (img) => {
    await Promise.all(img.getAnimations().map((animation) => animation.finished))
    const frame = img.parentElement!
    const box = frame.getBoundingClientRect()
    const face = img.getBoundingClientRect()
    return {
      coverage: Math.min(face.width / frame.clientWidth, face.height / frame.clientHeight),
      offset: Math.abs(face.left + face.width / 2 - box.left - box.width / 2),
      ratio: face.width / face.height,
    }
  })
  expect(fit.coverage).toBeCloseTo(1, 2)
  expect(fit.offset).toBeLessThan(1)
  expect(fit.ratio).toBeCloseTo(1.8, 2)
  const level = editor.getByRole('combobox').first()
  await level.click()
  await editor.getByRole('option', { name: 'L2' }).click()
  await editor.getByRole('combobox').last().click()
  await expect(editor.getByRole('option', { name: /D21/ })).toBeDisabled()
  await editor.getByRole('option', { name: /D20/ }).click()
  await level.click()
  await editor.getByRole('option', { name: 'L1' }).click()
  await editor.getByText('换品', { exact: true }).click()
  await editor.getByRole('checkbox').check()
  await editor.getByRole('button', { name: /B12.*B1/ }).click()
  await expect(editor.getByRole('spinbutton')).toHaveValue('12')
  await editor.getByText('恢复', { exact: true }).click()
  await expect(editor.getByRole('spinbutton')).toHaveValue('10')
  await editor.getByText('移除', { exact: true }).click()
  await expect(editor.getByText('确认订单变更')).toBeDisabled()
  await editor.getByText('恢复', { exact: true }).click()
  for (let i = 0; i < 2; i++) {
    await editor.getByRole('button', { name: '添加商品' }).click()
    await editor.getByRole('button', { name: /B12.*B2/ }).click()
    await editor.getByRole('button', { name: '添加商品 · 1' }).click()
  }
  await editor.getByRole('spinbutton').last().fill('12')
  await expect(editor.getByText('确认订单变更')).toBeDisabled()
  await editor.getByRole('spinbutton').last().fill('4')
  await editor.locator('textarea').fill('test')
  await editor.getByText('确认订单变更').click()
  await editor.getByText('提交变更').click()
  await expect(editor).toBeHidden()
  expect(await page.evaluate(() => Reflect.get(window, '__edit'))).toMatchObject({
    revision: 2,
    remark: 'test',
    items: [
      { product_id: 'tile-1', boxes: 10 },
      { product_id: 'tile-2', color_code: 'B2', boxes: 5 },
    ],
  })
})

test('order skeleton is replaced by rows and refresh keeps them visible', async ({ page }) => {
  const body = workflowMock.replace(
    "if (operation !== 'select')",
    "if(table==='orders')await new Promise(resolve=>setTimeout(resolve,650)); if (operation !== 'select')",
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/orders?tab=platform')
  const main = page.locator('main')
  await expect(main.locator('[role=status] [aria-hidden=true]').first()).toBeVisible()
  const order = main.locator('a[href="/orders/NEW-ORDER"]')
  await expect(order).toBeVisible()
  const refresh = main.getByRole('button', { name: '刷新' })
  await expect(refresh).toHaveCount(0)
  const tray = await startPull(page)
  await expect(tray).toHaveAttribute('data-state', 'refreshing')
  await expect(order).toBeVisible()
  await expect(tray).toHaveAttribute('data-state', 'done')
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(refresh).toBeEnabled()
  const sidebar = await page.locator('.app-sidebar').boundingBox()
  const card = await main.locator('.surface-card').boundingBox()
  expect(Math.abs(sidebar!.y + sidebar!.height - card!.y - card!.height)).toBeLessThan(2)
})

test('order detail and video thumbnail show skeletons during loading', async ({ page }) => {
  const mock = workflowMock
    .replace(
      'const result = async (single = false) => {',
      `$&
      if (table === 'orders' && single) await new Promise(resolve => window.resumeOrder = resolve)
    `,
    )
    .replace(
      'export const supabase = {',
      `
      records.order_attachments = [{id:'video',order_id:'NEW-ORDER',mime:'video/mp4',storage_path:'test.mp4',size_bytes:1024}]
      $& storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:'/test.mp4'}})})},
    `,
    )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.route('**/test.mp4', () => {})
  await page.goto('/orders/NEW-ORDER')
  await expect(page.getByTestId('detail-loading')).toBeVisible()
  await page.waitForFunction(() => Reflect.has(window, 'resumeOrder'))
  await page.evaluate(() => Reflect.get(window, 'resumeOrder')())
  const media = page.locator('a[href="/test.mp4"]')
  await expect(media.getByRole('status')).toBeVisible()
  await expect(page.getByTestId('detail-loading')).toBeHidden()
  await media.locator('video').dispatchEvent('loadedmetadata')
  await expect(media.getByRole('status')).toBeHidden()
})

test('cancelled order history separates a failed customer request from a clerk rejection', async ({ page }) => {
  const mock = workflowMock.replace("makeOrder('NEW-ORDER', 'pending')", "makeOrder('NEW-ORDER', 'cancelled')").replace(
    "if (name === 'catalog_compact')",
    `
      if (name === 'order_edit_history') return {data:[
        {action:'declined',actorRole:'clerk',outcome:'accepted',at:'2026-12-18T10:10:00Z'},
        {action:'cancel',actorRole:'parent',outcome:'rejected',at:'2026-12-18T10:09:00Z'},
        {action:'submitted',actorRole:'child',at:'2026-12-18T10:00:00Z',outcome:'accepted'}
      ]}
      $&`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/orders/NEW-ORDER')
  await page.getByRole('button', { name: '变更记录' }).click()
  const entries = page.getByRole('dialog').getByRole('article')
  await expect(entries.nth(0)).toContainText('开单员驳回订单')
  await expect(entries.nth(0)).toContainText('后台开单员')
  await expect(entries.nth(1)).toContainText('主账户')
  await expect(entries.nth(1)).toContainText('未生效')
  await expect(entries.nth(2)).toContainText('下单子账户')
  const dialog = page.getByRole('dialog')
  for (const size of [page.viewportSize()!, { width: 568, height: 320 }]) {
    await page.setViewportSize(size)
    await expect
      .poll(() =>
        dialog.evaluate((el) => {
          const r = el.getBoundingClientRect()
          return Math.max(
            Math.abs(r.left + r.width / 2 - innerWidth / 2),
            Math.abs(r.top + r.height / 2 - innerHeight / 2),
          )
        }),
      )
      .toBeLessThan(2)
  }
  const body = dialog.locator('section')
  await body.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  expect(await body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect(dialog.locator('header')).toBeInViewport()
})

test('order history hides amounts for a child without price access', async ({ page }) => {
  const body = workflowMock
    .replace("role: 'admin'", "role: 'customer'")
    .replace('account_id: parent.id, full_name', 'account_id: sub.id, full_name')
    .replace('function from(table) {', 'records.child_orders=records.orders; function from(table) {')
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/orders?tab=platform')
  await expect(page.locator('main')).toContainText('NEW-ORDER')
  await expect(page.locator('main')).not.toContainText('72.00 USD')
  await expect(page.locator('main')).not.toContainText('预估金额')
})

test('final total requires a converted sale, visible prices and complete sales lines', async ({ page }) => {
  const body = workflowMock.replace(
    "if (name === 'catalog_compact')",
    `
 if(name==='ledger_order_status')return {data:{phase:'converted',visible:args.p_id!=='OLD-REVIEW',tracking:{doc:'S1',accounted_at:now,actual:[{model:'A12',grade:'1',boxes:10,sqm:14.4,usd:args.p_id==='NO-PRICE'?null:89.65}]}}}
 if(name==='catalog_compact')`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  for (const id of ['NEW-ORDER', 'NO-PRICE', 'OLD-REVIEW']) {
    await page.goto('/orders/' + id)
    await expect(page.getByText('S1', { exact: true }).first()).toBeVisible()
    await expect(page.getByText('实际开单明细')).toHaveCount(0)
    if (id === 'NEW-ORDER') await expect(page.getByText('实际成交金额 · 89.65 USD')).toBeVisible()
    else await expect(page.getByText(/实际成交金额/)).toHaveCount(0)
  }
})

test('read-only ledger history and reconciliation', async ({ page }) => {
  const body = workflowMock.replace(
    'window.__directoryCalls =',
    `
 if(body.action==='balances')return {data:{rows:[{id:1,name:'示例客户 · 1账户',company:'EXAMPLE CERAMICS MCHJ',tax_number:'012345678',category:'A',currency:'UZS',balance:21,level:2,active:true}]}}
 if(body.action==='statement'&&body.mode==='receipts'&&body.customer===1&&body.start==='2026-09-01'&&body.end==='2026-09-30')return {data:{more:false,rows:[{customer:1,currency:'UZS',kind:'receipt',day:'2026-09-03',doc:'#5142',amount:3905000000},{customer:1,currency:'UZS',kind:'refund',day:'2026-09-05',doc:'#5143',amount:-1000000}]}}
 if(body.action==='statement'&&body.mode==='statements')return {data:{accounts:[],more:false,rows:[{customer:1,name:'Demo',doc:'DZ-TEST',day:'2026-09-30',kind:'statement',amount:1234567890.12,lines:{from:'2026-09-01',date:'2026-11-17',opening:106599890.12,received:3904000000,confirmed:2776032000,system:2776032000,rebate:0,difference:0,docs:Array.from({length:119},(_,i)=>({day:'2026-09-'+String(1+Math.floor(i/4)).padStart(2,'0'),doc:'XSCK-202609'+String(1+Math.floor(i/4)).padStart(2,'0')+'-'+String(i%4+1).padStart(3,'0'),amount:null,system:23328000+((i%7)-3)*3540000}))}}]}}
 if(['history','statement'].includes(body.action))return {data:{accounts:[],more:false,rows:[{customer:1,name:'Demo',doc:'XSCK-TEST',day:'2026-01-01',kind:'sale',lines:[{model:'TILE-199',boxes:1,sqm:2}]}]}}
 window.__directoryCalls =`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  for (const [path, title] of [
    ['/orders?tab=platform', '历史单据'],
    ['/finance/balances', '明细'],
  ] as const) {
    await page.goto(path)
    if (title === '历史单据') await (await toolbarAction(page, title, '.order-tools')).click()
    else await page.getByRole('button', { name: title }).first().click()
    await page.getByText('XSCK-TEST', { exact: true }).first().click()
    await expect(page.getByText('TILE-199')).toBeVisible()
  }
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '历史对账单' }).click()
  await dialog.getByText('DZ-TEST', { exact: true }).click()
  await expect(dialog.getByText(/2\s776\s032\s000.00 UZS/)).toHaveCount(3)
  await expect(dialog.getByText(/23\s328\s000.00/).first()).toBeVisible()
  expect(await dialog.locator('.dialog-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await expect(dialog.getByText('收款 · #5142')).toBeVisible()
  await expect(dialog.getByText('退款 · #5143')).toBeVisible()
  const download = page.waitForEvent('download', { timeout: 12000 })
  await dialog.getByRole('button', { name: '导出 PDF' }).click()
  const file = await download
  expect(file.suggestedFilename()).toContain('EXAMPLE-CERAMICS-MCHJ-DZ-TEST')
  const { PDFDocument } = await import('pdf-lib')
  const { readFile } = await import('node:fs/promises')
  const pdf = await PDFDocument.load(await readFile(await file.path()))
  expect(pdf.getPageCount()).toBe(5)
  expect(pdf.getTitle()).toContain('EXAMPLE CERAMICS MCHJ')
  await file.saveAs(test.info().outputPath('sample.pdf'))
  await dialog.screenshot({ path: test.info().outputPath('dialog.png') })
})

test('unknown dispatch phases do not expose translation keys', async ({ page }) => {
  const body = workflowMock.replace(
    "if (name === 'catalog_compact')",
    "if(name==='ledger_order_status')return {data:args.p_id==='NEW-ORDER'?{}:{phase:'future_phase'}}; if (name === 'catalog_compact')",
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  for (const id of ['NEW-ORDER', 'OLD-REVIEW']) {
    await page.goto('/orders/' + id)
    await expect(page.locator('main')).toContainText('状态暂不可用')
    await expect(page.locator('main')).not.toContainText('__MISSING')
  }
})
