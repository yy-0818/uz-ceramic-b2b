import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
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

test('header actions keep consistent icons and tap targets across themes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/admin/products')
  const actions = page.locator('.app-header .header-action')
  await expect(actions).toHaveCount(4)
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') {
      await page.getByRole('button', { name: '切换到深色' }).tap()
      await expect(page.locator('html')).toHaveClass(/\bdark\b/)
    }
    await expect
      .poll(() =>
        actions.evaluateAll((buttons) => {
          const colors = new Set<string>()
          for (const button of buttons) {
            const icon = button.querySelector('svg')!
            const style = getComputedStyle(icon)
            colors.add(style.stroke)
            if (
              button.clientWidth !== 44 ||
              button.clientHeight !== 44 ||
              style.width !== '20px' ||
              style.height !== '20px' ||
              parseFloat(style.strokeWidth) !== 2
            )
              return false
          }
          return colors.size === 1
        }),
      )
      .toBe(true)
  }
})

test('language switching is directly available in the mobile header and accepts touch', async ({ page }) => {
  await page.goto('/admin/staff')
  const trigger = page.locator('header [data-locale-menu]')
  await expect(trigger).toBeInViewport()
  await trigger.tap()
  await page.getByRole('menuitemradio', { name: /RU Русский/ }).tap()
  await expect(trigger).toContainText('RU')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('app:locale'))).toBe('ru')
  await trigger.tap()
  await page.getByRole('menuitemradio', { name: /ZH 中文/ }).tap()
  await expect(page.getByRole('button', { name: '新建员工', exact: true })).toBeVisible()
  await expect(page.locator('body')).not.toHaveCSS('pointer-events', 'none')
})

test('switching settings tabs keeps profile content and releases pointer locks', async ({ page }) => {
  await page.goto('/settings')
  for (let round = 0; round < 3; round++) {
    await expect(page.locator('#current-pwd')).toBeVisible()
    await page.getByRole('link', { name: '员工账号管理', exact: true }).tap()
    await expect(page.getByRole('button', { name: '新建员工', exact: true })).toBeVisible()
    await expect(page.locator('body')).not.toHaveCSS('pointer-events', 'none')
    await page.getByRole('link', { name: '个人档案', exact: true }).tap()
    await expect(page).toHaveURL(/\/settings$/)
  }
})

test('mobile dialogs avoid autofocus keyboards, resize with the visible viewport and release locks on Back', async ({
  page,
}) => {
  await page.goto('/admin/accounts')
  const header = page.locator('header.app-header')
  await expect(header.getByRole('button', { name: '通知', exact: true })).toBeVisible()
  await page.locator('[data-row-menu]').first().tap()
  await page.getByRole('menuitem', { name: '编辑登录设置', exact: true }).tap()
  let dialog = page.getByRole('dialog', { name: /编辑登录设置/ })
  await expect(dialog).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(header.getByRole('button', { name: '账户设置', exact: true })).toHaveCount(0)
  await page.locator('.mobile-nav a[href="/workspace"]').tap()
  await page.locator('.desk').getByRole('button', { name: '全部功能' }).tap()
  await page.locator('.desk').getByRole('link', { name: '账户设置', exact: true }).tap()
  await expect(page).toHaveURL(/\/settings$/)
  await page.getByRole('link', { name: '员工账号管理', exact: true }).tap()
  await page.getByRole('button', { name: '新建员工', exact: true }).tap()
  dialog = page.getByRole('dialog', { name: '新建员工账号' })
  await expect(dialog).toBeFocused()
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 390 })
    window.visualViewport!.dispatchEvent(new Event('resize'))
  })
  await expect.poll(async () => (await dialog.boundingBox())!.height).toBeLessThanOrEqual(366)
  await expect(dialog.locator('footer')).toBeInViewport()
  await page.goBack()
  await expect(dialog).toBeHidden()
  await expect(page.locator('#current-pwd')).toBeVisible()
  await expect(page.locator('body')).not.toHaveCSS('pointer-events', 'none')
  await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden')
})

test('header, account page and dialog fit narrow phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/admin/accounts')
  await expect(page.locator('header [data-locale-menu]')).toBeInViewport()
  const themeToggle = page.locator('header').getByRole('button', { name: '切换到深色' })
  await expect(themeToggle).toBeInViewport()
  await themeToggle.tap()
  await expect(page.locator('html')).toHaveClass(/\bdark\b/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.locator('[data-row-menu]').first().tap()
  await page.getByRole('menuitem', { name: '编辑登录设置', exact: true }).tap()
  const dialog = page.getByRole('dialog', { name: /编辑登录设置/ })
  const box = await dialog.boundingBox()
  expect(box!.x).toBeGreaterThanOrEqual(12)
  expect(box!.x + box!.width).toBeLessThanOrEqual(308)
  expect(box!.height).toBeLessThanOrEqual(544)
  await expect(dialog).toHaveCSS('opacity', '1')
  await page.screenshot({ path: '/tmp/uz-ceramic-mobile-dialog-320.png' })
})

