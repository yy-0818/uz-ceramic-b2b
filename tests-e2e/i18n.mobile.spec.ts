import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

test('login switches to English and keeps it after reload at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route('**/auth/v1/**', (route) => route.fulfill({ status: 401, json: {} }))
  await page.goto('/login')
  const picker = page.getByRole('combobox', { name: /^(Language|语言|Язык|Til)$/ })
  await picker.click()
  await page.getByRole('option', { name: 'English' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('button[type=submit]')).toHaveText('Log in')
  await page.reload()
  await expect(page.locator('button[type=submit]')).toHaveText('Log in')
  await expect(picker).toHaveText('English')
  await picker.click()
  await expect(page.getByRole('option')).toHaveText(['Русский', 'Oʻzbekcha', 'English', '中文'])
  await expect(page.getByRole('group', { name: /^(Language|语言|Язык|Til)$/ })).toBeHidden()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

for (const lang of ['ru', 'uz', 'en'] as const) {
  test(`${lang} mobile account page and language menu fit at 360px`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await page.addInitScript((locale) => localStorage.setItem('app:locale', locale), lang)
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({ contentType: 'application/javascript', body: uiSupabaseModule }),
    )
    await page.goto('/admin/accounts')
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await page.locator('[data-locale-menu]').click()
    await expect(page.getByRole('menuitemradio', { name: /EN English/ })).toBeVisible()
    await page.getByRole('menuitemradio', { name: /EN English/ }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Accounts')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await expect(page.locator('body')).not.toContainText('__MISSING.')
  })
}

test('password recovery shares the login layout and locale at narrow widths', async ({ page }) => {
  await page.route('**/auth/v1/**', (route) => route.fulfill({ status: 401, json: {} }))
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/forgot-password')
  const picker = page.getByRole('combobox', { name: /^(Language|语言|Язык|Til)$/ })
  await picker.click()
  await page.getByRole('option', { name: 'English' }).click()
  await expect(page.locator('.showroom .login-glass #recovery-email')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
