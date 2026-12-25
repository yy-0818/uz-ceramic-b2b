import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
for (const [lang, label, repeat] of [
  ['ru', 'Без тона', 'Повторить заказ'],
  ['en', 'No shade', 'Buy again'],
  ['uz', 'Rang kodisiz', 'Qayta buyurtma'],
  ['zh', '无色号', '再次购买'],
] as const) {
  test('ERP no-shade display and cart key ' + lang, async ({ page, baseURL, isMobile }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'local mock only')
    await page.setViewportSize({ width: isMobile ? 320 : 1366, height: 800 })
    await page.addInitScript((l) => localStorage.setItem('app:locale', l), lang)
    const mock = uiSupabaseModule.replace("role: 'admin'", "role: 'customer'").replace(
      'function from(table) {',
      `
 records.v_products_with_colors=[{product_id:'one',model:'A12F004',category:'12F',conversion_rate:1.44,total_boxes_level1:20,total_boxes_level2:0,colors:[{stock_level:1,color_code:'无色号',boxes:20}]}]
 const line={id:'old',product_id:'one',product:records.v_products_with_colors[0],stock_level:1,color_code:'无色号',boxes:3,m2_total:4.32,unit_price:40,line_total:172.8,m2_per_box:1.44}
 records.orders=[{id:'tp3',order_no:'2026-12-22-001',account_id:parent.id,sub_account_id:sub.id,account:parent,status:'shipped',created_at:now,items:[line]}]
 function from(table) {`,
    )
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body: mock }),
    )
    await page.goto('/catalog?product=one')
    const form = page.locator('#catalog-specification')
    await expect(form).toContainText(label)
    if (lang !== 'zh') await expect(form).not.toContainText('无色号')
    await form.locator('button[type=submit]:visible').last().click()
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            JSON.parse(
              localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('cart:current:')) ?? '') || '[]',
            )[0]?.color_code,
        ),
      )
      .toBe('无色号')
    for (const path of ['/checkout', '/orders?tab=platform', '/orders/tp3/pay', '/orders/tp3']) {
      await page.goto(path)
      const body = page.locator('body')
      await expect(body).toContainText(path === '/checkout' ? label : '2026-12-22-001')
      if (path === '/orders/tp3') await expect(body).toContainText(label)
      await expect(body).not.toContainText('__MISSING.')
      if (lang !== 'zh') await expect(body).not.toContainText('无色号')
    }
    await page.getByRole('button', { name: repeat }).click()
    await expect(page.getByRole('dialog')).toContainText(label)
  })
}
