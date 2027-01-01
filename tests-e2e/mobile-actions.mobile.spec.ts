import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
import { toolbarAction } from './support/toolbar'
import type { Locator } from '@playwright/test'

async function expectTappable(menu: Locator) {
  await expect(menu).toBeVisible()
  await expect
    .poll(() =>
      menu.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const actions = [...el.querySelectorAll<HTMLElement>('button:enabled, a[href], [role="menuitem"]')]
        return (
          box.left >= 11 &&
          box.top >= 11 &&
          box.bottom <= innerHeight - 11 &&
          box.right <= innerWidth - 11 &&
          el.scrollWidth <= el.clientWidth + 1 &&
          el.scrollHeight <= el.clientHeight + 1 &&
          actions.length > 0 &&
          actions.every((action) => {
            const r = action.getBoundingClientRect()
            return r.height >= 43 && action.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
          })
        )
      }),
    )
    .toBe(true)
}

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Mocked local UI only')
  await page.setViewportSize({ width: 320, height: 640 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: uiSupabaseModule }),
  )
})

for (const locale of ['zh', 'ru', 'uz', 'en']) {
  test('mobile action menus fit narrow screens in ' + locale, async ({ page }) => {
    await page.addInitScript((language) => {
      localStorage.setItem('app:locale', language)
      localStorage.setItem('app:theme', language === 'ru' ? 'dark' : 'light')
    }, locale)
    for (const [path, scope, count] of [
      ['/admin/products', '.catalog-tools', 3],
      ['/admin/accounts', '.account-toolbar', 3],
      ['/orders?tab=platform', '.order-tools', 2],
      ['/settings/test-customers', 'main', 2],
    ] as const) {
      await page.goto(path)
      const trigger = page.locator(scope + ' .mobile-more')
      await expect(trigger).toHaveCSS('width', '44px')
      await expect(trigger).toHaveCSS('height', '44px')
      if (path === '/settings/test-customers') {
        const scopeButton = trigger.locator('..').locator('button').first()
        expect(await scopeButton.evaluate((button) => button.scrollWidth <= button.clientWidth + 1)).toBeTruthy()
      }
      await trigger.click()
      const menu = page.locator('.mobile-actions')
      await expect(menu).toBeInViewport({ ratio: 0.99 })
      const items = menu.locator('button, a')
      await expect(items).toHaveCount(count)
      expect(
        await items.evaluateAll((nodes) =>
          nodes.every(
            (el) =>
              el.clientWidth >= 44 &&
              el.clientHeight >= 44 &&
              el.clientWidth >= el.scrollWidth - 1 &&
              el.textContent?.trim(),
          ),
        ),
      ).toBeTruthy()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
      await page.keyboard.press('Escape')
      await expect(menu).toBeHidden()
    }
  })
}

test('catalog retains active filters and restores desktop controls on resize', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.goto('/admin/products')
  const qualityButton = page.getByRole('button', { name: /资料待完善/ })
  const qualityFilter = page.getByRole('checkbox', { name: /资料待完善/ })
  await expect(page.locator('.collection > :first-child')).toHaveClass(/collection-cover/)
  await expect(qualityButton).toHaveCount(0)
  await page.getByRole('button', { name: '筛选' }).click()
  await qualityFilter.check()
  await page.getByRole('button', { name: '完成' }).click()
  await expect(page.getByRole('button', { name: /筛选/ })).toContainText('1')
  await toolbarAction(page, '图册', '.catalog-tools')
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.locator('.mobile-actions')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '图册', exact: true })).toBeVisible()
  await expect(qualityButton).toHaveCount(0)
  await page.getByRole('button', { name: /筛选/ }).click()
  await expect(qualityFilter).toBeChecked()
  await qualityFilter.uncheck()
  await page.getByRole('button', { name: '完成' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.catalog-tools').getByRole('button', { name: '筛选', exact: true })).toBeVisible()
  await expect(page.locator('.catalog-tools .mobile-more')).toHaveAttribute('aria-expanded', 'false')
})

test('guest menu keeps layouts and excludes upload and data maintenance', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('app:locale', 'zh')
    Reflect.set(window, '__catalogGuest', true)
  })
  await page.goto('/guest/products')
  const gallery = await toolbarAction(page, '图册', '.catalog-tools')
  await expect(page.locator('.mobile-actions button')).toHaveCount(2)
  await expect(page.getByRole('button', { name: /批量导入/ })).toHaveCount(0)
  await gallery.click()
  await expect(page.locator('.mobile-actions')).toBeHidden()
  await page.getByRole('button', { name: '筛选' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /资料待完善/ })).toHaveCount(0)
})

