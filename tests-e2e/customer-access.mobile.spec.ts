import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const mock = uiSupabaseModule
    .replace(
      "id: 'sub-1',",
      "id: 'sub-1',contract_company:'LOTUS GAZ INVEST XALQARO IXTISOSLASHGAN MEXANIZMLAR KOLONNASI MCHJ',",
    )
    .replace("role: 'admin'", "role: 'customer'")
    .replace(
      'rpc: async (name, args) => {',
      `rpc: async (name,args)=>{
 if(name==='customer_children')return {data:[{id:sub.id,name:'internal',active:true,bound:sessionStorage.bound==="yes",balance:false,prices:false},{id:'missing',name:'Offline',active:true,bound:false},...Array.from({length:window.__manyChildren?162:0},(_,i)=>({id:'extra-'+i,name:'Warehouse '+(i+1),active:true,bound:false}))]}
 if(name==='checked_permissions' && args.targets.length===1 && args.targets[0]===sub.id)return {data:1}
 if(name==='manage_customer_access' && args.target===sub.id)return {data:args.action==='invite'?'demo-token':'saved'}
 `,
    )
    .replace(
      'function from(table) {',
      `records.orders=[{id:'request',order_no:'NO-1',account_id:parent.id,sub_account_id:sub.id,account:parent,sub_account:sub,status:'pending',parent_review:'pending',created_at:now,items:[]}];function from(table) {`,
    )
    .replace(
      "if(name==='customer_children')",
      `if(name==='review_child_order' && args.target==='request' && args.approve){records.orders[0].parent_review='approved';return {error:null}}
  if(name==='customer_children')`,
    )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: mock }),
  )
})
test('主账户通过设置管理子账户，无需预填邮箱', async ({ page }) => {
  await page.goto('/settings')
  const identity = page.locator('.rail-account')
  await expect(identity).toHaveAttribute('title', 'Tashkent Ceramics')
  await expect(identity.locator('.rail-label p').first()).toHaveText('Tashkent Ceramics')
  const panel = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: /子账户管理/ }) })
    .last()
  await expect(panel).toContainText('Tashkent · Main showroom')
  await expect(panel.getByRole('button', { name: /未激活 · 2/ })).toBeVisible()
  if ((page.viewportSize()?.width ?? 0) < 1280) {
    const password = page.getByRole('button', { name: '修改密码', exact: true })
    await expect(password).toBeInViewport()
    await password.click()
    await expect(page.locator('#current-pwd')).toBeInViewport()
    await page.getByRole('button', { name: '子账户管理', exact: true }).click()
  }
  const search = panel.getByRole('searchbox')
  await search.fill('lotus gaz')
  await expect(panel).toContainText('LOTUS GAZ INVEST')
  await expect(panel).not.toContainText('Offline')
  await search.fill('unknown')
  await expect(panel.getByText('未找到匹配的子账户')).toBeVisible()
  await search.fill('123456789')
  await panel.getByRole('button', { name: /^已激活/ }).click()
  await expect(panel.getByRole('switch')).toHaveCount(0)
  await panel.getByRole('button', { name: /未激活/ }).click()
  await expect(panel).toContainText('Tashkent · Main showroom')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(identity.locator('.rail-label')).toContainText('主账户')
  const review = panel.getByRole('switch', { name: /主账户审核/ })
  await expect(review).toHaveAttribute('aria-checked', 'true')
  await review.click()
  await page.getByRole('button', { name: '关闭审核' }).click()
  await expect(review).toHaveAttribute('aria-checked', 'false')
  const price = panel.getByRole('switch', { name: '查看单价' })
  await price.click()
  await expect(price).toHaveAttribute('aria-checked', 'true')
  await expect(panel.getByRole('switch', { name: '查看余额' })).toHaveAttribute('aria-checked', 'false')
  await panel.getByRole('button', { name: /生成/ }).click()
  await expect(panel.getByRole('textbox')).toHaveValue(/customer-invite\?token=demo-token/)
})

test('主账户在订单详情审核，刷新后不再显示操作', async ({ page }) => {
  await page.goto('/orders/request')
  await expect(page.getByText('待主账户审核', { exact: true })).toBeVisible()
  const approve = page.getByRole('button', { name: '通过', exact: true })
  await approve.click()
  const confirmation = page.getByRole('dialog')
  await expect(confirmation).toContainText('NO-1')
  await expect(page.getByText('审核通过', { exact: true })).toHaveCount(0)
  await confirmation.getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.getByText('审核通过', { exact: true })).toBeVisible()
  await expect(approve).toHaveCount(0)
})

