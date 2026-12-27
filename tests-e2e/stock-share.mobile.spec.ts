import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

for (const role of ['admin', 'customer', 'fin_customer']) {
  test(role + ' daily receipts and mobile layout', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
    const mock = uiSupabaseModule.replace("role: 'admin'", `role: '${role}'`).replace(
      'window.__directoryCalls =',
      `
 if(body.action==='stock-share'){
 if(admin.role==='admin' && body.day==='2025-01-02') return {data:{day:body.day,sheets:[{receiptOnly:true,items:[{model:'次品',color:'0',level:3,boxes:392}]}]},error:null}
 const items=[{model:'A12F005',color:'D1',level:1,boxes:100}]
 const sheets=admin.role==='admin'?[{no:1,name:'West',grps:[{g:'Group',lv:'2级'}],parents:['W'],items,count:1,second:100}]:[{items}]
 return {data:{day:body.day,sheets:body.day==='2025-01-01'?[]:sheets},error:null}
 }
 window.__directoryCalls =`,
    )
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({ contentType: 'application/javascript', body: mock }),
    )
    if (role === 'admin') {
      await page.goto('/admin/assign')
      await expect(page.getByText('2级', { exact: true })).toBeVisible()
      await page.getByText('额外自定义分配').click()
      await expect(page.getByText('库存白名单分配')).toBeVisible()
      await page.locator('main a[href="/receipts"]').click()
    } else await page.goto('/receipts')
    await expect(page.locator('main tbody')).toContainText('A12F005')
    await expect(page.locator('main tbody')).toContainText('D1')
    if (role !== 'admin') await expect(page.locator('main')).not.toContainText('West')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await page.goto('/receipts?day=2025-01-02')
    if (role === 'admin') {
      await expect(page.getByText('3 级入库 · 仅管理员可见')).toBeVisible()
      await expect(page.locator('main tbody')).toContainText('次品')
      await expect(page.locator('main tbody a')).toHaveCount(0)
    }
    const picker = page.getByRole('button', { name: '选择日期' })
    const darkSurface = async (selector: string | typeof picker) => {
      const surface = typeof selector === 'string' ? page.locator(selector).first() : selector
      await expect(surface).toBeVisible()
      await expect
        .poll(() =>
          surface.evaluate((el) => {
            const rgb =
              getComputedStyle(el)
                .backgroundColor.match(/[\d.]+/g)
                ?.map(Number) ?? []
            return (rgb[3] ?? 1) > 0 && (Math.max(...rgb.slice(0, 3)) < 100 || rgb[3] <= 0.15)
          }),
        )
        .toBe(true)
    }
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await darkSurface('main .surface-card > p')
    await darkSurface(page.locator('main .surface-card [aria-live="polite"]').filter({ hasText: '箱' }))
    await darkSurface('main .receipt thead')
    await darkSurface('main .receipt tfoot')
    await darkSurface(picker)
    await picker.click()
    await expect(page.getByRole('dialog')).toBeInViewport({ ratio: 1 })
    await darkSurface('[role="dialog"]')
    await page.getByRole('dialog').getByText('1', { exact: true }).first().click()
    await expect(page.getByText('当天暂无匹配的入库')).toBeVisible()
    await page.setViewportSize({ width: 1440, height: 900 })
    await darkSurface(picker)
    const hint = page.locator('main .surface-card > p').first()
    await darkSurface(hint)
    const darkBackground = await hint.evaluate((el) => getComputedStyle(el).backgroundColor)
    await page.evaluate(() => document.documentElement.classList.remove('dark'))
    await expect(hint).not.toHaveCSS('background-color', darkBackground)
  })
}

