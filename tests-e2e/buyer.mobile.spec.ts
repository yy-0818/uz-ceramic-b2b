import { pullPage } from './support/pagePull'
import { expect, test } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const customer = uiSupabaseModule
  .replace("role: 'admin', is_super_admin: !window.__ordinaryAdmin", "role: 'customer', is_super_admin: false")
  .replace(
    'function from(table) {',
    `
    const product = { product_id:'one', model:'A60F101', category:'60F', conversion_rate:1.44,
      total_boxes_level1:220,total_boxes_level2:0,colors:[{stock_level:1,color_code:'D1',boxes:180},{stock_level:1,color_code:'D2',boxes:40}] }
    records.v_products_with_colors = [product]
    const line = {id:'line',product_id:'one',product,stock_level:1,color_code:'D1',boxes:10,m2_total:14.4,m2_per_box:1.44,
      unit_price:5,line_total:72,price_snapshot:{sales_rate:{per_usd:12000,eff_date:'2026-12-01'}}}
    records.child_orders = records.orders = [{id:'original',order_no:'TP-101',account_id:parent.id,sub_account_id:sub.id,
      account:parent,sub_account:sub,truck_no:'ABC123',status:'pending',parent_review:'pending',created_at:now,currency:'USD',items:[line]}]
    function from(table) {
      if(table === 'orders' && sessionStorage.getItem('receiptUpdate')) Object.assign(records.orders[0],JSON.parse(sessionStorage.getItem('receiptUpdate')))`,
  )
  .replace(
    'window.__directoryCalls =',
    `
    if (body.action === 'quote') return {data:{quote:{currency:'USD',price_basis:'m2',items:[{...line,...body.items[0]}]}}}
    if (body.action === 'create-order') return {error:{message:'DUPLICATE_ORDER:00000000-0000-4000-8000-000000000123:TP-101'}}
    window.__directoryCalls =`,
  )

test.beforeEach(async ({ page, baseURL, isMobile }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: isMobile ? 320 : 1366, height: 800 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(
    (url) => url.pathname === '/src/lib/supabase.ts',
    (route) => route.fulfill({ contentType: 'application/javascript', body: customer }),
  )
})

test('area request fills the specific shade, checks out and can cancel a duplicate submission', async ({ page }) => {
  await page.goto('/catalog?hub=area')
  const finder = page.locator('.finder')
  await finder.getByPlaceholder('180').fill('180')
  await finder.getByText('查找', { exact: true }).click()
  await finder.locator('#finder-one .tile').click()
  const form = page.locator('#catalog-specification')
  await expect(form).toContainText('189.00 ㎡')
  await expect(form.locator('.box-stepper').first().getByLabel('D1 箱')).toBeVisible()
  await form.getByRole('button', { name: /填入建议箱数.*132/ }).click()
  await form.getByRole('button', { name: '增加一箱 · D2' }).click()
  await expect(form.getByLabel('D2 箱')).toHaveValue('1')
  await expect(form).not.toContainText('铺贴时可能有色差')
  await form.getByRole('button', { name: '减少一箱 · D2' }).click()
  await expect(form.getByLabel('D1 箱')).toHaveValue('132')
  await expect(form.getByLabel('D2 箱')).toHaveValue('')
  await form.getByRole('button', { name: /加入并结算/ }).click()
  await expect(page).toHaveURL(/checkout$/)
  await expect(page.locator('main')).toContainText('190.08 ㎡')
  await page
    .getByRole('button', { name: /Main showroom/ })
    .first()
    .click()
  await page.getByRole('button', { name: /填写车牌号/ }).click()
  await expect(page.locator('#truck-no')).toBeFocused()
  await page.locator('#truck-no').fill('ABC123')
  const optional = page.locator('details:has(#remark)')
  await expect(optional.locator('#remark')).toBeHidden()
  await optional.locator('summary').click()
  await optional.locator('#remark').fill('test')
  await optional.locator('summary').click()
  await optional.locator('summary').click()
  await expect(optional.locator('#remark')).toHaveValue('test')
  await page.getByRole('button', { name: '提交订单', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.getByText(/已取消本次提交/)).toBeVisible()
  await expect(page.getByRole('link', { name: /查看订单.*TP-101/ })).toHaveAttribute(
    'href',
    '/orders/00000000-0000-4000-8000-000000000123',
  )
  await expect(page.getByText(/未能确认结果/)).toHaveCount(0)
})

test('quick order can continue adding or check out the full cart without submitting it', async ({ page }) => {
  await page.goto('/catalog')
  await page.getByRole('searchbox').fill('A60F101')
  await page.getByRole('button', { name: '快速采购' }).click()
  const row = page.locator('.quick-model').first()
  await row.click()
  const form = page.locator('#catalog-specification')
  const checkout = form.getByRole('button', { name: /加入并结算/ })
  await expect(checkout).toBeDisabled()
  await form.getByLabel('D1 箱').fill('10')
  await form.getByRole('button', { name: /加入购物车/ }).click()
  await expect(form).toHaveCount(0)
  await row.click()
  await form.getByLabel('D2 箱').fill('41')
  await expect(checkout).toBeDisabled()
  await form.getByLabel('D2 箱').fill('5')
  await expect(checkout).toContainText('合计 15 箱')
  await checkout.click()
  await expect(page).toHaveURL(/checkout$/)
  await expect(page.locator('main')).toContainText('21.60 ㎡')
  await expect(page.getByRole('button', { name: '提交订单', exact: true })).toBeVisible()
})

test('shortage keeps the requested boxes and never mixes other shades without consent', async ({ page }) => {
  await page.goto('/catalog?hub=find&product=one&level=1&color=D2&need=45')
  const form = page.locator('#catalog-specification')
  await expect(form.getByRole('alert')).toContainText('还缺 5 箱')
  await expect(form.getByRole('button', { name: /填入建议箱数/ })).toHaveCount(0)
  await page.goto('/catalog?hub=find&product=one&level=1&need=210')
  await form.getByRole('button', { name: /填入建议箱数/ }).click()
  await expect(form.getByLabel('D1 箱')).toHaveValue('180')
  await expect(form.getByLabel('D2 箱')).toHaveValue('30')
  await form.getByRole('button', { name: /加入购物车/ }).click()
  await page.locator('main header').getByRole('button', { name: '购物车' }).click()
  const cart = page.getByRole('dialog', { name: '购物车' })
  const qty = cart.getByRole('listitem').filter({ hasText: 'D2' }).getByRole('spinbutton')
  await qty.fill('45')
  await qty.blur()
  await expect(qty).toHaveValue('45')
  await expect(cart.getByRole('alert')).toContainText('还缺 5 箱')
  await cart.getByRole('button', { name: '保留需求并返回' }).click()
  await page.locator('main header').getByRole('button', { name: '购物车' }).click()
  await expect(qty).toHaveValue('45')
  await qty.clear()
  await qty.blur()
  await expect(qty).toHaveValue('45')
  await cart.getByRole('button', { name: '改为 40 箱' }).click()
  await expect(qty).toHaveValue('40')
  await expect(cart.getByRole('alert')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
