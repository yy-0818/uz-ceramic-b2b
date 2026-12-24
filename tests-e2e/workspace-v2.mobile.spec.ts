import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
const demo = uiSupabaseModule
  .replace(
    "if(name==='save_workspace')",
    "if(name==='rpc_notifications_unread_count')return {data:2,error:null}; if(name==='save_workspace')",
  )
  .replace("full_name: 'Admin User'", "full_name: '袁凯'")
  .replace("account_name: 'Tashkent Ceramics'", "account_name: '东方建材'")
  .replace(
    'function from(table) {',
    `
records.orders=Array.from({length:19},(_,i)=>({
id:'tp'+i,order_no:'2026-12-'+(i<2?'22':i<6?'23':'24')+'-'+String(i+1).padStart(3,'0'),
account_id:parent.id,account:{...parent,account_name:['东方建材','新城展厅','河畔陶瓷','中心门店'][i%4]},
sub_account:{...sub,account_name:['城北店','中心店','南区店'][i%3]},
status:i%5===1?'accounted':'pending',parent_review:admin.role==='customer'&&i<3?'pending':'approved',
age:[49,38,27,22,18,15,12,10,8,7,6,5,4,3,3,2,2,1,0][i],
created_at:new Date(Date.parse('2026-12-24T10:32:00+05:00')-[49,38,27,22,18,15,12,10,8,7,6,5,4,3,3,2,2,1,0][i]*3600000).toISOString(),
items:[{id:'x',product_id:'t1',boxes:120,stock_level:1,color_code:'D1',product:{model:'A60F001'}}]
}))
records.orders.reverse();records.child_orders=records.orders
function from(table) {`,
  )
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.addInitScript(() => {
    if (!localStorage.getItem('app:locale')) localStorage.setItem('app:locale', 'zh')
  })
})
for (const role of ['admin', 'clerk', 'customer', 'child']) {
  test('dashboard ' + role, async ({ page, isMobile }) => {
    await page.setViewportSize({ width: isMobile ? 390 : 1440, height: isMobile ? 844 : 960 })
    const body =
      role === 'admin'
        ? demo
        : role === 'clerk'
          ? demo
              .replace(
                '!window.__ordinaryAdmin',
                "false, is_clerk:true, staff_permissions:['products','inventory','catalog','prices','orders','checkout']",
              )
              .replace("full_name: '袁凯'", "full_name: '开单一组'")
          : demo
              .replace("role: 'admin', is_super_admin: !window.__ordinaryAdmin", "role:'customer',is_super_admin:false")
              .replace("full_name: '袁凯'", "full_name:'东方建材'")
              .replace('account_id: parent.id', role === 'child' ? 'account_id: sub.id' : 'account_id: parent.id')
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
    await page.goto('/workspace')
    const desk = page.locator('.desk')
    const queue = desk.locator('.queue').first()
    await expect(queue.locator('strong')).toHaveText(
      role === 'admin' ? '19' : role === 'customer' ? '3' : role === 'child' ? '19' : '15',
    )
    await expect(desk.locator('.recent a[href^="/orders/"]').first()).toBeVisible()
    if (role === 'clerk') await expect(desk.locator('a[href="/finance"],a[href="/admin/accounts"]')).toHaveCount(0)
    if (role === 'child') await expect(desk.locator('section.tasks')).toHaveCount(0)
    const shot = async (name: string) => {
      await page.screenshot({
        path: '/tmp/tp2-' + name + (isMobile ? '-phone' : '-desktop') + '.png',
        scale: 'css',
        animations: 'disabled',
      })
    }
    await shot(role)
    if (role === 'clerk') {
      await queue.getByRole('button', { name: /2026-12-22-001/ }).click()
      await expect(page.getByRole('dialog')).toContainText('A60F001')
      await page.waitForTimeout(350)
      await shot('clerk-detail')
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
    if (role !== 'admin') return
    await queue.getByRole('link', { name: '全部', exact: true }).click()
    await expect(page).toHaveURL(/view=tasks/)
    await expect(desk.getByText('2026-12-22-001')).toBeVisible()
    await shot('tasks')
    await desk.getByRole('combobox', { name: '客户', exact: true }).selectOption({ label: '东方建材' })
    await expect(desk.getByText('2026-12-22-002')).toHaveCount(0)
    await desk.getByRole('combobox', { name: '客户', exact: true }).selectOption('')
    await expect(desk.getByText('2026-12-22-002')).toBeVisible()
    await desk.getByText('2026-12-22-001').click()
    await expect(page.getByRole('dialog')).toContainText('A60F001')
    await page.waitForTimeout(350)
    await shot('detail')
    await page.keyboard.press('Escape')
    await desk.getByRole('button', { name: '下一页' }).click()
    await expect(desk.getByText('2026-12-24-019')).toBeVisible()
    await desk.getByRole('searchbox').fill('东方')
    await expect(desk.getByText('2026-12-22-001')).toBeVisible()
    await expect(desk.getByText('2026-12-22-002')).toHaveCount(0)
    await desk.getByRole('button', { name: '返回' }).click()
    await desk.getByRole('button', { name: '编辑', exact: true }).click()
    await desk.getByText('紧凑模式').click()
    await desk.getByRole('button', { name: '隐藏最近订单' }).click()
    await page.evaluate(() => window.scrollTo(0, 0))
    await shot('edit')
    await desk.getByRole('button', { name: '完成' }).click()
    await expect(desk.locator('section.recent')).toHaveCount(0)
    await page.reload()
    await expect(desk.locator('.queue')).toBeVisible()
    await expect(desk.locator('section.recent')).toHaveCount(0)
    await page.setViewportSize({ width: isMobile ? 1440 : 390, height: 860 })
    await expect(desk.locator('section.recent')).toBeVisible()
  })
}
test('layout conflict, empty legacy pins, queue failure and revoked permissions', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: demo }),
  )
  await page.addInitScript(() => {
    sessionStorage.setItem('mock-layout', JSON.stringify({ user_id: 'admin-1', layout_version: 1, pins: [] }))
    Reflect.set(window, '__queueFailed', true)
    Reflect.set(window, '__layoutConflict', true)
  })
  await page.goto('/workspace')
  const d = page.locator('.desk')
  await expect(d.locator('.queue [role=alert]')).toBeVisible()
  await expect(d.locator('.queue strong')).toHaveCount(0)
  await page.evaluate(() => Reflect.set(window, '__queueFailed', false))
  await d.locator('.queue').getByRole('button', { name: '刷新' }).click()
  await expect(d.locator('.queue strong')).toHaveText('19')
  await expect(d.locator('section.pins')).toHaveCount(0)
  await d.getByRole('button', { name: '编辑', exact: true }).click()
  await d.getByRole('button', { name: '隐藏待办', exact: true }).click()
  await d.getByRole('button', { name: '完成' }).click()
  await expect(d.getByRole('link', { name: /待办 · 19/ })).toBeVisible()
  await d.getByRole('button', { name: '使用云端' }).click()
  await expect(d.locator('.queue strong')).toHaveText('19')
  await d.getByText('2026-12-22-001').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.evaluate(() =>
    Reflect.get(window, '__accessChange')({ is_super_admin: false, staff_permissions: ['inventory'] }),
  )
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(d.locator('.queue,.recent,a[href^="/orders"]')).toHaveCount(0)
})
test('small screens and dark mode in all languages', async ({ page, isMobile }) => {
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: demo }),
  )
  await page.goto('/workspace')
  for (const [lang, width] of [
    ['ru', 320],
    ['uz', 360],
    ['en', 768],
    ['zh', 1024],
  ] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate((l) => {
      localStorage.setItem('app:theme', 'dark')
      localStorage.setItem('app:locale', l)
    }, lang)
    await page.reload()
    const d = page.locator('.desk')
    await expect(d.locator('.queue strong')).toHaveText('19')
    await expect(page.locator('html')).toHaveClass(/dark/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), lang).toBeTruthy()
    await expect(d.locator('.recent a[href^="/orders/"]').first()).toBeVisible()
    if (lang === 'ru' && isMobile) await page.screenshot({ path: '/tmp/tp2-dark-ru.png', scale: 'css' })
    await d.locator('h1').locator('../..').getByRole('button').last().click()
    await expect(d.locator('[data-block]').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), lang).toBeTruthy()
  }
})