test('filters complete receipts and opens the matching catalog specification', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const mock = uiSupabaseModule
    .replace('if (window.__catalogGuest) records.v_products_with_colors', 'records.v_products_with_colors')
    .replace(
      "model: 'GUEST-001'",
      `model:'A12F005',conversion_rate:1.44,total_boxes_level1:100,total_boxes_level2:0,
      colors:['C2','D1'].map(color_code=>({stock_level:1,color_code,boxes:50}))`,
    )
    .replace(
      'window.__directoryCalls =',
      `
      if(body.action==='stock-share') {
        const first={model:'A12F005',color:'D1',level:1,boxes:100}
        const second={...first,model:'B001',boxes:20}
        return {data:{day:body.day,sheets:[{no:1,name:'W',items:[first,second]},{no:2,name:'I',items:[second]}]},error:null}
      }
      window.__directoryCalls =`,
    )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/receipts?day=2025-01-02')
  await page.getByRole('button', { name: '前一天' }).click()
  await expect(page.getByLabel('选择日期')).toHaveText('2025/01/01')
  await page.getByRole('button', { name: '展开全部' }).click()
  await expect(page.locator('main table')).toHaveCount(2)
  await page.getByRole('button', { name: '折叠全部' }).click()
  await page.getByRole('searchbox').fill('a12')
  await expect(page.locator('main')).toContainText('140 箱')
  await expect(page.locator('main tfoot')).toHaveText('合计120')
  await page.getByRole('link', { name: 'A12F005' }).click()
  await expect(page).toHaveURL(/product=product-1/)
  const form = page.locator('#catalog-specification')
  await expect(form.getByRole('combobox', { name: '等级' })).toContainText('L1')
  const linked = form.locator('[aria-current="true"]')
  await expect(linked.getByLabel('D1 箱', { exact: true })).toBeVisible()
  await expect(form.getByLabel('C2 箱', { exact: true })).toBeVisible()
  await form.getByRole('button', { name: '单色号下单' }).click()
  await expect(form.getByRole('combobox', { name: '色号' })).toHaveText(/^D1\s*50 箱$/)
})

test('customer receives a live receipt and the bell stops after reading it', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const mock = uiSupabaseModule
    .replace("role: 'admin'", "role: 'customer'")
    .replace(
      'const channel =',
      `const notices=[]
    const channel =`,
    )
    .replace(
      'if (topic ===',
      `if (_filter.table==='notifications' && _filter.event==='INSERT') window.receiveReceipt=()=>{
      const item={id:'r1',kind:'stock_receipt',read_at:null,created_at:now,payload:{day:'2025-03-10'},link:'/receipts?day=2025-03-10'}
      notices.push(item); callback({new:item})
    }
    if (topic ===`,
    )
    .replace(
      "if (name === 'set_staff_role')",
      `if(name==='rpc_notifications_list')return {data:notices.slice(),error:null}
    if(name==='rpc_notifications_unread_count')return {data:notices.filter(n=>!n.read_at).length,error:null}
    if(name==='rpc_notifications_mark_read'){notices.find(n=>n.id===args.p_id).read_at=now;return {error:null}}
    if (name === 'set_staff_role')`,
    )
    .replace(
      'window.__directoryCalls =',
      "if(body.action==='stock-share') return {data:{day:body.day,sheets:[]},error:null}; window.__directoryCalls =",
    )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/receipts')
  await expect(page.getByRole('button', { name: '选择日期' })).toBeVisible()
  const bell = page.locator('header button[title="通知"]')
  await page.evaluate(() => Reflect.get(window, 'receiveReceipt')())
  await expect(bell).toHaveText('1')
  await expect(bell.locator('svg')).not.toHaveCSS('animation-name', 'none')
  await bell.click()
  await expect(page.locator('.notification-panel')).toBeInViewport({ ratio: 1 })
  await page.getByText('入库提醒', { exact: true }).click()
  await expect(page.getByRole('button', { name: '选择日期' })).toHaveText('2025/03/10')
  await expect(bell.locator('svg')).toHaveCSS('animation-name', 'none')
  await expect(bell).toHaveText('')
})