test('directory revisions refresh customers and retain the last successful data on failure', async ({ page }) => {
  await page.goto('/admin/accounts/import')
  await expect(page).toHaveURL(/\/admin\/accounts$/)
  await expect(page.getByText('Tashkent Ceramics', { exact: true }).first()).toBeVisible()

  const updatedCustomer = page.getByText('Updated ERP category', { exact: true }).first()
  const recoveredCustomer = page.getByText('Recovered ERP category', { exact: true }).first()
  const error = page.getByRole('alert')

  await page.evaluate(() => {
    const state = window as any
    state.__customerRename = 'Updated ERP category'
    state.__updateDirectory()
  })
  await expect(updatedCustomer).toBeVisible()

  await page.evaluate(() => {
    const state = window as any
    state.__customerRename = 'Recovered ERP category'
    state.__directoryFailure = true
    state.__updateDirectory()
  })
  await expect(error).toContainText('外部客户服务暂不可用')
  await expect(updatedCustomer).toBeVisible()
  await expect(recoveredCustomer).toHaveCount(0)

  await page.evaluate(() => {
    const state = window as any
    state.__directoryFailure = false
    state.__updateDirectory()
  })
  await expect(recoveredCustomer).toBeVisible()
  await expect(updatedCustomer).toHaveCount(0)
  await expect(error).toHaveCount(0)
})

test('obsolete ERP accounts are hidden by default and can be inspected explicitly', async ({ page }) => {
  await page.unroute(/\/src\/lib\/supabase\.ts(?:\?.*)?$/)
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body:
        uiSupabaseModule +
        `records.accounts.forEach(account => { account.uzi_erp_archived = true; account.status = 'inactive' })`,
    }),
  )
  await page.goto('/admin/accounts')
  await expect(page.getByText('Tashkent Ceramics', { exact: true })).toHaveCount(0)
  await page.getByRole('checkbox', { name: '显示外部已移除的历史账号' }).check()
  await expect(page.getByText('Tashkent Ceramics', { exact: true }).first()).toBeVisible()
})

