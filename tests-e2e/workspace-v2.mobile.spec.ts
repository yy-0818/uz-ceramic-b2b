import { pullWorkspace } from './support/workspacePull'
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
    if (isMobile) await pullWorkspace(page)
    else await expect(desk.getByRole('button', { name: '刷新' })).toBeVisible()
    const party = desk.getByRole('combobox', { name: '客户', exact: true })
    await party.click()
    await page.getByRole('option', { name: '东方建材' }).click()
    await expect(desk.getByText('2026-12-22-002')).toHaveCount(0)
    await party.click()
    await page.getByRole('option', { name: '全部客户' }).click()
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
    await desk.getByRole('button', { name: '模块布局', exact: true }).click()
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
test('layout conflict, empty legacy pins, queue failure and revoked permissions', async ({ page, isMobile }) => {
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
  if (isMobile) await pullWorkspace(page)
  else await d.locator('.queue').getByRole('button', { name: '刷新' }).click()
  await expect(d.locator('.queue strong')).toHaveText('19')
  await expect(d.locator('section.pins')).toHaveCount(0)
  await d.getByRole('button', { name: '编辑', exact: true }).click()
  await d.getByRole('button', { name: '模块布局', exact: true }).click()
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
    await expect(d.locator('.queue strong')).toHaveCSS('white-space', 'nowrap')
    await expect(page.locator('html')).toHaveClass(/dark/)
    await expect(page.locator('.app-header .chat-fab')).toBeVisible()
    expect(
      await page
        .locator('.workspace-title')
        .evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientHeight <= 36),
    ).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), lang).toBeTruthy()
    await expect(d.locator('.recent a[href^="/orders/"]').first()).toBeVisible()
    if (lang === 'ru' && isMobile) await page.screenshot({ path: '/tmp/tp2-dark-ru.png', scale: 'css' })
    await d.locator('h1').locator('../..').getByRole('button').last().click()
    await expect(d.locator('#desk-pins')).toBeVisible()
    await d.locator('[data-editor=blocks]').click()
    await expect(d.locator('[data-block]').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), lang).toBeTruthy()
  }
})

test('team dropdown keeps its sort in the task center and combines filters with paging', async ({ page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 390 : 1280, height: 844 })
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: demo }),
  )
  await page.goto('/workspace')
  const queue = page.locator('.desk .queue')
  const heading = queue.getByRole('button', { name: /团队待办/ })
  const all = queue.getByRole('link', { name: '全部', exact: true })
  const sort = queue.getByRole('combobox', { name: '排序' })
  const shot = (name: string) =>
    page.screenshot({
      path: '/tmp/queue-' + name + (isMobile ? '-phone' : '-desktop') + '.png',
      scale: 'css',
      animations: 'disabled',
    })
  await expect(queue.locator('strong')).toHaveText('19')
  await heading.click()
  await expect(heading).toHaveAttribute('aria-expanded', 'false')
  await expect(heading).toContainText('19')
  await expect(queue.getByRole('button', { name: /2026-12/ })).toHaveCount(0)
  await expect(all).toBeVisible()
  await heading.click()
  await sort.click()
  await expect(page.getByRole('option', { name: '最早下单' })).toBeVisible()
  await shot('team-menu')
  await page.getByRole('option', { name: '最近下单' }).click()
  await expect(queue.getByText('2026-12-24-019')).toBeVisible()
  await all.click()
  await expect(page).toHaveURL(/newest=1/)
  await expect(sort).toContainText('最近下单')
  await expect(queue.getByText('2026-12-24-019')).toBeVisible()
  await queue.getByRole('combobox', { name: '每页条数' }).click()
  await page.getByRole('option', { name: '20', exact: true }).click()
  await expect(queue.getByRole('button', { name: /2026-12/ })).toHaveCount(19)
  await expect(queue.getByRole('button', { name: '下一页' })).toBeDisabled()
  await queue.getByRole('combobox', { name: '下单时间' }).click()
  await page.getByRole('option', { name: '24 小时以上' }).click()
  await expect(queue.getByRole('button', { name: /2026-12/ })).toHaveCount(3)
  await queue.getByRole('combobox', { name: '客户' }).click()
  await expect(page.getByRole('option', { name: '东方建材' })).toBeVisible()
  await expect(queue.locator('strong')).toHaveText('3')
  await shot('filters')
  await page.getByRole('option', { name: '东方建材' }).click()
  await expect(queue.getByRole('button', { name: /2026-12/ })).toHaveCount(1)
  await expect(queue.getByText('2026-12-22-001')).toBeVisible()
  await sort.click()
  await page.getByRole('option', { name: '最早下单' }).click()
  await expect(page).not.toHaveURL(/newest=1/)
  await queue.getByRole('button', { name: '返回' }).click()
  await expect(sort).toHaveAttribute('title', '最早下单')
})

