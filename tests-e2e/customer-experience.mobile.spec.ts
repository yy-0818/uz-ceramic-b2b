import { expect, test } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const customer = uiSupabaseModule
  .replace("role: 'admin', is_super_admin: !window.__ordinaryAdmin", "role: 'customer', is_super_admin: false")
  .replace(
    'function from(table) {',
    `
 const product = {product_id:'tile',model:'M60S501',category:'60F',conversion_rate:1.44,total_boxes_level1:100,total_boxes_level2:0,colors:[{stock_level:1,color_code:'D1',boxes:100}]}
 records.v_products_with_colors = [product]
 records.child_orders = records.orders = [{id:'test1',order_no:'TP-101',account_id:parent.id,account:parent,sub_account:sub,sub_account_id:sub.id,status:'pending',parent_review:'approved',created_at:now, currency:'USD',items:[{id:'it1',product_id:'tile',product,stock_level:1,color_code:'D1',boxes:10,m2_total:14.4,m2_per_box:1.44,unit_price:5,line_total:72}]}]
 function from(table) {`,
  )
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: customer }),
  )
})
for (const locale of ['zh', 'ru', 'uz', 'en'])
  for (const theme of ['light', 'dark']) {
    test('order filters, timeline and empty checkout at 320px ' + locale + ' ' + theme, async ({ page }) => {
      await page.addInitScript(
        ({ locale, dark }) => {
          localStorage.setItem('app:locale', locale)
          localStorage.setItem('app:theme', dark ? 'dark' : 'light')
        },
        { locale, dark: theme === 'dark' },
      )
      const check = async (name: string) => {
        await expect(page.locator('main')).not.toContainText('__MISSING.')
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
        if (process.env.OC_DIR)
          await page.screenshot({
            path: process.env.OC_DIR + '/' + locale + '-' + theme + '-' + name + '.png',
            animations: 'disabled',
            scale: 'css',
          })
      }
      await page.goto('/orders?tab=platform')
      const row = page.locator('article.order-tile').first()
      await expect(row).toContainText('M60S501')
      await expect(page.locator('.app-header .chat-fab')).toBeVisible()
      await check('list')
      const toggle = page.locator('[aria-controls="order-stages"]')
      await toggle.click()
      await expect(page.locator('#order-stages button')).toHaveCount(6)
      await expect(page.locator('#order-stages button').last()).toBeVisible()
      const dates = page.locator('.filter-fields input[type=date]')
      await expect(dates).toHaveCount(2)
      for (const date of await dates.all()) {
        expect((await date.boundingBox())!.width).toBeGreaterThanOrEqual(110)
      }
      await check('filters')
      await expect(page.locator('#order-stages')).toBeInViewport()
      await expect(page.locator('main input[type=search]')).toBeVisible()
      expect((await page.locator('main input[type=search]').boundingBox())!.width).toBeGreaterThanOrEqual(100)
      await toggle.click()
      await row.locator('a[data-row-order]').click()
      await expect(page.locator('.order-timeline li')).toHaveCount(4)
      await expect(page.locator('.order-timeline li:first-child')).toHaveAttribute('aria-current', 'step')
      await expect(page.locator('.order-timeline li svg')).toHaveCount(1)
      await expect(page.locator('.app-header .chat-fab')).toBeVisible()
      await check('detail')
      await page.goto('/checkout')
      await expect(page.locator('.task-state')).toBeVisible()
      await expect(page.locator('.app-header .chat-fab')).toBeVisible()
      await check('checkout')
      await page.goto('/showroom')
      await expect(page.locator('.gallery .task-state')).toBeVisible()
      await expect(page.locator('.gallery .chat-fab')).toBeInViewport()
      await check('showroom')
    })
  }
test('catalog consultation prepares an editable model question without sending', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.goto('/catalog?model=M60S501&level=1&color=D1')
  await expect(page.locator('#catalog-specification')).toBeVisible()
  await page.locator('.chat-fab').click()
  const panel = page.locator('#global-chat-panel')
  await panel.locator('[data-ai-room]').click()
  const prompt = panel.locator('form input')
  await panel.locator('[data-model-questions] button').click()
  await expect(prompt).toHaveValue(/M60S501/)
  await expect(panel.locator('[data-turn]')).toHaveCount(0)
  await prompt.fill('draft')
  await expect(panel.locator('[data-model-questions]')).toHaveCount(0)
})