test('staff actions keep destructive changes behind confirmation', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.goto('/settings/staff')
  await expect(page.getByRole('button', { name: /更多.*Admin User/ })).toHaveCount(0)
  const trigger = page.getByRole('button', { name: /更多.*Dilshod/ })
  await trigger.click()
  await page.getByRole('button', { name: /移除账号/ }).click()
  const dialog = page.getByRole('dialog', { name: '移除账号' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeVisible()
})

test.describe('touch actions in short viewports', () => {
  test.use({ hasTouch: true })
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 320 })
    await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  })

  test('finder actions survive rotation and the last item opens the showcase', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto('/catalog?hub=find')
    const trigger = page.locator('.finder .mobile-more')
    await trigger.tap()
    const menu = page.getByRole('dialog', { name: '更多' })
    await expectTappable(menu)
    await page.setViewportSize({ width: 568, height: 320 })
    await expectTappable(menu)
    await menu.getByRole('button', { name: '展示模式' }).tap()
    await expect(menu).toBeHidden()
    await expect(page.locator('dialog.showcase')).toBeVisible()
  })

  test('account row actions remain accessible in a nested scrolling panel', async ({ page }) => {
    await page.goto('/admin/accounts')
    await expect(page.locator('.mobile-nav a[href="/chat"]')).toBeVisible()
    await page.locator('.chat-fab').tap()
    await expect(page.locator('#global-chat-panel')).toBeVisible()
    await page.locator('#global-chat-panel header button').first().tap()
    await expect(page.locator('.chat-fab')).toBeVisible()
    await page.locator('[data-row-menu]').first().tap()
    const menu = page.getByRole('menu')
    await expectTappable(menu)
    await menu.getByRole('menuitem', { name: '编辑登录设置' }).tap()
    await expect(page.getByRole('dialog', { name: /编辑登录设置/ })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('body')).not.toHaveCSS('pointer-events', 'none')
  })

  test('custom navigation keeps chat on the right edge above the tabs and clear of row actions', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem(
        'tileport:nav:admin-1',
        JSON.stringify(['/admin/products', '/admin/accounts', '/inventory']),
      ),
    )
    const width = 320
    await page.setViewportSize({ width, height: 568 })
    for (const path of ['/admin/accounts', '/settings/staff', '/settings/test-customers']) {
      await page.goto(path)
      const chat = page.locator('.chat-fab')
      await expect(chat).toBeInViewport({ ratio: 1 })
      const fab = (await chat.boundingBox())!
      const nav = (await page.locator('.mobile-nav').boundingBox())!
      expect(nav.x).toBeGreaterThanOrEqual(12)
      expect(nav.x).toBeLessThanOrEqual(16)
      expect(nav.x + nav.width / 2).toBeCloseTo(width / 2, 0)
      expect(fab.x + fab.width).toBeCloseTo(width, 0)
      expect(fab.y + fab.height).toBeLessThan(nav.y)
      const trigger = page.locator('[data-row-menu], main .mobile-more').last()
      const button = (await trigger.boundingBox())!
      expect(button.x + button.width).toBeLessThanOrEqual(fab.x)
      await trigger.tap()
      await expect(page.locator('.menu-surface')).toBeVisible()
      await page.keyboard.press('Escape')
    }
    await page.locator('.chat-fab').tap()
    await expect(page.locator('#global-chat-panel')).toBeVisible()
  })

  test('scrolling the active staff row away dismisses the menu without snapping back', async ({ page }) => {
    await page.goto('/settings/staff')
    const trigger = page.getByRole('button', { name: /更多.*Dilshod/ })
    await trigger.tap()
    const menu = page.getByRole('dialog', { name: /更多.*Dilshod/ })
    await expectTappable(menu)
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await expect(trigger).not.toBeInViewport()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await expect(menu).toHaveCount(0)
    await trigger.scrollIntoViewIfNeeded()
    await expect(menu).toHaveCount(0)
    await trigger.tap()
    await expectTappable(menu)
    await menu.getByRole('button', { name: /移除账号/ }).tap()
    await expect(page.getByRole('dialog', { name: '移除账号' })).toBeVisible()
  })

  for (const [path, action] of [
    ['/purchase', '装车参考'],
    ['/sales', '门店设置'],
  ] as const) {
    test(path + ' actions open at first render, dismiss and reopen', async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('tp:purchase-tour:v1:admin-1', 'seen'))
      const mock =
        uiSupabaseModule.replace(
          "if(name==='save_workspace')",
          "if(name==='trade_book')return {data:{scope:'demo',main:true,rev:0}};if(name==='save_workspace')",
        ) + "\nadmin.role='customer';admin.is_super_admin=false"
      await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
        r.fulfill({ contentType: 'application/javascript', body: mock }),
      )
      await page.goto(path)
      const trigger = page.locator('.trade .mobile-more')
      const menu = page.getByRole('dialog', { name: '更多' })
      await trigger.tap()
      await expectTappable(menu)
      await trigger.tap()
      await expect(menu).toBeHidden()
      await trigger.tap()
      await menu.getByRole('button', { name: action }).tap()
      await expect(menu).toBeHidden()
      await expect(page.locator('.trade dialog[open]')).toContainText(action)
    })
  }
})