test('mobile navigation reveals dot openings only over page content', async ({ page }) => {
  await page.goto('/settings')
  const header = page.locator('header.app-header')
  const toolbar = page.getByRole('navigation', {
    name: /^(Mobile navigation|移动端导航|Мобильная навигация|Mobil navigatsiya)$/,
  })

  // Control the content boundary independently of the main element and its bottom padding.
  const content = page.locator('main > .flow-root')
  await content.evaluate((element) => {
    element.style.display = 'none'
    element.parentElement!.style.minHeight = '200vh'
  })
  await expect(header).toHaveCSS('background-image', /linear-gradient/)
  await expect(toolbar).toHaveCSS('background-image', 'none')
  const box = (await toolbar.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(12)
  expect(box.x).toBeLessThanOrEqual(16)
  expect(box.x + box.width / 2).toBeCloseTo(page.viewportSize()!.width / 2, 0)

  await content.evaluate((element) => {
    element.style.display = ''
    element.style.minHeight = '120vh'
  })
  await expect(toolbar).toHaveCSS('background-image', /radial-gradient/)
  await expect(toolbar).toHaveCSS('background-size', '3px 3px')
  await expect(toolbar).toHaveCSS('backdrop-filter', /blur\(18px\)/)
  await expect(header).toHaveCSS('background-image', /linear-gradient/)

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect(header).toHaveCSS('background-image', /radial-gradient/)
  await expect(header).toHaveClass(/app-header--scrolled/)
  await expect(header).toHaveCSS('backdrop-filter', /blur\(24px\)/)
  await expect(toolbar).toHaveCSS('background-image', 'none')
  await toolbar.getByRole('link', { name: '我的工作台' }).tap()
  await expect(page.locator('.desk')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('bottom tab selection slides to the current route and follows Back', async ({ page }) => {
  await page.goto('/admin/accounts')
  const toolbar = page.getByRole('navigation', {
    name: /^(Mobile navigation|移动端导航|Мобильная навигация|Mobil navigatsiya)$/,
  })
  const accounts = toolbar.getByRole('link', { name: '账号', exact: true })
  const products = toolbar.getByRole('link', { name: '产品大全', exact: true })
  const selection = toolbar.locator('.mobile-nav-selection')
  const selectionOffset = async (tab: typeof accounts) =>
    (await selection.boundingBox())!.x - (await tab.boundingBox())!.x

  await expect(accounts).toHaveAttribute('aria-current', 'page')
  await expect(selection).toHaveCSS('transition-property', 'transform, opacity')
  await expect.poll(() => selectionOffset(accounts)).toBeCloseTo(0, 0)

  await products.tap()
  await expect(page).toHaveURL(/\/admin\/products$/)
  await expect(products).toHaveAttribute('aria-current', 'page')
  await expect.poll(() => selectionOffset(products)).toBeCloseTo(0, 0)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(selection).toHaveCSS('transition-property', 'none')
  await page.goBack()
  await expect(accounts).toHaveAttribute('aria-current', 'page')
  await expect.poll(() => selectionOffset(accounts)).toBeCloseTo(0, 0)
})

test('touch inputs use a focus-safe font size and page zoom gestures are disabled', async ({ page }) => {
  const supabaseModule = /\/src\/lib\/supabase\.ts(?:\?.*)?$/
  await page.unroute(supabaseModule)
  await page.route(supabaseModule, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: uiSupabaseModule.replace(
        "if (name === 'set_staff_role')",
        "if(name==='im_inbox')return {data:[{room:'s:parent-1',category:'support',title:'Client',aliases:[],latest:0,unread:0}],error:null};if (name === 'set_staff_role')",
      ),
    }),
  )
  await page.goto('/settings')
  const password = page.locator('#current-pwd')
  await expect(password).toHaveCSS('font-size', '16px')
  await password.tap()
  await expect(password).toBeFocused()

  await page.locator('.chat-fab').tap()
  await page.locator('#global-chat-panel [data-human-room]').first().tap()
  const composer = page.locator('[data-chat-composer]')
  await expect(composer).toHaveCSS('font-size', '16px')
  await expect(composer).toHaveCSS('touch-action', 'pan-x pan-y')
  await composer.tap()
  await expect(composer).toBeFocused()
  await expect.poll(() => page.evaluate(() => window.visualViewport?.scale)).toBe(1)

  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /maximum-scale=1.0.*user-scalable=no/)
  const gestureAllowed = await composer.evaluate((element) =>
    element.dispatchEvent(new Event('gesturestart', { bubbles: true, cancelable: true })),
  )
  expect(gestureAllowed).toBe(false)
})

test('both product stock columns stay clear of the floating chat button', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body:
        uiSupabaseModule +
        `
        records.v_products_with_colors = [{
          product_id: 'stock', category: '12F', model: 'A12F003', image_url: null,
          total_boxes_level1: 736, total_boxes_level2: 157, colors: []
        }]
      `,
    }),
  )
  await page.goto('/admin/products')
  const cells = page.locator('button.catalog-list-cells > .tabular-nums')
  await expect(cells).toHaveCount(2)
  const stock = (await cells.last().boundingBox())!
  const chat = (await page.locator('.chat-fab').boundingBox())!
  expect(stock.x + stock.width).toBeLessThan(chat.x)
})

test('mobile accounts scroll from a row through the last account', async ({ page, browserName }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body:
        uiSupabaseModule +
        "for (let i = 0; i < 20; i++) records.accounts.push({ ...parent, id: 'extra-' + i, account_name: 'Store ' + i })",
    }),
  )
  await page.goto('/admin/accounts')
  const rows = page.locator('[data-row-menu]')
  await expect(rows).toHaveCount(21)
  const list = page.locator('.accounts-list')
  const nav = page.locator('.mobile-nav')
  await expect(nav).toHaveCSS('background-image', /radial-gradient/)
  await expect(list).toHaveCSS('overscroll-behavior-y', 'auto')
  await expect(list).toHaveCSS('overflow-y', 'clip')
  if (browserName === 'chromium') {
    const session = await page.context().newCDPSession(page)
    const { x, y } = await rows.first().evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return { x: rect.left + 10, y: rect.top + 10 }
    })
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (let dy = 20; dy <= 200; dy += 20) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - dy }] })
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(() => page.locator('.accounts-admin-page').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  }
  const chat = page.locator('.chat-fab')
  await expect(chat).toBeInViewport({ ratio: 1 })
  const tail = await page.locator('.accounts-admin-page').evaluate((el) => {
    el.scrollTop = el.scrollHeight
    const bottom = document.querySelector('.mobile-nav')!.getBoundingClientRect().top
    return bottom - el.querySelector('.accounts-list')!.getBoundingClientRect().bottom
  })
  expect(tail).toBeGreaterThanOrEqual(0)
  expect(tail).toBeLessThanOrEqual(16)
  await expect(nav).toHaveCSS('background-image', 'none')
  await expect(rows.last()).toBeInViewport({ ratio: 1 })
  const last = (await rows.last().boundingBox())!
  const fab = (await chat.boundingBox())!
  expect(last.y + last.height <= fab.y || last.x + last.width <= fab.x).toBe(true)
  await rows.last().tap()
  await expect(page.getByRole('menu')).toBeVisible()
})

