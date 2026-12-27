import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

for (const role of ['admin', 'customer', 'fin_customer', 'child']) {
  test('inventory and reservations for ' + role, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
    const mock = uiSupabaseModule
      .replace(
        'function from(table)',
        `
 admin.role='${role === 'child' ? 'customer' : role}'
 admin.account_id=${role === 'child' ? 'sub' : 'parent'}.id
 records.customer_group_mappings=[{account_id:parent.id,is_active:true,customer_group:'G'}]
 records.products=[{id:'1',stock_group:'G'},{id:'2',stock_group:'G'},{id:'3',stock_group:'I'}]
 records.v_products_with_colors=[{product_id:'3',model:'I36E406',total_boxes_level1:71,total_boxes_level2:0},{product_id:'1',model:'A12F',category:'12F',total_boxes_level1:25791,total_boxes_level2:2683,colors:[{color_code:'D1',stock_level:1,boxes:25791,reserved_boxes:${role === 'child' ? 0 : 21115}}]},{product_id:'2',model:'B60F',category:'60F',total_boxes_level1:0,total_boxes_level2:0,colors:null}]
 records.customer_report_inventory=records.v_products_with_colors.filter(p=>p.product_id!=='3')
 function from(table)`,
      )
      .replace(
        'window.__directoryCalls =',
        `
 if(body.action==='inventory')return {data:{rows:[{model:'A12F',series:'12F',group:'West',physical:100,held:45,pending:5,available:50,first:50,heldByGrade:{first:45},shades:[{code:'D1',boxes:50}]},{model:'B60F',series:'60F',available:8,physical:8}]},error:null}
 if(body.action==='reservations')await new Promise(resolve=>setTimeout(resolve,600))
 if(body.action==='reservations')return {data:{rows:[{model:'A12F',grade:'1级',color:'D1',date:'2026-12-18',boxes:21115,customer:'Private',no:'R01'}]},error:null}
 window.__directoryCalls =`,
      )
    const scoped = mock.replace(
      'rpc: async (name, args) => {',
      "rpc: async (name,args)=>{if(name==='reservation_ordering_enabled')return {data:true};if(name==='reservation_priority')return {data:args.p_first??false};if(name==='child_inventory_access')return {data:{parent:parent.id,child:sub.id,inventory:true,reservations:false}}",
    )
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body: scoped }),
    )
    await page.goto('/inventory' + (role === 'child' ? '?tab=reserved' : ''))
    const main = page.locator('main')
    await expect(main.locator('.stock-list > li')).toHaveCount(role === 'admin' ? 2 : 1)
    const list = main.locator('.stock-list')
    const toggle = list.locator('button').first()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(list).not.toContainText('D1')
    expect((await list.locator('li').first().boundingBox())!.height).toBeLessThanOrEqual(52)
    await toggle.click()
    await expect(list).toContainText('D1')
    await expect(main.locator('table')).toHaveCount(0)
    if (role === 'admin') {
      await expect(list).toContainText('预留箱 45')
      await list.locator('button').last().click()
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await main.getByRole('combobox', { name: '排序' }).click()
      await page.getByRole('option', { name: '可发', exact: true }).click()
      await expect(list.locator('li').first()).toContainText('A12F')
      await main.getByRole('button', { name: /降序/ }).click()
      await expect(list.locator('li').first()).toContainText('B60F')
    } else {
      await expect(main.locator('.stock-list a')).toHaveAttribute('href', /model=A12F/)
    }
    async function checkCompactSummary() {
      for (const [width, height] of [
        [1024, 640],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width, height })
        const sidebar = page.locator('.app-sidebar')
        const card = main.locator('.surface-card').filter({ has: page.locator('table') })
        await expect
          .poll(async () => {
            const left = await sidebar.boundingBox()
            const right = await card.boundingBox()
            return Math.abs(left!.y + left!.height - right!.y - right!.height)
          })
          .toBeLessThan(2)
      }
      for (const width of [320, 390, 360]) {
        await page.setViewportSize({ width, height: 740 })
        await expect(main.locator('.stock-list')).toBeVisible()
        expect(await main.locator('.stock-list').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
        const search = await main.getByRole('searchbox').boundingBox()
        const menu = await main.getByRole('combobox').first().boundingBox()
        expect(Math.abs(search!.y - menu!.y)).toBeLessThan(2)
        const summary = main.locator('.stock-summary')
        const stats = await summary
          .locator('strong')
          .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().top))
        expect(new Set(stats).size).toBe(1)
        expect(await summary.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy()
        expect((await summary.boundingBox())!.height).toBeLessThan(60)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      }
    }
    if (role === 'customer') {
      await expect(main.locator('.stock-summary strong')).toHaveText(['1', '4,676', '2,683', '21,115', '28,474'])
      const priority = main.getByRole('checkbox', { name: '优先使用预留' })
      await priority.check()
      await expect(priority).toBeChecked()
      await priority.uncheck()
      await checkCompactSummary()
    }
    if (role === 'child') await expect(main.locator('.stock-list')).not.toContainText('预留箱')
    await main.getByRole('combobox').first().click()
    await page.getByRole('option', { name: '12F', exact: true }).click()
    await expect(main.locator('.stock-list > li')).toHaveCount(1)
    await main.getByRole('searchbox').fill('D1')
    await expect(main.locator('.stock-list > li')).toHaveCount(1)
    await expect(main.locator('.stock-list')).toContainText(role === 'admin' ? '50' : (28474).toLocaleString())
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    if (role !== 'admin') await expect(main).not.toContainText('实物')
    if (role === 'child') {
      await expect(main).not.toContainText('我的预留')
      return
    }
    await main.getByRole('button', { name: role === 'admin' ? '预留库存' : '我的预留' }).click()
    await expect(main.getByRole('status').locator('[aria-hidden=true]').first()).toBeVisible()
    await expect(main.locator('.stock-list')).toContainText((21115).toLocaleString())
    if (role === 'customer') await checkCompactSummary()
    await main.getByRole('searchbox').fill('R01')
    await toggle.click()
    await expect(list).toContainText('R01')
    if (role === 'admin') await expect(main).toContainText('Private')
    else await expect(main).not.toContainText('Private')
  })
}