test('主账户确认后重置已激活子账户密码', async ({ page }) => {
  await page.addInitScript(() => (sessionStorage.bound = 'yes'))
  await page.route('**/reset-customer-password', (route) =>
    route.fulfill({ json: { temp_password: 'sample-temporary-password' } }),
  )
  await page.goto('/settings')
  await page.getByRole('button', { name: '重置密码', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '重置密码', exact: true }).click()
  await expect(page.getByText('sample-temporary-password')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('sample-temporary-password')).toHaveCount(0)
})

test('批量开启只影响筛选出的子账户及选中权限', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/settings')
  await expect(page.getByText('锁屏与离线通知')).toHaveCount(0)
  await page.getByRole('searchbox').fill('lotus')
  const reserved = page.getByRole('switch', { name: /预留库存/ })
  await expect(reserved).toHaveAttribute('aria-checked', 'false')
  await page.getByRole('button', { name: '预留库存 · 全部开启' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '全部开启' }).click()
  await expect(reserved).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('switch', { name: /查看余额/ })).toHaveAttribute('aria-checked', 'false')
  await page.getByRole('switch', { name: /可订库存/ }).click()
  await expect(page.getByRole('switch', { name: /可订库存/ })).toHaveAttribute('aria-checked', 'false')
  await expect(reserved).toHaveAttribute('aria-checked', 'true')
})

test('手机工作台隐藏退出入口，账户设置保留退出与紧凑的子账户权限', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => Reflect.set(window, '__manyChildren', true))
  await page.goto('/workspace')
  await expect(page.locator('main')).toBeVisible()
  await expect(page.locator('header').getByRole('button', { name: '退出登录' })).toHaveCount(0)
  await page.goto('/settings')
  const panel = page.locator('.child-panel')
  await expect(panel.getByRole('button', { name: '未激活 · 164' })).toBeVisible()
  await expect(page.locator('main').getByRole('button', { name: '退出登录' })).toBeVisible()
  for (const width of [390, 320, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await expect
      .poll(() =>
        panel.evaluate((p) => p.scrollWidth <= p.clientWidth && document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true)
    if (width < 768) {
      await expect
        .poll(() =>
          panel
            .locator('.status-filter')
            .last()
            .evaluate((el) => el.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right + 1),
        )
        .toBe(true)
      const row = panel.locator('.line:has(.company)').first()
      await expect
        .poll(() => row.evaluate((r) => r.querySelector('.company')!.clientWidth / r.clientWidth))
        .toBeGreaterThan(0.85)
      expect(
        await row
          .getByRole('switch')
          .evaluateAll((list) => new Set(list.map((el) => el.getBoundingClientRect().top)).size),
      ).toBe(1)
    }
    const help = panel.getByRole('button', { name: '邀请与审核说明' })
    const bubble = page.getByRole('dialog', { name: '邀请与审核说明' })
    const search = panel.getByRole('searchbox')
    await help.scrollIntoViewIfNeeded()
    const y = await search.evaluate((el) => el.getBoundingClientRect().top)
    await help.click()
    await expect(bubble).toContainText('邀请链接 7 天内有效')
    await expect(bubble).toBeInViewport({ ratio: 0.99 })
    expect(await search.evaluate((el) => el.getBoundingClientRect().top)).toBeCloseTo(y, 0)
    if (!process.env.CI)
      await page.screenshot({ path: '/tmp/help-' + width + '.png', scale: 'css', animations: 'disabled' })
    if (width < 768) {
      await expect(panel.getByRole('button', { name: '刷新' })).toHaveCount(0)
      await page.keyboard.press('Escape')
    } else await panel.getByRole('button', { name: '刷新' }).click()
    await expect(bubble).toBeHidden()
    if (width < 768) {
      const trigger = panel.getByRole('button', { name: '全部开启', exact: true })
      const menu = page.getByRole('dialog', { name: '全部开启', exact: true })
      const row = panel.locator('.line:has(.company)').first()
      const top = await row.evaluate((el) => el.getBoundingClientRect().top)
      await trigger.click()
      await expect(menu.getByRole('button')).toHaveCount(5)
      await expect(menu).toBeInViewport({ ratio: 0.99 })
      expect(await row.evaluate((el) => el.getBoundingClientRect().top)).toBeCloseTo(top, 0)
      if (!process.env.CI)
        await page.screenshot({ path: '/tmp/bulk-' + width + '.png', scale: 'css', animations: 'disabled' })
      if (width === 390) {
        await menu.getByRole('button', { name: /预留库存/ }).click()
        await expect(page.getByRole('dialog').getByRole('button', { name: '全部开启' })).toBeVisible()
        await page.getByRole('dialog').getByRole('button', { name: '取消' }).click()
      } else await page.keyboard.press('Escape')
      await expect(menu).toBeHidden()
    }
    if (!process.env.CI)
      await page.screenshot({ path: '/tmp/accounts-' + width + '.png', scale: 'css', animations: 'disabled' })
  }
})