for (const lang of ['zh', 'ru', 'uz', 'en']) {
  test('narrow task menus show long customer names without overflow ' + lang, async ({ page, isMobile }) => {
    const longCustomer = 'TashkentCeramicsShowroom'.repeat(4)
    const body = demo.replace("['东方建材','新城展厅'", "['" + longCustomer + "','新城展厅'")
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
    await page.setViewportSize({ width: 320, height: 620 })
    await page.addInitScript((language) => {
      localStorage.setItem('app:locale', language)
      localStorage.setItem('app:theme', 'dark')
    }, lang)
    await page.goto('/workspace?view=tasks')
    const queue = page.locator('.queue')
    await expect(queue.locator('strong')).toHaveText('19')
    const filters = queue.locator('.queue-filters')
    const customer = filters.getByRole('combobox').first()
    await expect
      .poll(() => queue.locator('h2').evaluate((el) => el.clientHeight), { message: lang })
      .toBeLessThanOrEqual(48)
    expect(
      await filters.locator('.truncate').evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1)),
      lang,
    ).toBeTruthy()
    await customer.click()
    const option = page.getByRole('option', { name: longCustomer })
    await expect(option).toBeVisible()
    await expect
      .poll(
        async () =>
          option.evaluate((el) => {
            const rect = el.getBoundingClientRect()
            return rect.left >= 0 && rect.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1
          }),
        { message: lang },
      )
      .toBe(true)
    if (isMobile)
      await page.screenshot({ path: '/tmp/queue-' + lang + '-narrow.png', scale: 'css', animations: 'disabled' })
    await option.click()
    await expect(customer).toContainText(longCustomer)
    await expect(queue.getByRole('button', { name: /2026-12/ })).toHaveCount(5)
    expect(
      await queue.evaluate(
        (el) => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth,
      ),
      lang,
    ).toBeTruthy()
    await filters.getByRole('combobox').last().click()
    await expect(page.getByRole('option')).toHaveCount(3)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('listbox')).toHaveCount(0)
    await expect(customer).toContainText(longCustomer)
  })
}

test('workspace settings keep drafts across panels and cancel without changing the dashboard', async ({
  page,
  isMobile,
}) => {
  await page.setViewportSize({ width: isMobile ? 390 : 1440, height: isMobile ? 844 : 960 })
  const body = demo
    .replace("role: 'admin', is_super_admin: !window.__ordinaryAdmin", "role:'customer',is_super_admin:false")
    .replace("full_name: '袁凯'", "full_name:'东方建材'")
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
  await page.goto('/workspace')
  const desk = page.locator('.desk')
  const settings = (name: string) => desk.getByRole('button', { name, exact: true })
  const shot = async (view: string) => {
    if (process.env.DESK_SHOTS)
      await page.screenshot({
        path: process.env.DESK_SHOTS + '/' + view + (isMobile ? '-phone' : '-desktop') + '.png',
        animations: 'disabled',
        scale: 'css',
      })
  }
  await expect(desk.locator('.pins a').first()).toHaveAttribute('href', '/catalog')
  await expect(desk.locator('.tools .heading')).toHaveAttribute('aria-expanded', String(!isMobile))
  await settings('编辑').click()
  await expect(desk.locator('#desk-pins')).toBeVisible()
  await expect(desk.locator('[data-block],#desk-nav,#desk-home,[data-pin]')).toHaveCount(0)
  await shot('pins')
  await settings('排序').click()
  await settings('上移订单').click()
  await expect(desk.locator('[data-pin]').first()).toContainText('订单')
  await settings('模块布局').click()
  await expect(settings('隐藏最近订单')).toBeVisible()
  if (isMobile) {
    await expect(settings('上移最近订单')).toHaveCount(0)
    await shot('layout')
    await settings('排序与折叠').click()
    await expect(settings('上移最近订单')).toBeVisible()
  }
  await settings('隐藏最近订单').click()
  if (isMobile) {
    await settings('底部导航').click()
    await expect(desk.locator('#desk-nav')).toBeVisible()
    await shot('nav')
    await settings('从底部导航移除商品').click()
    await expect(desk.locator('#desk-nav h2')).toContainText('2/3')
    await expect(
      desk
        .locator('#desk-nav')
        .getByRole('button', { name: /\+.*商品/ })
        .first(),
    ).toBeEnabled()
    await settings('清空').click()
  }
  await settings('登录首页').click()
  await desk.locator('#desk-home').getByRole('button', { name: '商品', exact: true }).click()
  await settings('常用入口').click()
  await settings('排序').click()
  await expect(desk.locator('[data-pin]').first()).toContainText('订单')
  await settings('模块布局').click()
  await expect(settings('显示最近订单')).toBeVisible()
  await settings('取消').click()
  await page.getByRole('dialog').getByRole('button', { name: '放弃修改' }).click()
  await expect(desk.locator('.recent')).toBeVisible()
  await expect(desk.locator('.pins a').first()).toHaveAttribute('href', '/catalog')
  if (isMobile) await expect(page.locator('.mobile-nav a')).toHaveCount(4)
  expect(
    await page.evaluate(() => [sessionStorage.getItem('mock-layout'), localStorage.getItem('tileport:home:admin-1')]),
  ).toEqual([null, null])
})
