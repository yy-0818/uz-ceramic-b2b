import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
test('order and inventory filters recover from no matches without horizontal overflow', async ({
  page,
  baseURL,
  isMobile,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocks only')
  await page.setViewportSize({ width: isMobile ? 320 : 1366, height: 840 })
  await page.addInitScript((mobile) => {
    localStorage.setItem('app:theme', mobile ? 'dark' : 'light')
    localStorage.setItem('app:locale', mobile ? 'ru' : 'zh')
  }, isMobile)
  const mock = uiSupabaseModule
    .replace(
      'function from(table) {',
      `
 records.orders=['invoicing','signed'].map((invoice,i)=>({id:'tp'+i,order_no:'2026-12-21-00'+i,account_id:parent.id,account:parent,status:'pending',created_at:now,items:[],ledger_progress:{status:'accounted',revision:1,doc:'S-00'+i,invoice}}))
 function from(table) {`,
    )
    .replace(
      'window.__directoryCalls =',
      `if(body.action==='inventory')return {data:{rows:[{model:'A12F',physical:12000,held:145,pending:500,available:11355}]},error:null};window.__directoryCalls =`,
    )
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  for (const [route, content] of [
    ['/orders?tab=platform', '2026-12-21-001'],
    ['/inventory', 'A12F'],
  ]) {
    await page.goto(route!)
    const main = page.locator('main')
    const result = main.getByText(content!, { exact: true }).filter({ visible: true }).first()
    await expect(result).toBeVisible()
    await page.screenshot({
      path: '/tmp/tp2-' + (isMobile ? 'mobile' : 'desktop') + route!.slice(1) + '.png',
      scale: 'css',
    })
    const input = main.getByRole('searchbox')
    await input.fill('no-match-998')
    const reset = main.getByRole('status').getByRole('button')
    await expect(reset).toBeVisible()
    await expect(result).not.toBeVisible()
    await reset.click()
    await expect(input).toHaveValue('')
    await expect(result).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  }
})
