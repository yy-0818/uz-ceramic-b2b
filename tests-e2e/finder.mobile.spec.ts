import { toolbarAction } from './support/toolbar'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
for (const role of ['admin', 'clerk', 'customer', 'child', 'fin_customer', 'guest', 'test_customer']) {
  test('finder permissions and demand ' + role, async ({ page, isMobile, baseURL }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    const width = isMobile ? 390 : 1440
    await page.setViewportSize({ width, height: isMobile ? 844 : 930 })
    await page.addInitScript((role) => {
      if (!localStorage.getItem('app:locale')) localStorage.setItem('app:locale', 'zh')
      if (role === 'guest') Reflect.set(window, '__catalogGuest', true)
      if (role === 'test_customer') Reflect.set(window, '__testCustomer', true)
    }, role)
    const mock = uiSupabaseModule
      .replace(
        'function from(table)',
        `
admin.role='${role === 'child' ? 'customer' : role === 'clerk' ? 'admin' : role}'
admin.account_id=${role === 'child' ? 'sub' : 'parent'}.id
admin.is_super_admin=${role === 'admin'}
admin.full_name='Aziz Karimov'
admin.is_clerk=${role === 'clerk'}
if(admin.is_clerk)admin.staff_permissions=['products','catalog','inventory','prices','checkout','orders']
records.customer_bookmarks=[0,2,3].map(i=>({product_id:'p'+i,user_id:admin.id,grade:0,shade:''}))
records.v_products_with_colors=Array.from({length:15},(_,i)=>{
const a=[180,70,320,80,480,160,560,350][i%8],b=i===1?80:40
const category=['60F','60F','12P','36E','60P'][i%5]
return {product_id:'p'+i,model:'A'+category+String(101+i),category,conversion_rate:1.44,conversion_rate_level2:1.2,
image_url:'/showroom/'+['mineral','oak','soft','planks','mineral'][i%5]+'.webp',
total_boxes_level1:a+b,total_boxes_level2:36,colors:[{stock_level:1,color_code:'D1',boxes:a},{stock_level:1,color_code:'D2',boxes:b},{stock_level:2,color_code:'D2',boxes:36}]}
})
function from(table)`,
      )
      .replace(
        'window.__directoryCalls =',
        `
if(body.action==='stock-share')return {data:{day:body.day,sheets:[{name:'Tashkent',items:[{model:'A60F101',level:1,color:'D1',boxes:300},{model:'A60F102',level:1,color:'D2',boxes:60},{model:'A12P103',level:1,color:'D1',boxes:240}]}]},error:null}
if(body.action==='prices')return {data:{date:new Date(Date.now()+18000000).toISOString().slice(0,10),accounts:[{id:'p1',name:'Tashkent Ceramics',category:'UZ',company:'Tashkent Ceramics',inn:'123456789',level:1,sheets:[{id:1,no:'N01',grade:1,country:'UZ',from:'2026-12-01'}]}],prices:['60F','60P','36E','12P'].map((code,i)=>({table:1,code,kind:'标准',value:5.25+i}))},error:null}
if(body.action==='inventory') return {data:{rows:[...records.v_products_with_colors,...records.v_products_with_colors.slice(0,8).map((p,i)=>({...p,model:'Z60F'+(300+i)}))].map(p=>({model:p.model,series:p.category,group:'Tashkent',physical:p.total_boxes_level1+48,held:12,first:p.total_boxes_level1,second:36,available:p.total_boxes_level1+36}))},error:null}
window.__directoryCalls =`,
      )
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body: mock }),
    )
    const shot = async (name: string) => {
      await page.waitForFunction(() =>
        [...document.images].every((i) => !i.offsetWidth || i.getBoundingClientRect().top >= innerHeight || i.complete),
      )
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
      if (process.env.FINDER_PREVIEW)
        await page.screenshot({
          path: process.env.FINDER_PREVIEW + '/' + name + '-' + (isMobile ? 'phone' : 'desktop') + '.png',
          scale: 'css',
          animations: 'disabled',
        })
    }
    await page.goto('/catalog?hub=find')
    if (role === 'test_customer') {
      await expect(page.locator('.catalog-tools')).toBeVisible()
      await expect(page.locator('.finder')).toHaveCount(0)
      return
    }
    const finder = page.locator('.finder')
    const openTools = async () => {
      if (!isMobile) return finder
      await finder.getByRole('button', { name: '更多', exact: true }).click()
      const menu = page.getByRole('dialog', { name: '更多' })
      await expect(menu).toBeInViewport({ ratio: 0.99 })
      return menu
    }
    await expect(finder.locator('article')).toHaveCount(15)
    const nav = page.locator('.finder-nav').first()
    if (['child', 'guest'].includes(role)) await expect(nav.locator('[href^="/prices"]')).toHaveCount(0)
    if (role === 'guest') await expect(nav.locator('[href^="/showroom"]')).toHaveCount(0)
    if (role === 'customer' || role === 'fin_customer' || role === 'child')
      await expect(finder.locator('.star').first()).toHaveAttribute('aria-pressed', 'true')
    await shot(role)
    if (role === 'admin') {
      const launcher = page.locator('.quick-launch')
      await launcher.click()
      await expect(launcher).toHaveAttribute('aria-expanded', 'true')
      await page.keyboard.press('Escape')
      await expect(launcher).toHaveAttribute('aria-expanded', 'false')
      if (!isMobile) {
        const sidebar = page.locator('.app-sidebar')
        const toggle = sidebar.locator('button').first()
        await toggle.click()
        await expect(sidebar.locator('a[aria-current=page] .rail-label')).toBeHidden()
        await toggle.click()
        await expect(sidebar.locator('a[aria-current=page] .rail-label')).toBeVisible()
      } else {
        const panel = finder.locator('.finder-panel')
        const search = panel.getByRole('searchbox')
        await expect(panel.getByRole('combobox')).toHaveCount(0)
        await expect(panel.getByRole('button', { name: '仅有货' })).toHaveCount(0)
        await expect.poll(() => panel.evaluate((el) => el.clientHeight)).toBeLessThanOrEqual(116)
        expect(await search.evaluate((el) => el.clientWidth)).toBeGreaterThan(180)
        const menu = await openTools()
        await expect(menu.getByRole('button', { name: '刷新' })).toHaveCount(0)
        await shot('tools')
        await menu.getByRole('button', { name: '图册', exact: true }).click()
        await expect(menu).toBeHidden()
        await expect(finder.locator('.tiles.grid')).toBeVisible()
        await shot('grid')
        const filters = finder.locator('.toggle-filters')
        await filters.click()
        await expect(finder.locator('.filters [role=combobox]').first()).toBeVisible()
        const widths = await finder
          .locator('.filters')
          .evaluate((el) => [...el.querySelectorAll<HTMLElement>('[role=combobox]')].map((x) => x.offsetTop))
        expect(new Set(widths).size).toBe(1)
        await shot('filters')
        await search.fill('60')
        await panel.getByRole('combobox', { name: '分类' }).click()
        await page.getByRole('option', { name: '60F' }).click()
        await panel.getByRole('button', { name: '仅有货' }).click()
        await expect(finder.locator('article')).toHaveCount(6)
        await filters.click()
        await expect(filters).toContainText('2')
        await expect(panel.getByRole('combobox')).toHaveCount(0)
        await filters.click()
        await panel.getByRole('button', { name: '清空' }).click()
        await expect(search).toHaveValue('60')
        await expect(finder.locator('article')).toHaveCount(9)
        await search.clear()
        await filters.click()
        await (await openTools()).getByRole('button', { name: '批量选择' }).click()
        await finder.locator('article').first().getByRole('checkbox').check()
        await panel.getByRole('button', { name: '取消 · 1' }).click()
        await expect(finder.locator('article input[type=checkbox]')).toHaveCount(0)
        await (await openTools()).getByRole('button', { name: '列表', exact: true }).click()
      }
    }
    await (await openTools()).getByRole('button', { name: '按需求找货' }).click()
    await finder.getByPlaceholder('180').fill('180')
    await finder.getByText('查找', { exact: true }).click()
    await expect(finder.locator('#finder-p0')).toContainText('132')
    await expect(finder.locator('#finder-p1')).toHaveCount(0)
    if (role === 'customer' || role === 'clerk') await shot(role + '-demand')
    if (isMobile) await (await openTools()).getByRole('button', { name: '按需求找货' }).click()
    await finder.getByText('同一色号', { exact: true }).click()
    await finder.getByText('查找', { exact: true }).click()
    await expect(finder.locator('#finder-p1')).toContainText('150')
    if (role === 'customer') {
      await (await openTools()).getByRole('button', { name: '展示模式' }).click()
      await expect(page.locator('dialog[open]')).not.toContainText('L1')
      await shot('display')
      await page.getByRole('button', { name: '退出展示' }).click()
      await nav.getByRole('link', { name: '我的收藏' }).click()
      await expect(finder.locator('article')).toHaveCount(3)
      await shot('favorites')
      await finder.getByRole('button', { name: '数量提醒 ›' }).click()
      await expect(page.locator('dialog[open] form')).toBeVisible()
      await shot('alerts')
      const modal = page.locator('dialog[open]')
      const picker = modal.locator('input[role=combobox]')
      await picker.click()
      await picker.fill('A60F101')
      const product = modal.getByRole('option', { name: 'A60F101', exact: true })
      await expect(product).toBeInViewport({ ratio: 0.99 })
      await product.click()
      await expect(picker).toHaveValue('A60F101')
      const grade = modal.getByRole('combobox').filter({ hasText: 'L1' })
      await grade.click()
      const l2 = modal.getByRole('option', { name: 'L2' })
      await expect(l2).toBeInViewport({ ratio: 0.99 })
      await l2.click()
      await expect(modal.locator('button[role=combobox]')).toContainText('L2')
      await expect(modal).toBeVisible()
      await page.locator('dialog[open] button').first().click()
      await finder.locator('.tile').first().click()
      await expect(page.locator('.product-panel')).toBeVisible()
      await expect(page.locator('.product-panel [aria-busy="false"]').first()).toBeVisible()
      await shot('detail')
      await page.goBack()
      await expect(finder.locator('article')).toHaveCount(3)
    }
    if (role === 'fin_customer') {
      await page.goto('/prices')
      await expect(page.getByText('60F', { exact: true }).first()).toBeVisible()
      await shot('prices')
      await page.locator('a[href*="code=60F"]').first().click()
      await expect(finder.locator('article')).toHaveCount(6)
    }
    if (role === 'customer') {
      await page.goto('/receipts')
      await page.getByText('查询明细', { exact: true }).first().click()
      await expect(page.getByText('目录库存 180')).toBeVisible()
      await shot('receipts')
      await page.getByRole('button', { name: /☆ 我的收藏/ }).click()
      await expect(page.getByText('A60F102', { exact: true })).toHaveCount(0)
      await expect(page.getByText('A60F101', { exact: true })).toBeVisible()
    }
    if (role === 'admin') {
      await expect(nav.locator('[href^="/inventory"]')).toHaveCount(0)
      if (isMobile) {
        await page.locator('.quick-launch').click()
        await page.getByRole('option', { name: '库存查询', exact: true }).click()
      } else await page.locator('.app-sidebar a[href="/inventory"]').click()
      await expect(page.getByText('A60F101', { exact: true }).first()).toBeVisible()
      await expect(page).toHaveURL(/inventory/)
      await expect(page.locator(isMobile ? '.stock-list li' : '.stock-table tbody tr').first()).toBeVisible()
      await expect(page.locator('.finder-nav')).toHaveCount(0)
      await shot('inventory')
      await (await toolbarAction(page, '显示列', 'main')).click()
      await expect(page.locator('dialog[open] input').first()).toBeVisible()
      await shot('columns')
      await page.keyboard.press('Escape')
      if (!isMobile)
        for (const [width, height, minimum] of [
          [1366, 768, 10],
          [1920, 1080, 16],
        ] as const) {
          await page.setViewportSize({ width, height })
          const count = await page
            .locator('.stock-table tbody tr')
            .evaluateAll(
              (rows) =>
                rows.filter(
                  (row) =>
                    row.getBoundingClientRect().bottom <=
                    Math.min(innerHeight, row.closest('.stock-table')!.getBoundingClientRect().bottom + 1),
                ).length,
            )
          console.log('Visible inventory rows', width, count)
          expect(count).toBeGreaterThanOrEqual(minimum)
        }
      if (!isMobile) await page.setViewportSize({ width: 1440, height: 930 })
      if (isMobile) await page.locator('.quick-launch').click()
      else await page.keyboard.press('Control+k')
      const quick = page.locator('.quick-dialog')
      await quick.getByRole('button', { name: '紧凑' }).click()
      await quick.locator('input').fill('A60F101')
      await expect(quick.getByRole('option', { name: /A60F101 商品/ })).toBeVisible()
      await shot('search')
      await quick.getByRole('option', { name: /库存查询/ }).click()
      await expect(page.locator('.studio')).toHaveAttribute('data-density', 'dense')
      await expect(page.locator('main input[type=search]').first()).toHaveValue('A60F101')
      await page.reload()
      await expect(page.locator('.studio')).toHaveAttribute('data-density', 'dense')
      await expect(page.locator('main input[type=search]').first()).toHaveValue('A60F101')
      for (const lang of ['ru', 'uz', 'en', 'zh']) {
        await page.evaluate((l) => {
          localStorage.setItem('app:locale', l)
          localStorage.setItem('app:theme', 'dark')
        }, lang)
        await page.goto('/inventory')
        await expect(page.locator('html')).toHaveClass(/dark/)
        await expect(page.locator(isMobile ? '.stock-list li' : '.stock-table tbody tr').first()).toBeVisible()
        await shot('inventory-' + lang)
      }
    }
  })
}
test('finder wraps small phone filters and permits only authorized links in four locales', async ({
  page,
  baseURL,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: 320, height: 700 })
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: uiSupabaseModule.replace('!window.__ordinaryAdmin', "false,staff_permissions:['catalog']"),
    }),
  )
  for (const locale of ['ru', 'uz', 'zh', 'en']) {
    await page.addInitScript((lang) => {
      localStorage.setItem('app:locale', lang)
    }, locale)
    await page.goto('/catalog?hub=area')
    await expect(page.locator('.finder .demand')).toBeVisible()
    await expect(page.locator('.finder-nav a[href^="/inventory"]')).toHaveCount(0)
    const panel = page.locator('.finder-panel')
    await panel.locator('.toggle-filters').click()
    await expect(page.locator('.finder .demand')).toBeHidden()
    await expect(panel.getByRole('combobox')).toHaveCount(3)
    await panel.locator('.filter-options > button').first().click()
    await expect(panel.locator('.filter-count')).toHaveText('1')
    expect(await panel.getByRole('searchbox').evaluate((el) => el.clientWidth)).toBeGreaterThan(95)
    await panel.locator('.mobile-more').click()
    const menu = page.locator('.mobile-actions')
    await expect(menu).toBeInViewport({ ratio: 0.99 })
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  }
})