test('staff access updates remove a protected page without a new session', async ({ page }) => {
  await page.addInitScript(() => Reflect.set(window, '__catalogGuest', true))
  await page.goto('/inventory')
  await expect(page.locator('main')).toContainText('GUEST-STOCK')
  await page.evaluate(() => Reflect.get(window, '__accessChange')({ staff_permissions: ['catalog'] }))
  await expect(page).toHaveURL(/\/catalog$/)
  await expect(page.locator('main')).not.toContainText('GUEST-STOCK')
  await expect(page.locator('a[href="/inventory"]')).toHaveCount(0)
  await page.evaluate(() => Reflect.get(window, '__accessChange')({ staff_permissions: null }))
  await expect(page.locator('nav.mobile-nav a[href="/inventory"]')).toBeVisible()
  await page.locator('nav.mobile-nav a[href="/inventory"]').click()
  await expect(page.locator('main')).toContainText('GUEST-STOCK')
  await page.evaluate(() => {
    Reflect.get(window, '__accessChange')({ staff_permissions: ['products'] }, false)
    window.dispatchEvent(new Event('online'))
  })
  await expect(page).toHaveURL(/\/guest\/products$/)
  await expect(page.getByText('GUEST-001').first()).toBeVisible()
})
test('admin loses management and then switches to guest live', async ({ page }) => {
  const body = uiSupabaseModule.replace(
    'users: [admin, guest, testCustomer]',
    "users: [admin, guest, testCustomer, {...guest,id:'admin-2',role:'admin',full_name:'Test Admin'}]",
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/settings/permissions')
  const member = page.getByRole('combobox', { name: '团队成员' })
  await member.click()
  await page.getByRole('option', { name: /Test Admin/ }).click()
  await expect(page.locator('fieldset').getByRole('checkbox')).toHaveCount(14)
  await expect(page.getByRole('checkbox', { name: '编辑员工资料' })).toBeVisible()
  await page.evaluate(() => Reflect.get(window, '__accessChange')({ is_super_admin: false, staff_permissions: [] }))
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await page.evaluate(() => Reflect.get(window, '__accessChange')({ role: 'guest', staff_permissions: ['catalog'] }))
  await expect(page).toHaveURL(/\/catalog$/)
  await page.evaluate(() =>
    Reflect.get(window, '__accessChange')({ role: 'admin', staff_permissions: ['catalog', 'checkout'] }),
  )
  await expect(page.getByRole('button', { name: /购物车/ }).first()).toBeVisible()
  await page.evaluate(() => Reflect.get(window, '__accessChange')({ staff_permissions: ['catalog'] }))
  await expect(page.getByRole('button', { name: /购物车/ })).toHaveCount(0)
  await expect(page).toHaveURL(/\/catalog$/)
})

test('staff permission skeleton and member selector fit settings tabs', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const mock = uiSupabaseModule
    .replace(
      'if(ids)rows=',
      `
    if (ids) await new Promise(resolve=>{window.__finishStaffRead=resolve})
    if(ids)rows=`,
    )
    .replace(
      'users: [admin, guest, testCustomer]',
      "users: [admin, guest, testCustomer, {...guest,id:'admin-2',role:'admin',full_name:'Test Admin'}]",
    )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/settings/permissions')
  await page.waitForFunction(() => Reflect.has(window, '__finishStaffRead'))
  const main = page.locator('main')
  await expect(main.locator('section[aria-busy=true]')).toBeVisible()
  await expect(main.getByRole('checkbox')).toHaveCount(0)
  await page.evaluate(() => Reflect.get(window, '__finishStaffRead')())
  const picker = main.getByRole('combobox', { name: '团队成员' })
  await expect(picker).toContainText('Dilshod')
  await picker.click()
  await expect(page.getByRole('listbox')).toBeInViewport({ ratio: 1 })
  await page.getByRole('option', { name: /Test Admin/ }).click()
  await expect(picker).toContainText('Test Admin')
  await expect(page.getByRole('checkbox', { name: '修改产品图片' })).toBeEnabled()
  for (const label of ['员工账号管理', '测试客户账户']) {
    await main.getByRole('link', { name: label, exact: true }).click()
    await expect(main.locator('.tile-pull')).toHaveCount(1)
    await expect(main.getByRole('button', { name: '刷新' })).toHaveCount(0)
    await expect(main.getByText(label, { exact: true })).toHaveCount(1)
    await expect(main.locator('.page-description')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  }
})
