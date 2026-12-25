import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const sample = {
  allowed: true,
  groups: ['West'],
  sheets: [{ no: 11, name: 'North', groups: [{ g: 'GD' }], models: { A100: 1 } }],
  rows: [
    { model: 'B200', auto: false, manual: true, levels: 3, stock_group: 'West', colors: null },
    { model: 'A100', auto: true, manual: true, levels: 1, stock_group: 'West', colors: [['D1', 1, 20, 3]] },
  ],
}
test('inspect sheet grants and switch to a read-only customer projection', async ({ page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 320 : 1440, height: 840 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const mock = uiSupabaseModule.replace(
    'rpc: async (name, args) => {',
    `rpc: async (name, args) => {
if(name==='inspect_inventory') return {data:args.p_account===parent.id?${JSON.stringify(sample)}:{allowed:false},error:null}`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/admin/accounts')
  await page.locator('[data-row-menu]').first().click()
  await page.getByRole('menuitem', { name: '库存权限明细' }).click()
  const dialog = page.getByRole('dialog', { name: /库存权限明细/ })
  await expect(dialog.locator('summary')).toHaveCount(2)
  await dialog.getByRole('button', { name: /North/ }).click()
  await expect(dialog.locator('summary')).toHaveCount(1)
  await dialog.getByRole('button', { name: '模拟客户视角' }).click()
  await expect(dialog.getByText('B200')).toHaveCount(0)
  await expect(dialog.getByText(/North/)).toHaveCount(0)
  await dialog.getByRole('searchbox').fill('D1')
  await dialog.locator('summary').click()
  await expect(dialog.locator('details')).toContainText('23')
  expect(await dialog.locator('.dialog-body').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('account management alone cannot open stock inspection', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const mock = uiSupabaseModule.replace(
    'is_super_admin: !window.__ordinaryAdmin',
    "is_super_admin:false,staff_permissions:['accounts']",
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/admin/accounts')
  await page.locator('[data-row-menu]').first().click()
  await expect(page.getByRole('menu')).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '库存权限明细' })).toHaveCount(0)
})

for (const lang of ['ru', 'uz', 'en']) {
  test('inventory preview fits dark mode ' + lang, async ({ page, isMobile }) => {
    await page.setViewportSize({ width: isMobile ? 320 : 1366, height: 768 })
    await page.addInitScript((l) => {
      localStorage.setItem('app:locale', l)
      localStorage.setItem('app:theme', 'dark')
    }, lang)
    const mock = uiSupabaseModule.replace(
      'rpc: async (name, args) => {',
      `rpc: async (name, args) => {
    if(name==='inspect_inventory') return {data:${JSON.stringify(sample)},error:null}`,
    )
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body: mock }),
    )
    await page.goto('/admin/accounts')
    await page.locator('[data-row-menu]').first().click()
    await page.getByRole('menuitem', { name: /Права на остатки|Ombor ruxsatlari|Inventory permissions/ }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.locator('summary')).toHaveCount(2)
    for (const tab of await dialog.locator('.inspection > div:first-child button[aria-pressed]').all()) {
      await tab.click()
      expect(await dialog.locator('.dialog-body').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
      await expect(dialog).not.toContainText('__MISSING')
    }
  })
}
