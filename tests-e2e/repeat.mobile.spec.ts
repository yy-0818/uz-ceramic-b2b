import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
test.beforeEach(async ({ page, baseURL, isMobile }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'local mock only')
  await page.setViewportSize({ width: isMobile ? 320 : 1366, height: 800 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const mock = uiSupabaseModule.replace("role: 'admin'", "role: 'customer'").replace(
    'function from(table) {',
    `
 const tile={product_id:'one',model:'A12F004',category:'12F',conversion_rate:1.44,conversion_rate_level2:1.2,total_boxes_level1:32,total_boxes_level2:5,colors:[{stock_level:1,color_code:'D1',boxes:20},{stock_level:2,color_code:'D2',boxes:5},{stock_level:1,color_code:'D3',boxes:12}]}
 records.v_products_with_colors=[tile]
 const line={id:'old',product_id:'one',product:tile,stock_level:2,color_code:'D2',boxes:3,m2_total:3,unit_price:40,line_total:120,m2_per_box:1}
 records.orders=[{id:'tp3',order_no:'TP3',account_id:parent.id,sub_account_id:sub.id,account:parent,status:'shipped',created_at:now,items:[line,{...line,id:'old2',color_code:'D9'}]}]
 function from(table) {
 if(table==='v_products_with_colors' && window.reduceStock)tile.colors[1].boxes=2
 `,
  )
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
})
test('repeat preview skips unavailable shades and uses current conversion rate', async ({ page }) => {
  await page.goto('/orders/tp3')
  await expect(page.getByText('时间线', { exact: true })).toHaveCount(0)
  await page.locator('main header').getByRole('button', { name: '再次下单' }).click()
  const d = page.getByRole('dialog')
  await expect(d).toContainText('跳过此项')
  await expect(d).toContainText('3.60 ㎡')
  await page.screenshot({
    animations: 'disabled',
    path: '/tmp/repeat-' + page.viewportSize()!.width + '.png',
    scale: 'css',
  })
  await d.getByRole('button', { name: /加入 1\/2/ }).click()
  await expect(page).toHaveURL(/checkout/)
  expect(
    await page.evaluate(() =>
      JSON.parse(
        localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('cart:current:')) ?? 'cart:current')!,
      ),
    ),
  ).toEqual([{ product_id: 'one', model: 'A12F004', stock_level: 2, color_code: 'D2', boxes: 3, conversion_rate: 1.2 }])
})
test('repeat with stock change requires review without cart edits', async ({ page }) => {
  await page.goto('/orders/tp3')
  await expect(page.getByText('时间线', { exact: true })).toHaveCount(0)
  await page.locator('main header').getByRole('button', { name: '再次下单' }).click()
  await expect(page.getByText('跳过此项', { exact: false })).toBeVisible()
  await page.evaluate(() => Reflect.set(window, 'reduceStock', true))
  await page.getByRole('button', { name: /加入 1\/2/ }).click()
  await expect(page.getByRole('dialog')).toContainText('库存或购物车已变动')
  expect(
    await page.evaluate(() =>
      JSON.parse(
        localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('cart:current:')) ?? 'cart:current') ||
          '[]',
      ),
    ),
  ).toEqual([])
})
test('exact keyboard order, dropdown options and rounded area', async ({ page }) => {
  await page.goto('/catalog')
  const input = page.getByRole('searchbox')
  await input.fill('A12F004')
  await page.getByRole('button', { name: '快速采购' }).click()
  await input.press('Enter')
  await page.getByRole('combobox', { name: '等级' }).click()
  await page.getByRole('option', { name: /^L2/ }).click()
  await expect(page.locator('#catalog-specification')).toContainText('D2')
  await page.getByRole('button', { name: '目标铺贴面积' }).click()
  await page.locator('#target-area').fill('7')
  await expect(page.getByText(/还缺/)).toContainText('1 箱')
  await page.locator('#target-area').fill('4,9')
  await expect(page.getByText(/超出需求/)).toContainText('1.10')
  await page.getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.locator('#catalog-quantity')).toHaveValue('5')
  await page.screenshot({ path: '/tmp/options-' + page.viewportSize()!.width + '.png', scale: 'css' })
  await page.getByRole('button', { name: /加入购物车.*5 箱/ }).click()
  const row = page.locator('.quick-model')
  const receipt = page.locator('.cart-receipt')
  await expect(receipt).toContainText('本次新增 +5 箱')
  await expect(row).toContainText('已在购物车 5 箱')
  await expect(page.locator('.cart-count')).toContainText('5 箱')
  await expect(receipt).toHaveCount(0, { timeout: 10_000 })
  await expect(row).toContainText('已在购物车 5 箱')
})
test('dropdown shade selection respects grade and ignores former flat layout', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('catalog:flat-options', 'true'))
  await page.goto('/catalog?product=one')
  const form = page.locator('#catalog-specification')
  await expect(form.getByText('平铺选择')).toHaveCount(0)
  await form.getByRole('button', { name: '单色号下单' }).click()
  const colors = form.getByRole('combobox', { name: '色号' })
  await colors.click()
  await page.getByRole('option', { name: /D1/ }).click()
  await expect(form).toContainText('当前可订 20 箱')
  await colors.click()
  await expect(page.getByRole('option', { name: /D2/ })).toHaveCount(0)
  await page.getByRole('option', { name: /D3/ }).click()
  await expect(form).toContainText('当前可订 12 箱')
  await expect(form.getByRole('button', { name: /D2/ })).toHaveCount(0)
  await form.getByRole('button', { name: /加入购物车/ }).click()
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(
            localStorage.getItem(
              Object.keys(localStorage).find((k) => k.startsWith('cart:current:')) ?? 'cart:current',
            ) || '[]',
          )[0]?.color_code,
      ),
    )
    .toBe('D3')
  await page.reload()
  await expect(form.getByRole('combobox', { name: '等级' })).toBeVisible()
})
