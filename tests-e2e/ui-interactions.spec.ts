import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

// Uses a local Vite server with a mocked client module, so visual and interaction
// checks never create staff accounts or update customer data on a real backend.
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local Vite UI fixture only')
  await page.addInitScript(() => {
    localStorage.setItem('app:locale', 'zh')
    localStorage.setItem('app:theme', 'light')
  })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: uiSupabaseModule,
    }),
  )
})

test('staff dialogs are styled, trap focus, and restore focus on Escape', async ({ page }) => {
  await page.goto('/admin/staff')
  const create = page.getByRole('button', { name: '新建员工', exact: true })
  await create.click()
  const dialog = page.getByRole('dialog', { name: '新建员工账号' })
  await expect(dialog).toBeVisible()
  await expect(page.locator('#staff-name')).toBeFocused()
  const box = await dialog.boundingBox()
  expect(box!.width).toBeGreaterThan(400)
  expect(box!.width).toBeLessThan(800)
  expect(await dialog.evaluate((element) => getComputedStyle(element).borderRadius)).toBe('16px')
  await page.locator('#staff-password-again').focus()
  for (let index = 0; index < 10; index++) {
    await page.keyboard.press('Tab')
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  }
  await expect(dialog).toHaveCSS('opacity', '1')
  await page.screenshot({ path: '/tmp/uz-ceramic-staff-dialog-desktop.png', fullPage: true })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(create).toBeFocused()
  await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden')
})

test('account errors stay inside the dialog and successful saves provide feedback', async ({ page }) => {
  await page.goto('/admin/accounts')
  await expect(page.getByText('Tashkent Ceramics', { exact: true }).first()).toBeVisible()
  const rowMenu = page.locator('[data-row-menu]').first()
  await rowMenu.click()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toBeHidden()
  await expect(rowMenu).toBeFocused()
  await rowMenu.click()
  await page.getByRole('menu').getByText('编辑登录设置', { exact: true }).click()
  const dialog = page.getByRole('dialog', { name: /编辑登录设置/ })
  await expect(dialog).toBeVisible()
  await page.evaluate(() => {
    ;(window as any).__uiFailUpdate = true
  })
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('模拟保存失败')
  await page.evaluate(() => {
    ;(window as any).__uiFailUpdate = false
  })
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('status').filter({ hasText: '更改已保存' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '更改已保存' })).toHaveCSS('opacity', '1')
  await page.screenshot({ path: '/tmp/uz-ceramic-accounts-desktop.png', fullPage: true })
})

test('mobile staff forms scroll within the viewport and reset dialog renders', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/admin/staff')
  await page.getByRole('button', { name: '新建员工', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '新建员工账号' })
  await expect(dialog).toBeVisible()
  const box = await dialog.boundingBox()
  expect(box!.x).toBeGreaterThanOrEqual(10)
  expect(box!.x + box!.width).toBeLessThanOrEqual(380)
  expect(box!.height).toBeLessThanOrEqual(820)
  await expect(dialog.locator('footer')).toBeInViewport()
  await expect(dialog).toHaveCSS('opacity', '1')
  await page.screenshot({ path: '/tmp/uz-ceramic-staff-dialog-mobile.png' })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /重置员工密码.*Dilshod/ }).click()
  await expect(page.getByRole('dialog', { name: '重置员工密码' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: '重置员工密码' })).toHaveCSS('opacity', '1')
  await page.screenshot({ path: '/tmp/uz-ceramic-staff-reset-mobile.png' })
})

test('staff reset sends only the staff ID and reveals the generated password', async ({ page }) => {
  let submitted: unknown
  await page.route('**/reset-staff-password', async (route) => {
    submitted = route.request().postDataJSON()
    await route.fulfill({ json: { temp_password: 'Mock-password-123', email: 'checker@example.test' } })
  })
  await page.goto('/admin/staff')
  await page.getByRole('button', { name: /重置员工密码.*Dilshod/ }).click()
  const dialog = page.getByRole('dialog', { name: '重置员工密码' })
  await expect(dialog.locator('input[type="password"]')).toHaveCount(0)
  await dialog.getByRole('button', { name: '生成临时密码' }).click()
  await expect(dialog.getByRole('textbox')).toHaveValue('Mock-password-123')
  expect(submitted).toEqual({ user_id: 'checker-1' })
})

