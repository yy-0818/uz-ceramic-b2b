import { pullWorkspace } from './support/workspacePull'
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
  if (isMobile) await desk.getByRole('button', { name: '全部功能' }).click()
  await expect(desk.locator('a[href="/catalog"]')).toBeVisible()
  await desk.getByRole('button', { name: '编辑' }).click()
  await desk.locator('section').getByRole('button', { name: '商品', exact: true }).click()
  await desk.getByRole('button', { name: '完成' }).click()
  await page.reload()
  await desk.locator('.pins').getByRole('button', { name: /展开/ }).click()
  await expect(desk.locator('section.pins').locator('a[href="/catalog"]')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await expect(desk.locator('.recent a[href^="/orders/"]')).toHaveCount(isMobile ? 3 : 5)
  await expect(desk.locator('a[href="/orders/tp0"]')).toContainText('已开票')
  await expect(desk.locator('a[href="/orders/tp1"]')).toContainText('已记账')
  await desk.getByRole('button', { name: '编辑' }).click()
  await desk.getByRole('button', { name: '恢复默认' }).click()
  await desk.getByRole('button', { name: '取消' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '放弃修改' }).click()
  await expect(desk.locator('section.pins').locator('a[href="/catalog"]')).toBeVisible()
  await desk.getByRole('button', { name: '编辑' }).click()
  await desk.getByRole('button', { name: '恢复默认' }).click()
  await desk.getByRole('button', { name: '完成' }).click()
  await expect(desk.locator('section.pins').locator('a[href="/catalog"]')).toHaveCount(0)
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
    await expect(desk.locator('.pins a').first()).toHaveAttribute(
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
 records.v_products_with_colors=[{product_id:'tile1',model:'A12F004',category:'12F',total_boxes_level1:12,total_boxes_level2:4,colors:[{stock_level:1,color_code:'D2',boxes:10},{stock_level:2,color_code:'D2',boxes:1}]}]
 records.orders=['pending','pending','shipped','shipped','cancelled','accounted'].map((status,i)=>({id:'tp'+i,order_no:'2026-12-21-00'+i,account_id:parent.id,account:parent,status,parent_review:i===0?'pending':'approved',created_at:i===3?'2026-11-12':now,items:[{product_id:'tile1',stock_level:1,color_code:'D2',boxes:10,m2_total:14.4,product:{model:'A12F004'}}]}))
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
    const desk = page.locator('.desk')
    const queue = desk.locator('.tasks .queue')
    await expect(queue.locator('button').filter({ hasText: /2026-12-21/ })).toHaveCount(admin ? 2 : 1)
    await expect(queue.getByText('2026-12-21-000')).toHaveCount(admin ? 0 : 1)
    await expect(desk.locator('a[href="/warehouse"]')).toHaveCount(0)
    if (admin) await expect(desk.getByText('采购分析')).toHaveCount(0)
    else {
      const quick = desk.locator('.recent summary').filter({ hasText: '常购与补货' })
      await quick.click()
      await desk.getByRole('button', { name: '置顶 A12F004', exact: true }).click()
      await expect(desk.getByRole('button', { name: '取消置顶 A12F004' })).toHaveAttribute('aria-pressed', 'true')
      if (process.env.SHOT_DIR) {
        await quick.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await desk
          .locator('.recent details')
          .filter({ hasText: '常购与补货' })
          .screenshot({ path: process.env.SHOT_DIR + '/quick-' + isMobile + '.png' })
      }
      await desk.getByText('采购分析').click()
      await expect(desk.getByRole('link', { name: /核对原色号/ })).toHaveAttribute(
        'href',
        '/catalog?product=tile1&level=1&color=D2',
      )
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
      if (process.env.SHOT_DIR) {
        const models = purchases.locator('div.space-y-3').filter({ hasText: '常购型号' }).last()
        await models.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await models.screenshot({ path: process.env.SHOT_DIR + '/purchase-' + isMobile + '.png' })
      }
      const refresh = () => (isMobile ? pullWorkspace(page) : purchases.getByRole('button', { name: '刷新' }).click())
      await refresh()
      await expect(purchases.getByText('无货', { exact: true })).toBeVisible()
      await expect(purchases).toContainText('原色号不足')
      await expect(purchases.getByRole('link')).toHaveCount(0)
      await refresh()
      await expect(purchases.getByText('库存暂不可用')).toBeVisible()
      await expect(purchases.getByRole('link')).toHaveCount(0)
    }
  })
}

test('mobile navigation persists in selection order and keeps workspace', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: 360, height: 800 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: uiSupabaseModule }),
  )
  await page.goto('/workspace')
  const desk = page.locator('.desk')
  await desk.getByRole('button', { name: '编辑', exact: true }).click()
  await desk.getByRole('button', { name: '底部导航', exact: true }).click()
  await desk.getByRole('button', { name: '清空', exact: true }).click()
  await desk.getByRole('button', { name: /\+.*订单/ }).click()
  await desk.getByRole('button', { name: /\+.*瓷砖展厅/ }).click()
  await desk.getByRole('button', { name: '完成', exact: true }).click()
  await page.reload()
  await expect(page.locator('.mobile-nav a')).toHaveCount(3)
  expect(await page.locator('.mobile-nav a').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('href')))).toEqual([
    '/orders',
    '/showroom',
    '/workspace',
  ])
  await desk.getByRole('button', { name: '编辑', exact: true }).click()
  await desk.getByRole('button', { name: '底部导航', exact: true }).click()
  await desk.getByRole('button', { name: '清空', exact: true }).click()
  await desk.getByRole('button', { name: '完成', exact: true }).click()
  await expect(page.locator('.mobile-nav a')).toHaveCount(1)
  await expect(page.locator('.mobile-nav a')).toHaveAttribute('href', '/workspace')
  await desk.getByRole('button', { name: '编辑', exact: true }).click()
  await desk.getByRole('button', { name: '底部导航', exact: true }).click()
  await desk.locator('button').filter({ hasText: '系统默认' }).last().click()
  await desk.getByRole('button', { name: '完成', exact: true }).click()
  await expect(page.locator('.mobile-nav a')).toHaveCount(4)
  await page.goto('/settings')
  await expect(page.getByRole('group', { name: /登录首页/ })).toHaveCount(0)
})

test('delegated staff editor only sees profile actions', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  const body = uiSupabaseModule.replace('!window.__ordinaryAdmin', 'false,edit_staff:true').replace(
    "if (name === 'set_staff_role')",
    `if(name==='edit_staff_profile'){const u=records.users.find(u=>u.id===args.p_id);u.full_name=args.p_name;u.phone=args.p_phone;return {error:null}}
 if (name === 'set_staff_role')`,
  )
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
  await page.goto('/settings/staff')
  const row = page.locator('li').filter({ hasText: 'Dilshod' })
  await row.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(page.getByText('新建员工', { exact: true })).toHaveCount(0)
  await expect(page.getByText('权限模型', { exact: true })).toHaveCount(0)
  await page.locator('#edit-name').fill('Dilshod Test')
  await page.locator('#edit-phone').fill('+998900000000')
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click()
  await expect(row).toContainText('Dilshod Test')
  await page.goto('/settings/permissions')
  await expect(page).toHaveURL(/\/settings$/)
})
