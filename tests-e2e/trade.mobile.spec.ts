import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocks only')
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
})
test('ledger sales document is its own milestone on narrow and wide order pages', async ({ page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 320 : 1366, height: 850 })
  const mock = uiSupabaseModule.replace(
    'function from(table) {',
    `
 records.orders=[{id:'tp1',order_no:'TP1',account_id:parent.id,account:parent,status:'pending',created_at:now,items:[],ledger_progress:{status:'pending',revision:1,doc:'S-005'}}]
 function from(table) {`,
  )
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/orders?tab=platform')
  await expect(
    page
      .getByText(/已开票/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible()
  await page.goto('/orders/tp1')
  const steps = page.locator('ol').filter({ hasText: 'S-005' })
  await expect(steps.locator('strong')).toHaveText([/提交/, '已开票', '已发货', '已记账'])
  await expect(steps.locator('li').nth(1)).toHaveClass(/text-primary/)
  await expect(steps.locator('li').nth(3)).toHaveClass(/text-muted/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
})
for (const review of [true, false]) {
  test('child submission preview review=' + review, async ({ page }) => {
    const mock = uiSupabaseModule
      .replace(
        'function from(table) {',
        `
      records.v_products_with_colors=[{product_id:'tile-01',model:'A12F004',category:'12F',conversion_rate:1.44,total_boxes_level1:20,total_boxes_level2:0,colors:[{color_code:'D1',stock_level:1,boxes:20}]}]
      records.child_orderable_inventory=records.v_products_with_colors
      function from(table) {`,
      )
      .replace(
        "account_id: parent.id, full_name: 'Admin User', role: 'admin'",
        "account_id: sub.id, full_name: 'Child', role: 'customer'",
      )
      .replace(
        'window.__directoryCalls =',
        `if(body.action==='order-review')return {data:{review:${review}}};window.__directoryCalls =`,
      )
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body: mock }),
    )
    await page.goto('/catalog?product=tile-01')
    await page.locator('#catalog-specification').getByRole('button', { name: '加入购物车' }).click({ timeout: 6000 })
    await page.goto('/checkout')
    await expect(page.getByRole('button', { name: review ? '提交审核' : '提交订单', exact: true })).toBeVisible()
  })
}
test('Didox signature counts as accounting even if the ledger reports shipped', async ({ page }) => {
  const mock = uiSupabaseModule.replace(
    'function from(table) {',
    `
 records.orders=[{id:'tp2',order_no:'TP2',account_id:parent.id,account:parent,status:'pending',created_at:now,items:[],ledger_progress:{status:'shipped',revision:1,doc:'S-006',invoice:'signed',accounted_at:now,shipped_at:now}}]
 function from(table) {`,
  )
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/orders?tab=platform')
  await expect(page.locator('[data-order-status="accounted"]:visible').first()).toHaveText('已记账')
  await expect(page.locator('main')).not.toContainText(/S-006|Didox/)
  await page.getByRole('button', { name: '已记账', exact: true }).click()
  await expect(page.getByText('TP2', { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await page.getByRole('button', { name: '已发货', exact: true }).click()
  await expect(page.locator('[data-order-status="accounted"]')).toHaveCount(0)
  await page.getByRole('button', { name: '已记账', exact: true }).click()
  await page.getByText('TP2', { exact: true }).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/orders\/tp2$/)
  const steps = page.locator('ol').filter({ hasText: 'S-006' })
  await expect(steps.locator('li.text-primary')).toHaveCount(4)
  const accounting = steps.locator('li').last()
  await expect(accounting.locator('strong')).toHaveText('已记账')
  await expect(accounting.getByText('Didox 已签署', { exact: true })).toBeVisible()
  await expect(page.locator('main header').first()).not.toContainText('Didox')
})
