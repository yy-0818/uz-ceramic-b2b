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

test('repeated navigation from a fragment page through More never leaves content or pointer locks behind', async ({
  page,
}) => {
  const warnings: string[] = []
  page.on('console', (message) => {
    if (message.text().includes('non-element root')) warnings.push(message.text())
  })
  await page.goto('/admin/accounts/import')
  for (let round = 0; round < 3; round++) {
    await expect(page.getByText('客户档案库导入', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '更多', exact: true }).tap()
    const more = page.getByRole('dialog')
    await more.getByRole('button', { name: '员工账号管理', exact: true }).tap()
    await expect(page.getByRole('button', { name: '新建员工', exact: true })).toBeVisible()
    await expect(more).toBeHidden()
    await expect(page.locator('body')).not.toHaveCSS('pointer-events', 'none')
    await page
      .getByRole('navigation', { name: 'Mobile navigation' })
      .getByRole('link', { name: '账号', exact: true })
      .tap()
    await page.getByRole('button', { name: /上传档案库/ }).tap()
  }
  expect(warnings).toEqual([])
})

test('mobile dialogs avoid autofocus keyboards, resize with the visible viewport and release locks on Back', async ({
  page,
}) => {
  await page.goto('/admin/accounts')
  await page.getByRole('button', { name: '新建主账号', exact: true }).tap()
  let dialog = page.getByRole('dialog', { name: '新建主账号', exact: true })
  await expect(dialog).toBeFocused()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '更多', exact: true }).tap()
  await page.getByRole('dialog').getByRole('button', { name: '员工账号管理', exact: true }).tap()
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
  await expect(page.getByRole('button', { name: '新建主账号', exact: true })).toBeVisible()
  await expect(page.locator('body')).not.toHaveCSS('pointer-events', 'none')
  await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden')
})

test('header, account page and dialog fit narrow phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/admin/accounts')
  await expect(page.locator('header [data-locale-menu]')).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByRole('button', { name: '新建主账号', exact: true }).tap()
  const dialog = page.getByRole('dialog', { name: '新建主账号', exact: true })
  const box = await dialog.boundingBox()
  expect(box!.x).toBeGreaterThanOrEqual(12)
  expect(box!.x + box!.width).toBeLessThanOrEqual(308)
  expect(box!.height).toBeLessThanOrEqual(544)
  await expect(dialog).toHaveCSS('opacity', '1')
  await page.screenshot({ path: '/tmp/uz-ceramic-mobile-dialog-320.png' })
})

test('ERP import confirms replacement explicitly and displays archive counts', async ({ page }) => {
  await page.unroute(/\/src\/lib\/supabase\.ts(?:\?.*)?$/)
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body:
        uiSupabaseModule +
        `
      supabase.functions = { invoke: async (name, { body }) => {
        window.__syncActions = [...(window.__syncActions || []), body]
        return body.action === 'replace'
          ? { data: { result: { parentsAdded: 0, subsAdded: 0, subsUpdated: 1, accountsArchived: 3, mappingsAdded: 0 } }, error: null }
          : { data: { snapshot: 'verified-preview', count: 1, customers: [{ id: '20000000-0000-4000-8000-000000000001', category: 'New category', customer_name: 'New customer', tax_number: '123', account_level: 1, is_active: true }] }, error: null }
      } }
    `,
    }),
  )
  await page.goto('/admin/accounts/import')
  await page.getByRole('button', { name: '从 UziERP 同步', exact: true }).tap()
  await expect(page.getByRole('note')).toContainText('多余账号将停用')
  await page.getByRole('button', { name: '确认覆盖同步 1 个客户', exact: true }).tap()
  await expect(page.getByText('多余账号停用隐藏', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as any).__syncActions)).toEqual([
    {},
    { action: 'replace', snapshot: 'verified-preview' },
  ])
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
  await page.getByRole('checkbox', { name: '显示 UziERP 同步停用的旧账号' }).check()
  await expect(page.getByText('Tashkent Ceramics', { exact: true }).first()).toBeVisible()
})
