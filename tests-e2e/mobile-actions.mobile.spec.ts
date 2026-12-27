import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
import { toolbarAction } from './support/toolbar'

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
