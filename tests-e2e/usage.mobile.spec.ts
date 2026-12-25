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
    const log = page.locator('button.log-line').first()
    await expect(log).toContainText('iPhone')
    await log.click()
    await expect(page.getByRole('dialog')).toContainText('iPhone')
    await expect(page.getByRole('dialog')).not.toContainText('__MISSING.')
    await page.keyboard.press('Escape')
    await expect(log).toBeVisible()
  })
}

test('account directory fits the viewport and distinguishes checked, expanded and filtered groups', async ({
  page,
  isMobile,
  baseURL,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  const width = isMobile ? 390 : 1440
  await page.setViewportSize({ width, height: isMobile ? 844 : 800 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts.*/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body:
        uiSupabaseModule +
        `for(let i=1;i<30;i++){
 const id='extra-'+i
 records.accounts.push({...parent,id,account_name:'门店 '+String(i).padStart(2,'0')})
 for(let j=0;j<i%5+1;j++)records.accounts.push({...sub,id:id+'-'+j,parent_id:id,account_name:'展厅 '+j})
 }`,
    }),
  )
  await page.goto('/admin/accounts')
  const root = page.locator('.accounts-admin-page')
  const list = root.locator('.accounts-list')
  const row = list.locator('.account-row').first()
  await expect(row).toBeVisible()
  const shot = async (name: string) => {
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.documentElement.scrollHeight <= innerHeight + 1,
        ),
      )
      .toBeTruthy()
    if (process.env.ACCOUNT_SHOTS)
      await page.screenshot({
        path: process.env.ACCOUNT_SHOTS + '/' + name + '-' + width + '.png',
        animations: 'disabled',
        scale: 'css',
      })
  }
  await shot('directory')
  await row.getByRole('checkbox').check()
  await row.locator('.account-toggle').click()
  await expect(row).toHaveClass(/row-open/)
  await expect(row).toHaveClass(/row-selected/)
  await expect(list.locator('.account-children')).toBeVisible()
  await shot('expanded')
  await row.getByRole('checkbox').uncheck()
  if (!isMobile) {
    await list.evaluate((el) => (el.scrollTop = el.scrollHeight))
    await root.locator('.page-number').nth(1).click()
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(0)
  }
  const category = root.locator('button.category-item').nth(2)
  await category.click()
  await expect(category).toHaveAttribute('aria-current', 'page')
  await expect(list.locator('.account-row')).toHaveCount(1)
  await shot('filtered')
})
