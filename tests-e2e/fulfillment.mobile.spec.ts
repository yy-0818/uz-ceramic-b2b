import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
for (const [role, lang, phase] of [
  ['admin', 'zh', 'rejected'],
  ['parent', 'zh', 'signing'],
  ['child', 'ru', 'signed'],
  ['clerk', 'uz', 'void'],
  ['legacy', 'en', 'legacy'],
] as const) {
  test('fulfillment ' + role, async ({ page, baseURL, isMobile }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    await page.setViewportSize({ width: isMobile ? 390 : 1366, height: isMobile ? 844 : 930 })
    await page.addInitScript(
      ({ role, lang }) => {
        localStorage.setItem('app:locale', lang)
        localStorage.setItem('app:theme', role === 'child' || role === 'parent' ? 'dark' : 'light')
      },
      { role, lang },
    )
    const body = uiSupabaseModule
      .replace(
        'function from(table) {',
        `
admin.role='${role === 'parent' || role === 'child' ? 'customer' : 'admin'}'
admin.is_super_admin=${role === 'admin' || role === 'legacy'}
admin.is_clerk=${role === 'clerk'}
if(admin.is_clerk)admin.staff_permissions=['orders']
admin.account_id=${role === 'child' ? 'sub' : 'parent'}.id
sub.can_view_prices=false
const progress={doc:'XSCK-012',invoice:'signed',revision:2,status:'shipped',shipped_at:now}
records.child_orders=records.orders=[{id:'NEW-ORDER',order_no:'TP-20261220-001',account_id:parent.id,sub_account_id:sub.id,account:parent,sub_account:sub,status:'shipped',ledger_progress:progress,created_at:now,shipped_at:now,currency:'USD',items:[{id:'i',model:'A60F101',product_id:'p0',product:{model:'A60F101',category:'60F'},unit_price:null,line_total:null,stock_level:1,color_code:'D8',boxes:100,m2_per_box:1.44,m2_total:144}]}]
function from(table) {`,
      )
      .replace(
        "if (name === 'catalog_compact')",
        `if(name==='trade_book')return {data:{scope:'demo',rev:1,body:null,main:true}};if(name==='ledger_order_status')return {data:{tracking:progress,phase:'converted',visible:false,revision:2}}
if (name === 'catalog_compact')`,
      )
      .replace(
        'window.__directoryCalls =',
        `
if(body.fulfillment){
 if('${phase}'==='legacy')return {data:{availability:'legacy'}}
 const refreshed=window.__fresh
 return {data:{availability:'current',snapshot:{name:'Atlas · Samarkand',customer:71,doc:'XSCK-012',revision:refreshed?4:3,updated:'2026-12-25T10:15:00Z',lines:[{id:'a',model:'A60F101',grade:'L1',color:'D8',boxes:80,${role === 'child' ? '' : "price:9.25,currency:'USD'"}},{id:'b',model:'A60F103',grade:'L1',color:'D7',boxes:20}],returns:[{id:'r',doc:'XSTH-016',model:'A60F101',boxes:3}],invoices:[{id:'old',number:'DX-0161',state:'signed',current:false},{id:'new',number:'DX-0182',state:refreshed?'signed':'${phase}',current:true,replacement:true}]}}}
}
if(body.action==='history')return {data:{accounts:[],more:false,rows:[{customer:71,name:'Atlas',currency:'USD',doc:'XSCK-012',kind:'sale',day:'2026-12-25',boxes:100,sqm:144,lines:[{model:'A60F101',grade:'L1',color:'D8',boxes:100,sqm:144,spec:'600x600'}]}]}}
window.__directoryCalls =`,
      )
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
    if (role === 'admin') await page.clock.install()
    await page.goto('/orders/NEW-ORDER')
    const panel = page.locator('.fulfillment')
    if (phase === 'legacy') {
      await expect(panel).toContainText('revision unverified')
      return
    }
    await expect(panel).toContainText('DX-0182')
    await expect(page.locator('main')).not.toContainText('NaN')
    await expect(panel).toContainText('XSTH-016')
    await expect(panel).toContainText(
      { rejected: '已拒签', signing: '等待签署', signed: 'Подписан', void: 'Bekor qilindi' }[phase],
    )
    if (role === 'child') await expect(panel).not.toContainText('USD')
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    if (process.env.FUL_DIR)
      await page.screenshot({
        path: process.env.FUL_DIR + '/' + role + (isMobile ? '-mobile' : '') + '.png',
        scale: 'css',
      })
    await page.evaluate(() => Object.assign(window, { __fresh: true }))
    if (role === 'admin') await page.clock.fastForward(121000)
    else await panel.getByRole('button').click()
    await expect(panel).toContainText('v4')
    if (role === 'parent') {
      await page.goto('/orders?archive=1')
      const d = page.getByRole('dialog').first()
      await d.getByText('XSCK-012', { exact: true }).click()
      await expect(d.locator('.fulfillment')).toContainText('DX-0182')
      await d.getByRole('button', { name: '再购到新草稿' }).click()
      await expect(page).toHaveURL(/purchase/)
      await expect
        .poll(() =>
          page.evaluate(() =>
            Object.keys(localStorage)
              .filter((x) => x.startsWith('tp:trade:2'))
              .map((k) => localStorage[k])
              .join(''),
          ),
        )
        .toContain('A60F103')
    }
  })
}