test('旧版后台不支持预留查询时提示更新服务', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const mock = uiSupabaseModule
    .replace('function from(table)', "admin.role='customer'; admin.account_id=parent.id; function from(table)")
    .replace(
      'window.__directoryCalls =',
      `if(body.action==='reservations')return {data:null,error:{name:'FunctionsHttpError',context:new Response(JSON.stringify({code:'UNSUPPORTED_ACTION',error:'unsupported'}),{status:400})}}
       window.__directoryCalls =`,
    )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/inventory?tab=reserved')
  await expect(page.locator('main [role="alert"]')).toContainText('库存服务尚未更新')
})

test('desktop reservations scroll inside the aligned card with pagination visible', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const mock = uiSupabaseModule.replace(
    'window.__directoryCalls =',
    `
 if(body.action==='reservations') return {data:{rows:Array.from({length:65},(_,i)=>({model:'A'+i,grade:'1级',boxes:1,no:'R'+i,date:'2026-12-18'}))},error:null}
 window.__directoryCalls =`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/inventory?tab=reserved')
  const table = page.locator('.stock-table')
  await expect(table.locator('tbody tr')).toHaveCount(60)
  await expect(page.locator('.stock-table + div button').last()).toBeInViewport()
  expect(
    await table.evaluate((el) => {
      el.scrollTop = el.scrollHeight
      return el.scrollTop
    }),
  ).toBeGreaterThan(0)
  const sidebar = await page.locator('.app-sidebar').boundingBox()
  const card = await page.locator('main .surface-card:has(table)').boundingBox()
  expect(Math.abs(sidebar!.y + sidebar!.height - card!.y - card!.height)).toBeLessThan(2)
})

for (const reservations of [false, true]) {
  test('child with stock disabled and reservations ' + reservations, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
    const mock = uiSupabaseModule
      .replace('function from(table)', "admin.role='customer';admin.account_id=sub.id;function from(table)")
      .replace(
        'rpc: async (name, args) => {',
        `rpc: async (name,args)=>{if(name==='reservation_priority')return {data:args.p_first??false};if(name==='child_inventory_access') return {data:{child:sub.id,parent:parent.id,inventory:false,reservations:${reservations}}}`,
      )
      .replace(
        'window.__directoryCalls =',
        `if(body.action==='reservations')return {data:{rows:[{model:'A12F',no:'YL-1',boxes:42}]}}; window.__directoryCalls =`,
      )
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body: mock }),
    )
    await page.goto('/inventory?tab=reserved')
    if (reservations) {
      if (page.viewportSize()!.width < 768) await page.locator('.stock-list button').first().click()
      await expect(page.locator('main :is(tbody,.stock-list)')).toContainText('YL-1')
      await expect(page.locator('main')).not.toContainText('可订库存')
    } else {
      await expect(page).toHaveURL(/\/catalog/)
      await expect(page.locator('a[href="/inventory"]')).toHaveCount(0)
    }
  })
}

test('sheet-only inventory remains searchable after the first 500 models', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const mock = uiSupabaseModule
    .replace(
      'function from(table) {',
      `
      admin.role='customer'
      admin.account_id=parent.id
      records.customer_group_mappings=[]
      records.customer_report_inventory=Array.from({length:563},(_,i)=>({
        product_id:String(1001+i),model:'MODEL'+(1001+i),total_boxes_level1:1,total_boxes_level2:0,colors:[]
      }))
      function from(table) {
        let cursor='', size=1000
    `,
    )
    .replace(
      'if(ids)rows=',
      "if(table==='customer_report_inventory') rows=rows.filter(r=>r.product_id>cursor).slice(0,size); if(ids)rows=",
    )
    .replace('gt: () => chain', 'gt: (key,id) => { cursor=id; return chain }')
    .replace('limit: () => chain', 'limit: n => {size=n; return chain}')
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/inventory')
  const main = page.locator('main')
  await expect(main.locator('.stock-summary strong').first()).toHaveText('563')
  await main.getByRole('searchbox').fill('MODEL1563')
  await expect(main.locator('.stock-list > li')).toHaveCount(1)
  await expect(main.locator('.stock-list')).toContainText('MODEL1563')
})