test('finder crops caption bands and appends lazy thumbnails while scrolling', async ({ page, isMobile, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: isMobile ? 390 : 1080, height: 700 })
  await page.addInitScript(() => {
    localStorage.setItem('app:locale', 'zh')
    localStorage.setItem('finder:admin-1:phone', 'grid')
    localStorage.setItem('finder:admin-1:desktop', 'grid')
  })
  const mock = uiSupabaseModule.replace(
    "if (name === 'catalog_compact')",
    "if (name === 'catalog_compact') return {data:Array.from({length:55},(_,i)=>['item'+i,'A12F'+(100+i),'12F',i===1?null:'/sample.svg?'+i,'',1.44,null,i,35,0,['D1']])};$&",
  )
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.route('**/sample.svg?*', (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="tan"/><rect y="276" width="400" height="24"/><text x="150" y="295" fill="white" font-size="18">010400001369</text></svg>',
    }),
  )
  await page.goto('/catalog?hub=find')
  const tiles = page.locator('.finder .tile')
  await expect(tiles).toHaveCount(24)
  if (isMobile) await page.locator('.finder .toggle-filters').click()
  const toggle = page.locator('.finder .filter-options').getByRole('button', { name: '仅看有图' })
  const missing = page.locator('#finder-item1')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(missing).toBeVisible()
  await toggle.click()
  await expect(missing).toHaveCount(0)
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await expect(missing).toBeVisible()
  const photo = tiles.first().locator('img')
  await expect(photo).toHaveAttribute('loading', 'lazy')
  await expect
    .poll(() => photo.evaluate((el) => Number(el.style.getPropertyValue('--tile-visible'))))
    .toBeCloseTo(0.92, 1)
  for (const n of [48, 55]) {
    await tiles.last().scrollIntoViewIfNeeded()
    await expect(tiles).toHaveCount(n)
  }

  if (isMobile) await page.locator('.finder .mobile-more').click()
  await page.getByRole('button', { name: '展示模式', exact: true }).click()
  const dialog = page.locator('dialog.showcase')
  await expect(dialog.getByRole('button', { name: /仅看有图.*54/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByText('A12F101')).toHaveCount(0)
  await dialog.getByRole('button', { name: /全部.*55/ }).click()
  await expect(dialog.getByRole('button', { name: /A12F101/ })).toBeDisabled()
  await dialog.getByText('A12F100').click()
  await expect(dialog.locator('section img').first()).toBeVisible()
  await dialog.getByRole('button', { name: '下一款' }).click()
  await expect(dialog.locator('header')).toContainText('A12F102')
  await page.keyboard.press('Escape')
  await expect(dialog.getByRole('button', { name: /A12F102/ })).toBeFocused()
  await dialog.getByRole('button', { name: /仅看有图/ }).click()
  await dialog.locator('.card').last().scrollIntoViewIfNeeded()
  await expect(dialog.locator('.card')).toHaveCount(48)
  await dialog.getByRole('button', { name: '退出展示' }).click()
  await expect(dialog).not.toBeVisible()
  await expect(missing).toBeVisible()
  await toggle.click()
  if (isMobile) await page.locator('.finder .mobile-more').click()
  await page.getByRole('button', { name: '展示模式', exact: true }).click()
  await dialog.getByRole('button', { name: /全部.*55/ }).click()
  await dialog.getByRole('button', { name: '退出展示' }).click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(missing).toHaveCount(0)
})
