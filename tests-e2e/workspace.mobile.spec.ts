import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

test('workspace pins respect current staff permissions after reload', async ({ page, isMobile, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocks only')
  await page.setViewportSize({ width: isMobile ? 360 : 1366, height: 840 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const mock = uiSupabaseModule.replace(
    'function from(table) {',
    `
  records.orders=Array.from({length:6},(_,i)=>({id:'tp'+i,order_no:'2026-12-21-00'+i,account_id:parent.id,account:parent,status:'pending',created_at:now,items:[],ledger_progress:{status:'accounted',revision:1,doc:'S-00'+i,invoice:i?'signed':'invoicing'}}))
  function from(table) {`,
  )
  let restricted = false
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: restricted
        ? uiSupabaseModule.replace('!window.__ordinaryAdmin', "false, staff_permissions:['orders']")
        : mock,
    }),
  )
  await page.goto('/workspace')
  const desk = page.locator('.desk')
  await expect(desk.locator('a[href="/catalog"]')).toBeVisible()
  await desk.getByRole('button', { name: '编辑' }).click()
  await desk.getByRole('button', { name: '商品', exact: true }).click()
  await desk.getByRole('button', { name: '完成' }).click()
  await page.reload()
  await expect(desk.locator('section').first().locator('a[href="/catalog"]')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await expect(desk.locator('.recent a[href^="/orders/"]')).toHaveCount(5)
  await expect(desk.locator('a[href="/orders/tp0"]')).toContainText('已开票')
  await expect(desk.locator('a[href="/orders/tp1"]')).toContainText('已记账')
  await desk.getByRole('button', { name: '编辑' }).click()
  await desk.getByRole('button', { name: '恢复默认' }).click()
  await desk.getByRole('button', { name: '取消' }).click()
  await expect(desk.locator('section').first().locator('a[href="/catalog"]')).toBeVisible()
  await desk.getByRole('button', { name: '编辑' }).click()
  await desk.getByRole('button', { name: '恢复默认' }).click()
  await desk.getByRole('button', { name: '完成' }).click()
  await expect(desk.locator('section').first().locator('a[href="/catalog"]')).toHaveCount(0)
  await expect(desk.locator('a[href="/orders/tp0"]')).toBeVisible()
  await page.screenshot({
    animations: 'disabled',
    path: '/tmp/desk-' + page.viewportSize()!.width + '.png',
    scale: 'css',
  })
  restricted = true
  await page.reload()
  await expect(desk.locator('a[href="/orders"]').first()).toBeVisible()
  await expect(desk.locator('a[href="/catalog"]')).toHaveCount(0)
})

for (const role of ['customer', 'fin_customer']) {
  test('workspace defaults for ' + role, async ({ page, baseURL }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocks only')
    const body = uiSupabaseModule.replace(
      "role: 'admin', is_super_admin: !window.__ordinaryAdmin",
      "role: '" + role + "', is_super_admin: false",
    )
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
    await page.goto('/workspace')
    const desk = page.locator('.desk')
    await expect(desk.locator('a').first()).toHaveAttribute(
      'href',
      role === 'customer' ? '/catalog' : '/finance/balances',
    )
    await expect(desk.locator('a[href^="/admin"]')).toHaveCount(0)
  })
}

test('workspace hides recent orders without order access', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocks only')
  const body = uiSupabaseModule.replace('!window.__ordinaryAdmin', "false, staff_permissions:['catalog']")
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
  await page.goto('/workspace')
  await expect(page.locator('.desk a[href="/catalog"]')).toBeVisible()
  await expect(page.locator('.desk .recent,.desk a[href^="/orders"]')).toHaveCount(0)
})

for (const admin of [true, false]) {
  test('workspace task and purchase scope ' + (admin ? 'admin' : 'customer'), async ({ page, baseURL, isMobile }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocks only')
    await page.setViewportSize({ width: isMobile ? 360 : 1366, height: 844 })
    await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
    const mock = uiSupabaseModule.replace(
      'function from(table) {',
      `
 let stockReads=0
 records.v_products_with_colors=[{product_id:'tile1',model:'A12F004',category:'12F',total_boxes_level1:12,total_boxes_level2:4,colors:[]}]
 records.orders=['pending','pending','shipped','shipped','cancelled','accounted'].map((status,i)=>({id:'tp'+i,order_no:'2026-12-21-00'+i,account_id:parent.id,account:parent,status,parent_review:i===0?'pending':'approved',created_at:i===3?'2026-11-12':now,items:[{product_id:'tile1',boxes:10,m2_total:14.4,product:{model:'A12F004'}}]}))
 function from(table) {
 if(table==='v_products_with_colors'){
 stockReads++
 if(stockReads===2) records[table]=[{...records[table][0],total_boxes_level1:0,total_boxes_level2:0}]
 if(stockReads===3) records[table]=[]
 }`,
    )
    const body = admin
      ? mock
      : mock.replace(
          "role: 'admin', is_super_admin: !window.__ordinaryAdmin",
          "role: 'customer', is_super_admin: false",
        )
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
    await page.goto('/workspace')
    const desk = page.locator('.recent')
    await desk.getByRole('button', { name: /待办/ }).click()
    await expect(desk.locator('a[href^="/orders/"]')).toHaveCount(admin ? 2 : 1)
    await expect(desk.locator('a[href="/orders/tp0"]')).toHaveCount(admin ? 0 : 1)
    await expect(desk.locator('a[href="/warehouse"]')).toHaveCount(admin ? 1 : 0)
    if (admin) await expect(desk.getByText('采购分析')).toHaveCount(0)
    else {
      await desk.getByText('采购分析').click()
      await expect(desk.locator('.purchases')).toContainText('28.80')
      await expect(desk.locator('.purchases')).toContainText('2 笔')
      await expect(desk.getByRole('link', { name: /型号总库存 16 箱/ })).toHaveAttribute(
        'href',
        '/catalog?product=tile1',
      )
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
    await page.screenshot({
      animations: 'disabled',
      path: '/tmp/insights-' + admin + '-' + page.viewportSize()!.width + '.png',
      scale: 'css',
    })
    if (!admin) {
      const purchases = desk.locator('.purchases')
      const refresh = purchases.getByRole('button', { name: '刷新' })
      await refresh.click()
      await expect(purchases.getByText('无货', { exact: true })).toBeVisible()
      await expect(purchases.getByRole('link')).toHaveCount(0)
      await refresh.click()
      await expect(purchases.getByText('库存暂不可用')).toBeVisible()
      await expect(purchases.getByRole('link')).toHaveCount(0)
    }
  })
}