test('a missing route chunk reloads the target URL once and recovers', async ({ page }) => {
  let documentRequests = 0
  page.on('request', (request) => {
    if (request.resourceType() === 'document' && new URL(request.url()).pathname === '/settings/staff')
      documentRequests++
  })
  await page.route(/\/src\/views\/layout\/AppLayout\.vue(?:\?.*)?$/, async (route) => {
    if (documentRequests < 2) await route.abort('failed')
    else await route.continue()
  })
  await page.goto('/settings/staff')
  await expect(page.getByRole('button', { name: '新建员工', exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/settings\/staff$/)
  expect(documentRequests).toBe(2)
})

test('staff submission blocks duplicate actions and keeps API errors in the form', async ({ page }) => {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  let calls = 0
  await page.route('**/create-staff-user', async (route) => {
    calls++
    await pending
    await route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({ error: '该邮箱已存在' }),
    })
  })
  await page.goto('/admin/staff')
  await page.getByRole('button', { name: '新建员工', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '新建员工账号' })
  await dialog.locator('#staff-name').fill('New Staff')
  await dialog.locator('#staff-email').fill('staff@example.com')
  await dialog.locator('#staff-password').fill('Password123')
  await dialog.locator('#staff-password-again').fill('Password123')
  await dialog.getByRole('button', { name: '新建员工', exact: true }).click()
  await expect(dialog).toHaveAttribute('aria-busy', 'true')
  await expect(dialog.getByRole('button', { name: '关闭', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  release()
  await expect(dialog.getByRole('alert')).toContainText('该邮箱已存在')
  await expect(dialog.locator('#staff-email')).toHaveValue('staff@example.com')
  expect(calls).toBe(1)
})

test('customer master attributes are read-only and identity sync is explicitly requested', async ({ page }) => {
  await page.goto('/admin/accounts')
  await expect(page.getByRole('button', { name: /新建主账号|上传档案库/ })).toHaveCount(0)
  await expect(page.getByText('Tashkent Ceramics', { exact: true }).first()).toBeVisible()
  expect(await page.evaluate(() => (window as any).__directoryActions)).not.toContain('sync')
  await page.getByRole('button', { name: '同步客户关联', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__directoryActions.at(-1))).toBe('sync')
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__directoryActions.at(-1))).toBe('list')
  await page.locator('[data-row-menu]').first().click()
  await expect(page.getByRole('menuitem', { name: '停用', exact: true })).toHaveCount(0)
  await page.getByRole('menuitem', { name: '编辑登录设置', exact: true }).click()
  await expect(page.locator('#parent-name')).toBeDisabled()
  await expect(page.locator('#parent-email')).toBeEditable()
})

test('account page and dialogs fit mobile width in dark mode', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/admin/accounts')
  await page.evaluate(() => {
    document.documentElement.classList.add('dark')
  })
  await page.locator('[data-row-menu]').first().click()
  await page.getByRole('menuitem', { name: '编辑登录设置', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: /编辑登录设置/ })
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveCSS('opacity', '1')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: '/tmp/uz-ceramic-accounts-dialog-mobile-dark.png' })
  await page.keyboard.press('Escape')
  await page.screenshot({ path: '/tmp/uz-ceramic-accounts-mobile-dark.png' })
})

test('ordinary admins only see their personal profile and password in settings', async ({ page }) => {
  await page.addInitScript(() => Reflect.set(window, '__ordinaryAdmin', true))
  await page.goto('/admin/staff')
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByText('个人档案', { exact: true })).toBeVisible()
  await expect(page.getByText('Admin User', { exact: true }).last()).toBeVisible()
  await expect(page.locator('#current-pwd')).toBeVisible()
  await expect(page.getByRole('link', { name: '员工账号管理' })).toHaveCount(0)
})

test('guests see only a read-only product catalog', async ({ page }) => {
  await page.addInitScript(() => Reflect.set(window, '__catalogGuest', true))
  await page.goto('/admin/accounts')
  await expect(page).toHaveURL(/\/guest\/products$/)
  await expect(page.getByRole('heading', { name: 'GUEST-001' })).toBeVisible()
  await expect(page.locator('main').getByRole('button')).toHaveCount(0)
  await expect(page.locator('main').getByRole('link')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible()
  expect(await page.evaluate(() => Reflect.get(window, '__directoryCalls'))).toBeUndefined()
})

test('super administrator provisions a test login and changes employee roles from settings', async ({ page }) => {
  await page.route('**/create-staff-user', async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ role: 'test_customer', email: 'trial@example.com' })
    await route.fulfill({ json: { ok: true, user_id: 'trial-user' } })
  })
  await page.goto('/settings')
  await page.getByRole('link', { name: '测试客户账户' }).click()
  await page.locator('#test-customer-name').fill('Trial customer')
  await page.locator('#test-customer-email').fill('trial@example.com')
  await page.getByRole('button', { name: '创建测试客户' }).click()
  await expect(page.getByText('账号已创建，请私下分享以下登录信息。')).toBeVisible()
  await page.getByRole('link', { name: '员工账号管理' }).click()
  await page.getByRole('button', { name: /修改员工角色 Dilshod/ }).click()
  const dialog = page.getByRole('dialog', { name: '修改员工角色' })
  await dialog.getByRole('combobox').click()
  await page.getByRole('option', { name: '管理员', exact: true }).click()
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(dialog).toBeHidden()
  expect(await page.evaluate(() => Reflect.get(window, '__changedStaffRole'))).toEqual({
    p_user_id: 'checker-1',
    p_role: 'admin',
  })
})

test('test customers complete checkout without contacting order or customer endpoints', async ({ page }) => {
  await page.addInitScript(() => Reflect.set(window, '__testCustomer', true))
  await page.goto('/catalog')
  const search = page.getByRole('searchbox', { name: '搜索全部分类的型号' })
  await search.fill('DEMO-1201')
  await page.getByRole('button', { name: 'DEMO-1201', exact: true }).click()
  await page.locator('#catalog-specification').getByRole('button', { name: '加入购物车' }).click()
  await page.getByRole('button', { name: '购物车', exact: true }).click()
  await page.getByRole('button', { name: '去下单' }).click()
  await page.getByRole('button', { name: /主收货点（测试）/ }).click()
  await page.getByRole('button', { name: '模拟提交订单' }).filter({ visible: true }).first().click()
  await expect(page.getByRole('status')).toContainText('模拟下单完成')
  expect(await page.evaluate(() => Reflect.get(window, '__directoryCalls'))).toBeUndefined()
  await page.goto('/orders')
  await expect(page).toHaveURL(/\/catalog$/)
})
