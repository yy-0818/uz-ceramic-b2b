import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
for (const [index, role] of ['admin', 'customer', 'child', 'clerk', 'warehouse', 'finance'].entries()) {
  test('order center ' + role, async ({ page, baseURL, isMobile }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    const width = isMobile ? 390 : 1440
    await page.setViewportSize({ width, height: isMobile ? 844 : 920 })
    const lang = process.env.OC_LANG || 'zh'
    await page.addInitScript(
      ({ lang, dark }) => {
        localStorage.setItem('app:locale', lang)
        localStorage.setItem('app:theme', dark ? 'dark' : 'light')
      },
      { lang, dark: index === 2 || index === 5 },
    )
    const profile =
      role === 'child' || role === 'customer'
        ? "role:'customer',is_super_admin:false"
        : role === 'admin'
          ? "role:'admin',is_super_admin:true"
          : `role:'admin',is_super_admin:false,is_clerk:${role === 'clerk'},staff_permissions:['orders','catalog','checkout','${role}']`
    const body = uiSupabaseModule
      .replace("role: 'admin', is_super_admin: !window.__ordinaryAdmin", profile)
      .replace(
        'account_id: parent.id, full_name',
        role === 'child' ? 'account_id: sub.id, full_name' : 'account_id: parent.id, full_name',
      )
      .replace("full_name: 'Admin User'", "full_name: 'Demo'")
      .replace(
        'function from(table) {',
        `
records.orders=Array.from({length:9},(_,i)=>({id:'ord'+i,order_no:'2026-12-24-00'+(9-i),account_id:parent.id,sub_account_id:sub.id,account:parent,sub_account:sub,
parent_review:i===0?'pending':'approved',status:i%3===2?'accounted':'pending',currency:'USD',created_at:new Date(Date.parse('2026-12-24T08:00:00Z')-i*600000).toISOString(),
ledger_progress:i===3?{status:'shipped',revision:2,doc:'XSCK-018',invoice:'signed',shipped_at:now}:null,
items:[{id:'item'+i,product_id:'p1',boxes:25+i,stock_level:1,color_code:'D19',m2_per_box:1.44,m2_total:(25+i)*1.44,product:{model:'A60F00'+i,category:'600×600'},unit_price:5,line_total:(25+i)*7.2}]}))
records.child_orders=records.orders
function from(table) {`,
      )
      .replace(
        "if (name === 'catalog_compact')",
        `
if(name==='ledger_order_status'){
const tracking=records.orders.find(o=>o.id===args.p_id)?.ledger_progress
return {data:tracking?{phase:'converted',tracking,revision:tracking.revision,visible:true}:{phase:'unqueued',can_cancel:false},error:null}
}
if (name === 'catalog_compact')`,
      )
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
    const id = ({ customer: 0, child: 0, warehouse: 2, finance: 3, clerk: 1, admin: 1 } as Record<string, number>)[
      role
    ]!
    await page.goto(role === 'admin' || role === 'child' ? '/orders?tab=platform' : '/orders/ord' + id)
    const main = page.locator('main')
    await expect(main).toContainText('2026-12-24-00')
    if (role === 'warehouse') await main.locator('button[aria-expanded]').last().click()
    if (role === 'finance') await main.locator('button[aria-expanded]').first().click()
    if (role === 'warehouse') await expect(main).not.toContainText('38.87999')
    if (role === 'child') await expect(main).not.toContainText('USD')
    if (role === 'clerk') await expect(main.getByRole('button', { name: '记账', exact: true })).toHaveCount(0)
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if (process.env.OC_DIR)
      await page.screenshot({
        path: process.env.OC_DIR + '/' + role + '-' + width + '.png',
        scale: 'css',
        animations: 'disabled',
      })
    if (role === 'warehouse' || role === 'finance') {
      const toggle = main.locator('button[aria-expanded=true]').first()
      await expect(toggle).toBeVisible()
      await toggle.press('Escape')
      await expect(main.locator('button[aria-expanded=true]')).toHaveCount(0)
    }
    if (role === 'customer' && lang === 'zh') {
      await page.goto('/orders?tab=platform')
      await main.getByRole('button', { name: /待主账号审批/ }).click()
      await main.getByRole('button', { name: /逐单审批/ }).click()
      await expect(page.getByRole('dialog')).toContainText('A60F000')
    }
    if (role === 'admin') {
      await main.locator('input[type=search]').first().fill('A60F006')
      await expect(main).toContainText('2026-12-24-003')
      await expect(main).not.toContainText('2026-12-24-009')
      await main.locator('summary').first().click()
      const summary = main.locator('summary').first()
      await summary.press('Escape')
      await expect(main.locator('details[open]')).toHaveCount(0)
      await summary.click()
      const result = page.waitForEvent('download')
      await main.locator('details button').last().click()
      expect((await result).suggestedFilename()).toBe('orders.csv')
      await summary.click()
      if (!isMobile) {
        await main.getByRole('row').filter({ hasText: '2026-12-24-003' }).locator('td').first().click()
        await expect(page).toHaveURL(/orders\/ord6$/)
      }
    }
  })
}
