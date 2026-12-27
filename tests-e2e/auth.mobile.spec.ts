import { test, expect } from './fixtures'

test('auth pages share the mobile language picker and desktop buttons', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  for (const path of ['/login', '/forgot-password', '/reset-password', '/customer-invite']) {
    await page.goto(path)
    const picker = page.getByRole('combobox', { name: /^(Language|语言|Язык|Til)$/ })
    await expect(picker).toBeVisible()
    await expect(page.getByRole('group', { name: /^(Language|语言|Язык|Til)$/ })).toBeHidden()
    await picker.click()
    await page.getByRole('option', { name: 'English' }).click()
    await expect(picker).toHaveText('English')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  }
  await expect(page.getByText('Activate your account')).toBeVisible()
  await page.getByRole('combobox').click()
  await page.getByRole('option', { name: '中文' }).click()
  await expect(page.getByText('客户账号激活')).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.getByRole('combobox')).toBeHidden()
  await page.getByRole('button', { name: 'English' }).click()
  await expect(page.getByText('Activate your account')).toBeVisible()
})

test('login action stays opaque and changes color when enabled', async ({ page }) => {
  await page.goto('/login')
  const action = page.locator('button[type="submit"]')
  await expect(action).toBeDisabled()
  await expect(action).toHaveCSS('opacity', '1')
  const disabled = await action.evaluate((el) => getComputedStyle(el).backgroundColor)
  await page.locator('input[type="email"]').fill('test@example.com')
  await page.locator('input[type="password"]').fill('Example1234')
  await expect(action).toBeEnabled()
  await expect(action).toHaveCSS('opacity', '1')
  await expect(action).not.toHaveCSS('background-color', disabled)
})
