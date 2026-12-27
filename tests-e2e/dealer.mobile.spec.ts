import { toolbarAction } from './support/toolbar'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
import { tradeDb, key } from '../tests/helpers/tradeDb'
for (const role of ['customer', 'child', 'clerk', 'admin', 'fin_customer', 'guest']) {
  test('trade ' + role, async ({ page, isMobile, baseURL }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    test.setTimeout(75000)
    const { db, rpc } = await tradeDb()
    try {
      const n = role === 'customer' ? 1 : role === 'child' ? 3 : role === 'fin_customer' ? 5 : role === 'guest' ? 6 : 4
      await page.exposeFunction('tradeRPC', async (name: string, args: any) => {
        try {
          return { data: await rpc(name === 'trade_view' ? 0 : n, name, args), error: null }
        } catch (e) {
          return { error: { message: String(e) } }
        }
      })
      const width = isMobile ? 390 : 1440
      await page.setViewportSize({ width, height: isMobile ? 844 : 960 })
      const mock = uiSupabaseModule
        .replace(
          'function from(table)',
          `
 admin.role='${n === 4 ? 'admin' : n === 3 ? 'customer' : role}'
 admin.is_super_admin=${role === 'admin'}
 admin.is_clerk=${role === 'clerk'}
 admin.account_id=${n === 3 ? 'sub' : 'parent'}.id
 if(admin.is_clerk)admin.staff_permissions=['products','catalog','inventory','prices','checkout','orders']
 records.v_products_with_colors=['A60F101','B12P702','A12F039','A36E104'].map((model,i)=>({
 product_id:'p'+i,model,category:['60F','12P','12F','36E'][i],conversion_rate:1.44,conversion_rate_level2:1.2,
 image_url:'/showroom/'+['mineral','oak','soft','planks'][i]+'.webp',
 total_boxes_level1:i===2?60:490,total_boxes_level2:60,colors:[{stock_level:1,color_code:'D8',boxes:i===2?60:490,boxes_per_pallet:40},{stock_level:2,color_code:'D2',boxes:60}]}))
 records.customer_bookmarks=[{user_id:admin.id,product_id:'p0',grade:0}]
 function from(table)`,
        )
        .replace(
          "if(name==='save_workspace')",
          "if(name==='trade_book'||name==='trade_view')return window.tradeRPC(name,args);if(name==='save_workspace')",
        )
      await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
        r.fulfill({ contentType: 'application/javascript', body: mock }),
      )
      await page.addInitScript((guest) => {
        if (guest) Reflect.set(window, '__catalogGuest', true)
        if (!localStorage.getItem('app:locale')) localStorage.setItem('app:locale', 'zh')
        if (!localStorage.getItem('cart:current:admin-1'))
          localStorage.setItem(
            'cart:current:admin-1',
            JSON.stringify([
              { model: 'A60F101', product_id: 'p0', stock_level: 1, color_code: 'D8', boxes: 7, conversion_rate: 1.44 },
            ]),
          )
      }, role === 'guest')
      page.on('pageerror', (e) => console.log('UI ERROR', e.message.slice(0, 120)))
      const shot = async (name: string) => {
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
        if (process.env.TRADE_SHOTS)
          await page.screenshot({
            path: process.env.TRADE_SHOTS + '/' + name + (isMobile ? '-phone' : '-desktop') + '.png',
            scale: 'css',
            animations: 'disabled',
          })
      }
      const btn = (name: string) => page.getByRole('button', { name, exact: true })
      const root = page.locator('.trade')
      const tools = isMobile ? '.trade header.bar' : '.trade .document .actions'
      const dialog = page.locator('dialog[open]')
      const close = () => dialog.getByRole('button', { name: '关闭' }).click()
      await page.goto('/purchase')
      if (role === 'guest') {
        await expect(page).not.toHaveURL(/purchase/)
        await expect(root).toHaveCount(0)
        return
      }
      await expect(root.locator('#documentTitle')).toBeVisible()
      const tour = page.locator('.purchase-tour')
      await expect(tour).toBeVisible()
      if (role === 'customer') {
        await shot('start')
        await tour.locator('.continue').click()
        await expect(tour.locator('pre')).toContainText('A60F101')
        await shot('example')
        await tour.locator('footer button').first().click()
        await expect(tour.locator('pre')).toHaveCount(0)
      }
      await tour.locator('footer button').first().click()
      await expect(tour).toHaveCount(0)
      if (role === 'customer') {
        await page.reload()
        await expect(root.locator('.guide-btn')).toBeVisible()
        await expect(tour).toHaveCount(0)
      }
      if (role === 'child') {
        await page.goto('/sales')
        await expect(root).toContainText('未获授权')
        await shot('restricted')
        await rpc(1, 'trade_book', { k: 'sell', op: 'grant', arg: { child: key(13), scope: key(11), allow: true } })
        await page.goto('/sales?pick=p0,p1')
        await expect(root.locator('article')).toHaveCount(2)
        await expect(btn('内部毛利')).toHaveCount(0)
        await shot('member')
        return
      }
      if (role === 'customer') {
        await shot('guide')
        await root.locator('.guide-btn').click()
        for (let i = 0; i < 3; i++) await tour.locator('.continue').click()
        await shot('finish')
        await tour.locator('.fill').click()
        await expect(dialog.locator('textarea')).toHaveValue(/A60F101/)
        await expect(root.locator('article')).toHaveCount(0)
        await dialog.getByRole('combobox').first().click()
        await page.getByRole('option', { name: 'L2', exact: true }).click()
        await dialog.getByRole('combobox').first().click()
        await page.getByRole('option', { name: 'L1', exact: true }).click()
        await dialog.locator('.top button').click()
      }
      await root.locator('#documentTitle').fill(n === 4 ? '塔什干 · 门店补货' : '展厅补货 · 12 月')
      await root.locator('.actions').getByText('文字清单').click()
      await dialog
        .locator('textarea')
        .fill('A60F101 L1 D8 180㎡\nB12P702 2 palet\nA12F039 D8 120箱\nA36E104 2 сорт 50 кор')
      if (role === 'customer') await shot('paste')
      await dialog.locator('button.primary').click()
      await expect(root.locator('article')).toHaveCount(4)
      await expect(root.locator('article').first()).toContainText('132 箱')
      await expect(root.locator('article').first()).toContainText('483')
      await btn('保存').click()
      await expect(btn('已保存')).toBeVisible()
      await page.reload()
      await expect(root.locator('article')).toHaveCount(4)
      await shot(role)
      if (role === 'customer') {
        await root.locator('article').first().getByRole('combobox').nth(1).click()
        await expect(page.getByRole('option').first()).toBeVisible()
        await shot('shade')
        await page.keyboard.press('Escape')
        await expect(page.getByRole('option')).toHaveCount(0)
      }
      if (n === 4) await expect(page.locator('a[href="/sales"]')).toHaveCount(0)
      if (role === 'admin') {
        if (isMobile) await page.setViewportSize({ width: 320, height: 640 })
        for (const lang of ['zh', 'ru', 'en', 'uz']) {
          await page.evaluate((l) => {
            localStorage.setItem('app:locale', l)
            localStorage.setItem('app:theme', 'dark')
          }, lang)
          await page.reload()
          await expect(page.locator('html')).toHaveClass(/dark/)
          await root.locator('.guide-btn').click()
          for (let i = 0; i < 4; i++) {
            await expect(tour.locator('header')).toContainText(i + 1 + ' / 4')
            await expect(tour.locator('.continue')).toBeInViewport()
            if (i === 1) await shot('dark-' + lang)
            await tour.locator('.continue').click()
          }
          await expect(tour).toHaveCount(0)
          await expect(root.locator('article')).toHaveCount(4)
        }
      }
      if (role !== 'customer') return
      await btn('检查库存').click()
      await expect(dialog.locator('button.primary')).toContainText('3')
      await shot('review')
      await dialog.locator('button.primary').click()
      await expect(root.getByRole('status')).toContainText('已加入购物车')
      const items = await page.evaluate(() => JSON.parse(localStorage.getItem('cart:current:admin-1')!))
      expect(items.find((x: any) => x.model === 'A60F101').boxes).toBe(139)
      expect(items).toHaveLength(3)
      await (await toolbarAction(page, '装车参考', tools)).click()
      await dialog.getByRole('button', { name: '车辆' }).click()
      await dialog.locator('.fields input').first().fill('18000')
      await dialog.locator('.fields input').nth(1).fill('300')
      for (const input of await dialog.locator('label.kv input').all()) await input.fill('32')
      await shot('truck')
      await close()
      await page.goto('/sales?pick=p0,p1')
      await expect(root.locator('article')).toHaveCount(2)
      await root.locator('#documentTitle').fill('客厅选材 · Classic')
      const client = root.getByRole('combobox', { name: '客户（内部）' })
      await client.fill('Tashkent Demo')
      await (await toolbarAction(page, '门店设置', tools)).click()
      await dialog.getByRole('button', { name: '客户（内部）' }).click()
      await dialog.locator('.fields input').first().fill('OROM CERAMICS')
      await dialog.locator('.fields input').nth(1).fill('Samarkand  ·  Showroom 02')
      await dialog.locator('.primary').click()
      await expect(dialog).toHaveCount(0)
      await client.fill('Tash')
      const suggestion = page.getByRole('option', { name: 'Tashkent Demo' })
      await expect(suggestion).toBeInViewport()
      await suggestion.click()
      await expect(client).toHaveValue('Tashkent Demo')
      await client.fill('New partner')
      await client.blur()
      await expect(client).toHaveValue('New partner')
      for (const [i, r] of (await root.locator('article').all()).entries()) {
        await r.getByLabel('数量').fill(i ? '45' : '132')
        await r.locator('.inline input[type=number]').fill(i ? '92000' : '85000')
      }
      await shot('quote')
      await btn('内部毛利').click()
      await dialog.getByRole('combobox').click()
      const pricing = dialog.getByRole('listbox')
      await expect(pricing).toBeInViewport({ ratio: 0.99 })
      await pricing.getByRole('option').last().click()
      for (const x of await dialog.locator('label input').all()) await x.fill('61000')
      await shot('profit')
      await close()
      await btn('对外预览').click()
      await expect(dialog.locator('.offer')).not.toContainText('61000')
      await shot('preview')
      const dl = page.waitForEvent('download')
      await dialog.getByText('PDF', { exact: true }).click()
      const pdf = await dl
      if (process.env.TRADE_SHOTS && !isMobile) await pdf.saveAs(process.env.TRADE_SHOTS + '/quote.pdf')
      expect(pdf.suggestedFilename()).toMatch(/pdf$/)
      await btn('发布链接').click()
      const url = await dialog.locator('input[readonly]').inputValue()
      await close()
      await btn('转采购草稿').click()
      await expect(page).toHaveURL(/purchase\?doc/)
      await expect(root.locator('article')).toHaveCount(2)
      await page.goto(url)
      await expect(page.locator('.offer')).toContainText('OROM CERAMICS')
      await expect(page.locator('.offer')).not.toContainText('61000')
      await shot('public')
      await btn('确认意向').click()
      await expect(page.getByRole('status')).toContainText('已反馈')
      await page.goto('/sales')
      await (await toolbarAction(page, /^分享记录 1$/, tools)).click()
      await expect(dialog).toContainText('确认意向')
      await btn('撤销').click()
      await expect(dialog).toContainText('已过期或不可用')
      await close()
      await root.getByRole('combobox', { name: '报价单' }).click()
      await page.getByRole('option', { name: '商品图册', exact: true }).click()
      await btn('对外预览').click()
      await expect(dialog.locator('.offer')).not.toContainText('85 000')
      await shot('album')
      await close()
      await page.goto(url)
      await expect(page.getByRole('status')).toContainText('已过期或不可用')
    } finally {
      await db.close()
    }
  })
}
