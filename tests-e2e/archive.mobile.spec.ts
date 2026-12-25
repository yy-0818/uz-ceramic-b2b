import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
for (const role of ['admin', 'parent', 'child', 'clerk']) {
  test('historical sales ' + role, async ({ page, baseURL, isMobile }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    await page.setViewportSize({ width: isMobile ? 390 : 1366, height: isMobile ? 844 : 930 })
    await page.addInitScript((role) => {
      localStorage.setItem('app:locale', 'zh')
      localStorage.setItem('app:theme', role === 'child' ? 'dark' : 'light')
      localStorage.setItem('tp:purchase-tour:v1:admin-1', 'seen')
    }, role)
    const mock = uiSupabaseModule
      .replace(
        'function from(table)',
        `
admin.role='${['admin', 'clerk'].includes(role) ? 'admin' : 'customer'}'
admin.is_super_admin=${role === 'admin'}
admin.is_clerk=${role === 'clerk'}
if(admin.is_clerk)admin.staff_permissions=['orders']
admin.account_id=${role === 'child' ? 'sub' : 'parent'}.id
sub.can_view_prices=false
records.v_products_with_colors=[{product_id:'p0',model:'A60F101',category:'60F',conversion_rate:1.44,total_boxes_level1:80,colors:[{stock_level:1,color_code:'D8',boxes:80,boxes_per_pallet:40}]}]
function from(table)`,
      )
      .replace(
        "if(name==='save_workspace')",
        `if(name==='trade_book')return {data:{scope:'demo',rev:1,body:null,main:true},error:null};if(name==='save_workspace')`,
      )
      .replace(
        'window.__directoryCalls =',
        `
if(body.action==='history'){
const rows=['sale','sale','return','pending'].map((kind,i)=>({customer:71,name:'Atlas · Center',currency:'USD',doc:(i===3?'XSDD':'XSCK')+'-2026121'+(8-i)+'-00'+(i+1),origin:i<2?'XSDD-20261216-005':undefined,day:'2026-12-1'+(8-i),kind,plate:'01 A 123 BC',boxes:[40,30,2,12][i],sqm:[57.6,43.2,2.88,17.28][i],lines:[{model:'A60F101',grade:'1级',color:'D8',boxes:[40,30,2,12][i],sqm:[57.6,43.2,2.88,17.28][i],spec:'600×600'}]}))
return {data:{rows:rows.filter(x=>!body.search||x.origin===body.search||body.search==='A60F101'),accounts:[],more:false},error:null}
}
window.__directoryCalls =`,
      )
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body: mock }),
    )
    if (role === 'parent') {
      await page.goto('/workspace')
      await page.getByRole('button', { name: '采购分析', exact: true }).first().click()
      await page.getByRole('button', { name: '历史采购', exact: true }).click()
      await expect(page.locator('.purchases')).toContainText('70 箱')
      if (process.env.FIN_DIR)
        await page
          .locator('.purchases')
          .screenshot({ path: process.env.FIN_DIR + '/stats' + (isMobile ? '-mobile' : '') + '.png', scale: 'css' })
      await page.goto('/catalog?product=p0')
      await page
        .locator('#catalog-specification')
        .getByRole('button', { name: /历史采购/ })
        .click()
      await expect(page.locator('#catalog-specification')).toContainText('70 箱')
      if (process.env.FIN_DIR)
        await page
          .locator('#catalog-specification')
          .screenshot({ path: process.env.FIN_DIR + '/model' + (isMobile ? '-mobile' : '') + '.png', scale: 'css' })
    }
    await page.goto('/orders?archive=1')
    const dialog = page.getByRole('dialog').first()
    await dialog.getByText('XSCK-20261218-001', { exact: true }).click()
    await expect(dialog.getByText('A60F101', { exact: false })).toBeVisible()
    const repeat = dialog.getByRole('button', { name: '再购到新草稿' })
    await expect(repeat).toHaveCount(role === 'clerk' ? 0 : 1)
    if (process.env.FIN_DIR)
      await page.screenshot({
        path: process.env.FIN_DIR + '/archive-' + role + (isMobile ? '-mobile' : '') + '.png',
        scale: 'css',
      })
    if (role === 'parent') {
      await repeat.click()
      await expect(page).toHaveURL(/purchase/)
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('tp:trade:2:admin-1:demo:buy')))
        .toContain('A60F101')
      if (process.env.FIN_DIR)
        await page.screenshot({
          path: process.env.FIN_DIR + '/repeat' + (isMobile ? '-mobile' : '') + '.png',
          scale: 'css',
        })
    } else {
      await dialog.getByText(/来源单号参考/).click()
      await expect(dialog.locator('details').filter({ hasText: 'XSCK-' })).toHaveCount(2)
    }
  })
}

for (const lang of ['en', 'ru', 'uz'])
  test('translated archive ' + lang, async ({ page, baseURL }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    await page.addInitScript((lang) => {
      localStorage.setItem('app:locale', lang)
      localStorage.setItem('app:theme', 'dark')
    }, lang)
    const mock = uiSupabaseModule.replace(
      'window.__directoryCalls =',
      `if(body.action==='history')return {data:{accounts:[],more:false,rows:[{customer:1,name:'Atlas',currency:'USD',kind:'sale',doc:'XSCK-LANG',day:'2026-12-01',boxes:10,sqm:12,lines:[{model:'A12',color:'D1',grade:'1级',boxes:10,sqm:12}]}]}};window.__directoryCalls =`,
    )
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body: mock }),
    )
    await page.goto('/orders?archive=1')
    const d = page.getByRole('dialog').first()
    await d.getByText('XSCK-LANG').click()
    await expect(d).toContainText(/Reorder in new draft|Повторить в черновике|Yangi qoralamaga olish/)
    expect(await d.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  })
