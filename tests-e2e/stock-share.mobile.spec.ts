import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

for (const role of ['admin', 'customer', 'fin_customer']) {
  test(role + ' daily receipts and mobile layout', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
    const mock = uiSupabaseModule.replace("role: 'admin'", `role: '${role}'`).replace(
      'window.__directoryCalls =',
      `
 if(body.action==='stock-share'){
 const items=[{model:'A12F005',color:'D1',level:1,boxes:100}]
 const sheets=admin.role==='admin'?[{no:1,name:'West',grps:[{g:'Group',lv:'2级'}],parents:['W'],items,count:1,second:100}]:[{items}]
 return {data:{day:body.day,sheets:body.day==='2025-01-01'?[]:sheets},error:null}
 }
 window.__directoryCalls =`,
    )
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({ contentType: 'application/javascript', body: mock }),
    )
    if (role === 'admin') {
      await page.goto('/admin/assign')
      await expect(page.getByText('2级', { exact: true })).toBeVisible()
      await page.getByText('额外自定义分配').click()
      await expect(page.getByText('库存白名单分配')).toBeVisible()
      await page.locator('main a[href="/receipts"]').click()
    } else await page.goto('/receipts')
    await expect(page.locator('main tbody')).toContainText('A12F005')
    await expect(page.locator('main tbody')).toContainText('D1')
    if (role !== 'admin') await expect(page.locator('main')).not.toContainText('West')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await page.locator('input[type=date]').fill('2025-01-01')
    await expect(page.getByText('当天暂无匹配的入库')).toBeVisible()
  })
}
