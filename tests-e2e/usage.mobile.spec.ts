import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
for (const [lang, width] of [
  ['zh', 1440],
  ['ru', 320],
  ['uz', 360],
  ['en', 390],
] as const) {
  test('account usage ' + lang, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 })
    await page.addInitScript((l) => localStorage.setItem('app:locale', l), lang)
    const body = uiSupabaseModule.replace(
      'rpc: async (name, args) => {',
      `rpc: async(name,args)=>{
 if(name==='account_usage')return {data:args.mode==='history'?[{uid:'user',started:now,device:'iPhone'}]:[{id:'user',account_id:parent.id,email:'long-address-for-mobile-check@example.org',seen:now,days:{0:3},device:'iPhone',page:'inventory',recent:[{at:now,page:'inventory'}]},{id:'child',account_id:sub.id,email:'child@example.org',days:{}}]}
 `,
    )
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body }),
    )
    await page.goto('/admin/accounts')
    const tabs = page.locator('.accounts-main > nav').first().locator('button')
    await tabs.nth(1).click()
    const group = page.locator('.groupRow').first()
    await expect(group).toContainText('50%')
    const filters = page.locator('.filters [role=combobox]')
    await expect(filters).toHaveCount(3)
    for (const trigger of await filters.all()) {
      await trigger.click()
      const menu = page.getByRole('listbox')
      await expect(menu).toBeVisible()
      await expect(menu).toBeInViewport({ ratio: 0.98 })
      await page.keyboard.press('Escape')
      await expect(menu).toBeHidden()
    }
    await group.click()
    await expect(page.getByText('child@example.org')).toBeVisible()
    await page.getByText('long-address-for-mobile-check@example.org').click()
    await expect(page.getByRole('dialog')).toContainText('iPhone')
    await expect(page.locator('body')).not.toContainText('__MISSING.')
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll('.usage,.dialog-body,html')].every((e) => e.scrollWidth <= e.clientWidth + 1),
      ),
    ).toBeTruthy()
    await page.keyboard.press('Escape')
    await tabs.nth(2).click()
    await expect(page.locator('.usage').first()).toContainText('iPhone')
  })
}
