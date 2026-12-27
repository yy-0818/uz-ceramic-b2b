import { pullPage } from './support/pagePull'
import guide from '../tests/fixtures/ledger-fulfillment.json' with { type: 'json' }
import { projectFulfillment } from '../supabase/functions/uzi-erp-customers/fulfillment'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
for (const [role, lang, phase] of [
  ['admin', 'zh', 'rejected'],
  ['parent', 'zh', 'signing'],
  ['child', 'ru', 'signed'],
  ['clerk', 'uz', 'void'],
  ['legacy', 'en', 'legacy'],
  ['guide', 'zh', 'guide'],
  ['exceptions', 'zh', 'exceptions'],
  ['inline', 'zh', 'inline'],
] as const) {
  test('fulfillment ' + role, async ({ page, baseURL, isMobile }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    await page.setViewportSize({ width: isMobile ? 390 : 1366, height: isMobile ? 844 : 930 })
    await page.addInitScript(
      ({ role, lang, isMobile }) => {
        localStorage.setItem('app:locale', lang)
        localStorage.setItem(
          'app:theme',
          role === 'child' || role === 'parent' || (isMobile && role === 'guide') ? 'dark' : 'light',
        )
      },
      { role, lang, isMobile },
    )
    const sample = guide[3]!
    const snapshot = projectFulfillment(sample, [sample.customer], { doc: sample.doc, customer: sample.customer }, true)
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
if('${phase}'==='inline' && body.action==='history'){
 if(body.invoiceDocs || body.fulfillment){window.__extraLookup=true;return {data:{}}}
 window.__gridCalls=(window.__gridCalls||0)+1
 return {data:{grid:true,accounts:[],more:false,rows:body.mode==='sales'?[{status:'signing',active:2,signed:1},{status:'signed',active:1,signed:1},{status:'unknown',active:0,signed:0}].map((didox,i)=>({doc:'D'+i,customer:1,kind:'sale',name:'Demo',day:'2026-12-25',didox,lines:[]})).filter(r=>!body.salesGrid.filters.invoice||body.salesGrid.filters.invoice===r.didox.status):[]}}
}
if('${phase}'==='exceptions' && body.action==='history'){
 if(body.invoiceDocs){window.__invoiceDocs=body.invoiceDocs.map(x=>x.doc);return {data:{statuses:[{status:'signing',active:1,signed:0}]}}}
 if(body.fulfillment){window.__detailDoc=body.fulfillment.doc;return {data:{availability:'pending'}}}
 return {data:{accounts:[],more:false,rows:body.mode==='sales'?['S-差价','CASH','EXPORT','PUBLIC','INLINE'].map((doc,i)=>({doc,didox:i===4?{status:'signed',active:1,signed:1}:undefined,customer:i+1,kind:'sale',name:'Demo',day:'2026-12-25',didoxApplicable:i===1||i===2?false:undefined,lines:[]})):[]}}
}
if(body.invoiceDocs)return {data:{statuses:body.invoiceDocs.map(()=>({status:'signed',active:2,signed:2}))}}
if(body.fulfillment){
 if('${phase}'==='legacy')return {data:{availability:'legacy'}}
 if('${phase}'==='guide')return {data:{availability:'current',snapshot:${JSON.stringify(snapshot)}}}
 if(window.__revoked)return {data:{availability:'pending'}}
 const refreshed=window.__fresh
 return {data:{availability:'current',snapshot:{name:'Atlas · Samarkand',customer:71,doc:'XSCK-012',revision:refreshed?4:3,updated:'2026-12-25T10:15:00Z',lines:[{id:refreshed?'new':'a',model:'A60F101',grade:'L1',color:'D8',boxes:refreshed?65:80,${role === 'child' ? '' : "price:9.25,currency:'USD'"}},{id:'b',model:'A60F103',grade:'L1',color:'D7',boxes:20}],returns:[{id:'r',doc:'XSTH-016',model:'A60F101',boxes:3}],invoices:[{id:'old',number:'DX-0161',state:'signed',current:'${role}'==='parent'},{id:'new',number:'DX-0182',state:refreshed?'signed':'${phase}',current:true,replacement:true}]}}}
}
if(body.action==='history' && '${phase}'==='guide' && body.mode==='returns')return {data:{accounts:[],more:false,rows:[{customer:9001,doc:'XSTH-示例-001',name:'示例客户',kind:'return',day:'2026-12-08',boxes:1,sqm:1.44,lines:[]}]}}
if(body.action==='history' && '${phase}'==='guide' && body.mode==='sales')return {data:{accounts:[{id:9001,name:'示例客户'}],more:false,rows:[{customer:9001,doc:'XSCK-示例-003',name:'示例客户',kind:'sale',day:'2026-12-07',boxes:611,sqm:879.84,usd:8789.60,plate:'DEMO',lines:${JSON.stringify(snapshot.lines.map((l) => ({ ...l, spec: '600×600', sqm: +(l.boxes * 1.44).toFixed(2), usd: l.boxes * 1.44 * 9.99 })))}}]}}
if(body.action==='history')return {data:{accounts:[],more:false,rows:[{customer:71,name:'Atlas',currency:'USD',doc:'XSCK-012',kind:'sale',day:'2026-12-25',boxes:100,sqm:144,lines:[{model:'A60F101',grade:'L1',color:'D8',boxes:100,sqm:144,spec:'600x600'}]}]}}
window.__directoryCalls =`,
      )
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
    if (role === 'admin') await page.clock.install()
    if (role === 'parent' || role === 'clerk') {
      await page.goto('/orders')
      await expect(page.getByText('TP-20261220-001', { exact: true }).filter({ visible: true })).toBeVisible()
      const draft = page.getByRole('button', { name: '再购到新草稿' })
      if (role === 'clerk') await expect(draft).toHaveCount(0)
      else {
        await draft.click()
        await expect(page).toHaveURL(/purchase/)
        await expect
          .poll(() => page.evaluate(() => localStorage.getItem('tp:trade:2:admin-1:demo:buy')))
          .toContain('TP-20261220-001')
        const saved = await page.evaluate(() => localStorage.getItem('tp:trade:2:admin-1:demo:buy'))
        expect(saved).toContain('A60F101')
        expect(saved).toContain('"shade":"D8"')
        expect(saved).toContain('"amount":100')
      }
    }
    if (phase === 'inline') {
      await page.goto('/orders?tab=posted')
      const table = page.getByRole('table')
      await expect(table.getByText('1/2')).toBeVisible()
      await expect(table.getByText('已签署')).toBeVisible()
      await table.getByRole('button', { name: 'Didox' }).click()
      await page.getByRole('button', { name: '待核', exact: true }).click()
      await expect(table.locator('tbody')).toHaveCount(1)
      await expect(table.getByText('D2')).toBeVisible()
      expect(await page.evaluate(() => Reflect.get(window, '__gridCalls'))).toBe(2)
      expect(await page.evaluate(() => Reflect.get(window, '__extraLookup'))).toBeUndefined()
      return
    }
    if (phase === 'exceptions') {
      await page.goto('/orders?tab=posted')
      const table = page.getByRole('table')
      await expect(table.getByText('等待签署')).toBeVisible()
      await expect(table.getByText('已签署')).toBeVisible()
      expect(await page.evaluate(() => Reflect.get(window, '__invoiceDocs'))).toEqual(['PUBLIC'])
      for (const doc of ['S-差价', 'CASH', 'EXPORT']) {
        await expect(table.locator('tbody').filter({ hasText: doc }).locator('td:nth-child(2)')).toHaveText('—')
      }
      await table.getByText('S-差价', { exact: true }).click()
      await expect(table.locator('td[colspan]')).toHaveCount(0)
      expect(await page.evaluate(() => Reflect.get(window, '__detailDoc'))).toBeUndefined()
      await table.getByRole('button', { name: 'Didox' }).click()
      await page.getByRole('button', { name: '不适用', exact: true }).click()
      await expect(table.locator('tbody')).toHaveCount(3)
      return
    }
    if (phase === 'guide') {
      await page.goto('/orders')
      await expect(page.getByRole('button', { name: '平台订单', exact: true })).toHaveAttribute('aria-pressed', 'true')
      await page.getByRole('button', { name: '销售与退货' }).click()
      await expect(page.getByRole('table')).toBeVisible()
      await expect(page.getByRole('button', { name: '全部子账户' })).toHaveCount(0)
      const table = page.getByRole('table')
      await expect(table.getByText(/已签署/)).toBeVisible()
      await expect(table.getByText('2/2')).toBeVisible()
      await expect(page.locator('.fulfillment')).toHaveCount(0)
      if (process.env.FUL_DIR)
        await page.screenshot({
          animations: 'disabled',
          path: process.env.FUL_DIR + '/grid' + (isMobile ? '-mobile' : '') + '.png',
          scale: 'css',
        })
      const viewport = table.locator('..')
      const height = await viewport.evaluate((el) => el.clientHeight)
      await page.setViewportSize({ width: isMobile ? 390 : 1366, height: 650 })
      await expect.poll(() => viewport.evaluate((el) => el.clientHeight)).toBeLessThan(height)
      await page.setViewportSize({ width: isMobile ? 390 : 1366, height: isMobile ? 844 : 930 })
      await table.getByRole('button', { name: '单号' }).click()
      const menu = page.getByRole('dialog')
      await menu.getByRole('searchbox').fill('003')
      await menu.getByText(sample.doc, { exact: true }).click()
      await expect(table.locator('tbody')).toHaveCount(1)
      await page.getByRole('button', { name: /单号.*003/ }).click()
      await expect(table.locator('tbody')).toHaveCount(2)
      await table.getByRole('button', { name: 'Didox' }).click()
      await page.getByRole('dialog').getByRole('button', { name: '已签署' }).click()
      await expect(table.getByText('XSTH-示例-001', { exact: true })).toHaveCount(0)
      await page.getByRole('button', { name: '清除筛选', exact: true }).click()
      await table.getByRole('button', { name: '箱数' }).click()
      await page.getByRole('dialog').getByText('降序').click()
      await expect(table.locator('tbody tr').first()).toContainText('202')
      await page.getByRole('button', { name: '清除筛选', exact: true }).click()
      await page.getByText(sample.doc, { exact: true }).click()
    } else await page.goto('/orders/NEW-ORDER')
    const panel = page.locator('.fulfillment')
    if (phase === 'guide') {
      await expect(panel).toHaveCount(0)
      await expect(page.locator('tbody button, tbody [aria-expanded]')).toHaveCount(0)
      await expect(page.getByRole('button', { name: '再购到新草稿' })).toHaveCount(0)
      await expect(page.locator('.history-scroll')).toContainText('9.99 USD')
      await expect(page.locator('.history-scroll')).not.toContainText('NaN')
      await expect(page.getByRole('button', { name: '销售与退货', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      await page.getByRole('button', { name: '更多筛选' }).click()
      await page.getByRole('button', { name: '近 7 天' }).click()
      await expect(page.getByRole('button', { name: /\d{4}-\d{2}-\d{2} –/ })).toBeVisible()

      await expect(page.getByText('XSTH-示例-001', { exact: true })).toBeVisible()
      await expect(page.getByText(sample.doc, { exact: true })).toBeVisible()
      return
    }
    if (phase === 'legacy') {
      await expect(page.locator('main')).toContainText('TP-20261220-001')
      await expect(panel).toHaveCount(0)
      return
    }
    await expect(panel).toContainText('DX-0182')
    await expect(panel).not.toContainText('最新履约')
    await expect(page.locator('main')).not.toContainText('NaN')
    await expect(panel).toContainText('XSTH-016')
    await expect(panel).toContainText('100 → 80')
    if (process.env.FUL_DIR)
      await panel.screenshot({
        path: process.env.FUL_DIR + '/' + role + '-initial' + (isMobile ? '-mobile' : '') + '.png',
        scale: 'css',
      })
    await expect(panel).toContainText(
      { rejected: '已拒签', signing: '等待签署', signed: 'Подписан', void: 'Bekor qilindi' }[phase],
    )
    if (phase === 'signed') {
      await expect(page.locator('main header').first()).not.toContainText('Didox')
      await expect(page.locator('main ol > li').nth(3)).toContainText('Didox подписан')
    }
    if (role === 'child') await expect(panel).not.toContainText('USD')
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    if (process.env.FUL_DIR)
      await page.screenshot({
        path: process.env.FUL_DIR + '/' + role + (isMobile ? '-mobile' : '') + '.png',
        scale: 'css',
      })
    await page.evaluate(() => Object.assign(window, { __fresh: true }))
    if (role === 'admin') await page.clock.fastForward(121000)
    else if (isMobile) {
      await expect(panel.getByRole('button')).toHaveCount(0)
      await pullPage(page)
    } else await panel.getByRole('button').click()
    await expect(panel).toContainText('v4')
    await expect(panel).toContainText('80 → 65')
    const capture = async (label: string) => {
      if (process.env.FUL_DIR)
        await panel.screenshot({
          path: process.env.FUL_DIR + '/' + role + '-' + label + (isMobile ? '-mobile' : '') + '.png',
          scale: 'css',
        })
    }
    await capture('edited')
    await page.evaluate(() => Object.assign(window, { __revoked: true }))
    if (isMobile) await pullPage(page, 'failed')
    else await panel.getByRole('button').click()
    await expect(panel).not.toContainText('DX-0182')
    await expect(panel).not.toContainText('A60F101')
    if (lang === 'zh') await expect(panel).toContainText('履约待核')
    await expect(page.locator('main')).not.toContainText('XSCK-012')
    await expect(page.locator('main')).toContainText('TP-20261220-001')
    await capture('revoked')
    if (role === 'parent') {
      await page.goto('/orders?archive=1')
      const d = page.getByRole('dialog').first()
      await d.getByText('XSCK-012', { exact: true }).click()
      await expect(d.locator('.fulfillment')).toContainText('DX-0182')
      await page.evaluate(() => Object.assign(window, { __revoked: true }))
      await d.getByRole('button', { name: '刷新履约' }).click()
      await expect(d).toContainText('履约待核')
      await expect(d.getByText('XSCK-012', { exact: true })).toHaveCount(0)
      await expect(d.getByRole('button', { name: '再购到新草稿' })).toHaveCount(0)
      await page.reload()
      await d.getByText('XSCK-012', { exact: true }).click()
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
