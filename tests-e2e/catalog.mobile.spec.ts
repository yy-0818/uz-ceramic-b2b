import { toolbarAction } from './support/toolbar'
import { pullPage } from './support/pagePull'
import { existsSync, readFileSync } from 'node:fs'
import { test, expect } from './fixtures'
import type { Locator } from '@playwright/test'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const catalogMock = uiSupabaseModule
  .replace(
    'window.__directoryCalls =',
    `
          if(body.action==='balances')return {data:{rows:[{id:18,currency:'UZS',balance:888},{id:19,currency:'USD',balance:-12.34,as_of:'2026-12-15'}]},error:null}
          if(body.action==='quote' && body.subAccountId==='branch-58')return {data:null,error:{context:new Response(JSON.stringify({error:'STOCK_SCOPE_DENIED'}),{status:409})}}
          if (body.action === 'quote' && window.__quoteUnavailable) return {data:null,error:{message:'offline'}}
          if (body.action === 'quote') return {data:{quote:{site_available:body.subAccountId==='sub-1',currency:'USD',price_basis:'m2',items:body.items.map(i=>({...i,m2_per_box:1.44,price_snapshot:body.subAccountId==='sub-1'?{sales_rate:{per_usd:12000,eff_date:'2026-12-01'}}:{},unit_price:body.subAccountId==='sub-1'?(body.sitePrice && i.stock_level===1?6.5:5.5):4.65,line_total:i.boxes*(body.subAccountId==='sub-1'?(body.sitePrice && i.stock_level===1?9.36:7.92):6.696)}))}},error:null}
  window.__directoryCalls =`,
  )
  .replace(
    'function from(table) {',
    `
const product = { product_id: 'tile-01', model: 'A12F004', category: '12F', conversion_rate: 1.44,
  image_url: 'https://images.example/tile.png', total_boxes_level1: 20, total_boxes_level2: 0, colors: [{ color_code: 'D1', stock_level: 1, boxes: 20 }] }
const other = { ...product, product_id: 'tile-02', model: 'B60F002', category: '60F', image_url: null,
  conversion_rate_level2: 1.2, total_boxes_level2: 5, colors: [
    ...product.colors, { color_code: 'D2', stock_level: 2, boxes: 5 },
  ] }
const soldOut = { ...other, product_id: 'tile-03', model: 'B60F002清仓', total_boxes_level1: 0, total_boxes_level2: 0, colors: [] }
const branch = { ...sub, ledger_customer_id:19, account_type:'2_cash', id: 'sub-2', account_name: 'Tashkent · Second showroom', is_main: false }
const outside = { ...sub, id: 'sub-other', parent_id: 'other-parent', account_name: 'Other customer showroom' }
records.accounts = [parent, {...sub,ledger_customer_id:18}, branch, outside,
  ...Array.from({length:60},(_,n)=>({...branch,id:'branch-'+n,account_name:'Warehouse '+n,contract_company:n===58?'LOTUS GAZ INVEST':null,inn:String(800000000+n)}))]
records.v_products_with_colors = [product, other, soldOut]
function from(table) {
`,
  )

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route('https://images.example/tile.png', (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  )
})

test('admin switches layouts and combines stock, missing image and category filters', async ({ page, isMobile }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace(
        'if (operation !==',
        "if (table === 'v_products_with_colors') await new Promise(resolve => { window.__releaseCatalog = resolve }); if (operation !==",
      ),
    }),
  )
  await page.goto('/admin/products')
  const loading = page.locator('main [aria-busy="true"]')
  await expect(loading.locator('li')).toHaveCount(8)
  await expect(page.getByText('0 / 0', { exact: true })).toHaveCount(0)
  await (await toolbarAction(page, '图册', '.catalog-tools')).click()
  await expect(loading.locator(':scope > [aria-hidden="true"]')).toHaveCount(8)
  await (await toolbarAction(page, '列表', '.catalog-tools')).click()
  await expect(loading.locator('li')).toHaveCount(8)
  await page.waitForFunction(() => typeof Reflect.get(window, '__releaseCatalog') === 'function')
  await page.evaluate(() => Reflect.get(window, '__releaseCatalog')())
  await expect(loading).toHaveCount(0)
  await expect(await toolbarAction(page, '列表', '.catalog-tools')).toHaveAttribute('aria-pressed', 'true')
  if (isMobile) await page.keyboard.press('Escape')
  await expect(page.getByText('B60F002清仓', { exact: true })).toBeVisible()

  if (isMobile) {
    await page.getByRole('button', { name: '筛选' }).click()
    const filters = page.getByRole('dialog')
    await filters.getByRole('combobox', { name: '分类' }).click()
    await page.getByRole('option', { name: '60F', exact: true }).click()
    await filters.getByRole('checkbox', { name: '仅显示有库存' }).check()
    await filters.getByRole('checkbox', { name: '缺图' }).check()
    await filters.getByRole('button', { name: '完成' }).click()
  } else {
    await page.getByRole('combobox', { name: '分类' }).click()
    await page.getByRole('option', { name: '60F', exact: true }).click()
    await page.getByRole('button', { name: '有库存', exact: true }).click()
    await page.getByRole('button', { name: '缺图', exact: true }).click()
  }

  await expect(page.getByText('B60F002', { exact: true })).toBeVisible()
  await expect(page.getByText('B60F002清仓', { exact: true })).toHaveCount(0)
  await expect(page.getByText('A12F004', { exact: true })).toHaveCount(0)
  await (await toolbarAction(page, '图册', '.catalog-tools')).click()
  await expect(await toolbarAction(page, '图册', '.catalog-tools')).toHaveAttribute('aria-pressed', 'true')
  if (isMobile) await page.keyboard.press('Escape')
  await expect(page.getByText('B60F002', { exact: true })).toBeVisible()
  await (await toolbarAction(page, '列表', '.catalog-tools')).click()
  await page.getByRole('button', { name: /B60F002/ }).click()
  await expect(page.getByRole('dialog')).toContainText('D1')
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  const product = page.getByRole('button', { name: /B60F002/ })
  await expect(product).toBeVisible()
  if (!isMobile) await expect(product).toBeFocused()
  await product.click()
  await expect(page.getByRole('dialog')).toContainText('D1')
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
})

test('catalog units follow the language menu without losing the order draft', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace("role: 'admin'", "role: 'customer'"),
    }),
  )
  await page.goto('/catalog')
  await page.getByRole('searchbox').fill('B60F002')
  const card = page.locator('.tile-card')
  await expect(card).toContainText('1.44 ㎡/箱')
  await page.locator('[data-locale-menu]').click()
  await page.getByRole('menuitemradio', { name: /Русский/ }).click()
  await expect(card).toContainText('1.44 м²/ящ')
  await card.getByRole('button', { name: 'B60F002', exact: true }).click()
  const form = page.locator('#catalog-specification')
  await expect(form).toContainText('1.44 м²/ящ')
  await form.getByRole('spinbutton').fill('2')
  await expect(form).toContainText('2.88 м²')
  await page.locator('[data-locale-menu]').click()
  await page.getByRole('menuitemradio', { name: /中文/ }).click()
  await expect(form).toContainText('1.44 ㎡/箱')
  await expect(form).toContainText('2.88 ㎡')
  await expect(page.locator('main')).not.toContainText('м²')
})

test('catalog shows model totals and orders shades by available boxes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock
        .replace('total_boxes_level1: 20', 'total_boxes_level1: 1094')
        .replace(
          "color_code: 'D1', stock_level: 1, boxes: 20",
          "color_code: 'D2', stock_level: 1, boxes: 992 }, { color_code: 'D3', stock_level: 1, boxes: 102",
        )
        .replace('total_boxes_level2: 5', 'total_boxes_level2: 234')
        .replace('stock_level: 2, boxes: 5', 'stock_level: 2, boxes: 234'),
    }),
  )
  await page.goto('/catalog?product=tile-02')
  const form = page.locator('#catalog-specification')
  await expect(form).toContainText('型号总库存 1,328 箱')
  await expect(form).toContainText('2 个色号可选')
  await form.getByText('单色号下单').click()
  const color = form.getByRole('combobox', { name: '色号' })
  await expect(color).toContainText('D3')
  await expect(color).toContainText('102 箱')
  await color.click()
  await expect(page.getByRole('option')).toHaveText([/D3.*102 箱/, /D2.*992 箱/])
  await page.getByRole('option').last().click()
  await expect(form).toContainText('型号总库存 1,328 箱')
  await form.getByRole('combobox', { name: '等级' }).click()
  await expect(page.getByRole('option')).toHaveText([/L1.*1,094 箱/, /L2.*234 箱/])
})

test('multi-shade order validates all rows and merges the whole grade into the cart', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock
        .replace('total_boxes_level2: 5', 'total_boxes_level2: 15')
        .replace(
          "color_code: 'D2', stock_level: 2, boxes: 5",
          "color_code: 'D2', stock_level: 2, boxes: 5 }, { color_code: 'D1', stock_level: 2, boxes: 10",
        ),
    }),
  )
  await page.goto('/catalog?product=tile-02&level=2')
  const form = page.locator('#catalog-specification')
  await expect(form.getByText('单色号下单')).toBeVisible()
  const d1 = form.getByLabel('D1 箱')
  const d2 = form.getByLabel('D2 箱')
  const add = form.locator('button[type=submit]')
  await expect(add).toBeDisabled()
  await d1.fill('3')
  await d2.fill('6')
  await expect(add).toBeDisabled()
  await d2.fill('2')
  await expect(form.locator('.order-summary')).toContainText('5 箱')
  await expect(form.locator('.order-summary')).toContainText('6.00')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await add.click()
  await expect(add).toBeDisabled()
  await expect(d1).toHaveValue('')
  await d2.fill('4')
  await expect(add).toBeDisabled()
  await d2.fill('1')
  await add.click()
  const items = await page.evaluate(() =>
    JSON.parse(
      localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('cart:current:')) ?? 'cart:current')!,
    ),
  )
  expect(items).toHaveLength(2)
  for (const code of ['D1', 'D2'])
    expect(items).toContainEqual(
      expect.objectContaining({ color_code: code, stock_level: 2, boxes: 3, conversion_rate: 1.2 }),
    )
  await form.getByRole('combobox', { name: '等级' }).click()
  await page.getByRole('option', { name: /^L1/ }).click()
  await expect(form.locator('#catalog-quantity')).toBeVisible()
})

test('multi-shade defaults to mixed pallets and boxes and preserves both drafts', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock
        .replace('total_boxes_level1: 20', 'total_boxes_level1: 300')
        .replace(
          'boxes: 20 }',
          "boxes: 200, boxes_per_pallet: 70 }, {color_code:'D3', stock_level:1, boxes:100, boxes_per_pallet:33 }",
        ),
    }),
  )
  await page.goto('/catalog?product=tile-02')
  const form = page.locator('#catalog-specification')
  const add = form.locator('button[type=submit]')
  await form.getByLabel('D1 托').fill('2')
  await form.getByLabel('D1 箱').fill('5')
  await form.getByLabel('D3 托').fill('3')
  await form.getByLabel('D3 箱').fill('2')
  await expect(add).toBeDisabled()
  await form.getByLabel('D3 箱').fill('1')
  await expect(form.locator('.order-summary')).toContainText('245 箱')
  await expect(form.locator('.order-summary')).toContainText('352.80')
  await form.getByText('单色号下单').click()
  await expect(form.locator('#catalog-quantity')).toBeVisible()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await form.getByText('多色号下单').click()
  await expect(form.locator('.batch-editor')).toHaveCSS('animation-name', 'none')
  await expect(form.getByLabel('D1 托')).toHaveValue('2')
  await expect(form.getByLabel('D1 箱')).toHaveValue('5')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await add.click()
  const items = await page.evaluate(() =>
    JSON.parse(
      localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('cart:current:')) ?? 'cart:current')!,
    ),
  )
  expect(items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ color_code: 'D1', boxes: 145 }),
      expect.objectContaining({ color_code: 'D3', boxes: 100 }),
    ]),
  )
})

test('area calculator rounds up by grade and respects available stock', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: catalogMock }),
  )
  await page.goto('/catalog?product=tile-02')
  const quantity = page.locator('#catalog-quantity')
  const calculator = page.getByRole('button', { name: '目标铺贴面积' })
  const area = page.locator('#target-area')
  const confirm = page.getByRole('button', { name: '确认', exact: true })
  await calculator.click()
  await area.fill('4,32')
  await confirm.click()
  await expect(quantity).toHaveValue('3')
  await page.getByRole('combobox', { name: '等级' }).click()
  await page.getByRole('option', { name: /^L2\b/ }).click()
  await calculator.click()
  await area.fill('6.001')
  await expect(confirm).toBeDisabled()
  await area.fill('4.801')
  await confirm.click()
  await expect(quantity).toHaveValue('5')
  await expect(page.locator('#catalog-specification')).toContainText('6.00 ㎡')
})

test('customer searches across categories, reveals sold-out models and adds a color to the cart', async ({
  page,
  isMobile,
}) => {
  // Linux WebKit runs the entire catalog, cart, account switch, repricing and
  // stock correction flow in one session. Keep individual assertion timeouts.
  test.setTimeout(process.env.CI && isMobile ? 150_000 : 60_000)
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock
        .replace("role: 'admin'", "role: 'customer'")
        .replace('let patch = null', 'let patch = null; let columns')
        .replace('select: () => chain', 'select: (value) => { columns = value; return chain }')
        .replace(
          'if (patch) rows.forEach',
          `
          if (columns === 'product_id, colors, image_url' && window.__stockDropped) {
            rows = rows.map(row => row.product_id === 'tile-02' ? { ...row, colors: row.colors.map(color =>
              color.stock_level === 2 ? { ...color, boxes: 1 } : color
            ) } : row)
          }
          if (patch) rows.forEach
        `,
        )
        .replace(
          'window.__directoryCalls =',
          `

          if (body.action === 'create-order') {
            if(!window.__requoted){
              window.__requoted = true
              window.__firstIntent = body.operationId
              return {data:null,error:{message:'QUOTE_CHANGED'}}
            }
            window.__confirmation = [body.operationId, body.expected]
            window.__submittedItems = body.items
            window.__submittedSubAccount = body.subAccountId
            return { data: { order: { id: '00000000-0000-4000-8000-000000000123' } }, error: null }
          }
          window.__directoryCalls =
        `,
        ),
    }),
  )
  await page.goto('/catalog')
  await page.getByRole('button', { name: '购物车', exact: true }).click()
  const emptyCart = page.getByRole('dialog', { name: '购物车' })
  await expect(emptyCart.getByText('购物车为空')).toBeVisible()
  await emptyCart.getByRole('button', { name: '关闭' }).click()
  const search = page.getByRole('searchbox', { name: '搜索全部分类的型号' })
  await search.fill('b60f002')
  await expect(page.getByRole('button', { name: 'B60F002', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'B60F002清仓', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /^筛选/ }).click()
  await page.getByRole('radio', { name: '含无货', exact: true }).check()
  await page.getByRole('dialog').getByRole('button', { name: '应用', exact: true }).click()
  await expect(page.getByRole('button', { name: 'B60F002清仓', exact: true })).toBeVisible()

  await search.clear()
  await page.getByRole('button', { name: /^12F/ }).first().click()
  await search.fill('B60F002')
  await page.getByRole('button', { name: 'B60F002', exact: true }).click()
  await expect(page.getByRole('combobox', { name: '色号' })).toContainText('D1')
  await expect(page.getByRole('heading', { name: '商品详情与参数' })).toHaveCount(0)
  await page.getByRole('button', { name: '返回', exact: true }).last().click()
  await expect(search).toHaveValue('B60F002')
  await page.getByRole('button', { name: 'B60F002', exact: true }).click()
  const quantity = page.getByRole('spinbutton', { name: /数量/ })
  const addToCart = page.locator('#catalog-specification').getByRole('button', { name: '加入购物车' })
  await expect(addToCart).toBeVisible()
  await expect(addToCart).toHaveCSS('position', 'static')
  const specificationForm = page.locator('#catalog-specification')
  await specificationForm.getByRole('button', { name: '增加', exact: true }).click()
  await expect(quantity).toHaveValue('2')
  await specificationForm.getByRole('button', { name: /全部 · 20 箱/ }).click()
  await expect(quantity).toHaveValue('20')
  await specificationForm.getByRole('button', { name: '减少', exact: true }).click()
  await expect(quantity).toHaveValue('19')
  await quantity.fill('1')
  await addToCart.click()
  await expect(specificationForm.getByRole('button', { name: '已加入（共 1 箱）' })).toBeVisible()
  await expect(page.locator('main header').getByRole('button', { name: '购物车' })).toContainText('1.44 ㎡')
  await page.getByRole('combobox', { name: '等级' }).click()
  await page.getByRole('option', { name: /^L2\b/ }).click()
  await expect(page.getByRole('combobox', { name: '色号' })).toContainText('D2')
  await quantity.fill('6')
  await expect(addToCart).toBeDisabled()
  await quantity.fill('2')
  await expect(page.getByText('2.40 ㎡', { exact: true })).toBeVisible()
  await addToCart.click()
  await expect(page.getByRole('status')).toContainText('已加入 2 箱')
  await page.getByRole('button', { name: '返回', exact: true }).last().click()
  await search.fill('A12F004')
  await page.getByRole('button', { name: 'A12F004', exact: true }).click()
  await page.locator('#catalog-specification').getByRole('button', { name: '加入购物车' }).click()
  const cartButton = page.locator('main header').getByRole('button', { name: '购物车', exact: true })
  await expect(cartButton).toHaveText(/购物车.*4 箱/)
  if (isMobile) await cartButton.tap()
  else await cartButton.click()
  const cart = page.getByRole('dialog', { name: '购物车' })
  await expect(cart).toBeVisible()
  // ProductImage mounts its img lazily when the line enters the viewport.
  await cart.getByText('A12F004', { exact: true }).scrollIntoViewIfNeeded()
  const tileImage = cart.getByRole('img', { name: 'A12F004' })
  await expect(tileImage).toBeVisible()
  await expect.poll(() => tileImage.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await expect(cart.getByText('暂无图片', { exact: true })).toHaveCount(2)
  await expect(cart.getByRole('spinbutton').first()).not.toBeFocused()
  await expect(cart).toHaveCSS('transform', 'none')
  const bounds = (await cart.boundingBox())!
  expect(Math.abs(bounds.x + bounds.width / 2 - page.viewportSize()!.width / 2)).toBeLessThan(2)
  await expect(cart.getByRole('spinbutton', { name: '数量' }).nth(1)).toHaveValue('2')
  await cart.getByText('去下单', { exact: true }).click()
  await expect(page).toHaveURL(/\/checkout$/, { timeout: 15000 })
  await expect(cart).toBeHidden()
  await expect(page.getByRole('button', { name: '加入购物车' })).toHaveCount(0)

  const submit = page.getByRole('button', { name: '提交订单', exact: true })
  await expect(page.getByRole('img', { name: 'A12F004' })).toBeVisible()
  await expect(page.getByText('暂无图片', { exact: true })).toHaveCount(2)
  await expect(page.getByRole('heading', { name: '客户账号（双步选）' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Other customer showroom/ })).toHaveCount(0)
  await expect(page.getByRole('img', { name: 'A12F004' })).toHaveCSS('object-fit', 'cover')
  await expect(page.locator('.sample-face img[alt="A12F004"]')).toHaveCount(1)
  const accountList = page.getByTestId('customer-account-list-scroll')
  const height = await accountList.evaluate((el) => el.clientHeight)
  expect(height).toBeLessThanOrEqual(360)
  expect(await accountList.evaluate((el) => el.scrollHeight)).toBeGreaterThan(height)
  if (page.viewportSize()!.width >= 1024)
    expect((await page.locator('main aside').boundingBox())!.width).toBeGreaterThan(320)
  const findAccount = page.locator('main input[type=search]')
  await findAccount.fill('lotus gaz')
  await expect(accountList.getByRole('button')).toHaveCount(1)
  await accountList.getByRole('button', { name: /LOTUS GAZ INVEST/ }).click()
  await expect(page.locator('main aside')).toContainText('LOTUS GAZ INVEST')
  await expect(page.getByRole('alert').filter({ hasText: '该客户无权订购' })).toBeVisible()
  await expect(submit).toBeDisabled()
  await findAccount.fill('800000059')
  await expect(accountList.getByRole('button')).toHaveCount(1)
  await accountList.getByRole('button').click()
  await findAccount.fill('')
  await expect(accountList.getByRole('button', { name: /Warehouse 59/ })).toHaveAttribute('aria-pressed', 'true')
  expect(await accountList.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  // Wait for Warehouse 59 pricing so a pending quote cannot mask a stale selection.
  await expect(submit).toBeEnabled()
  await findAccount.fill('showroom')
  const branch = page.getByRole('button', { name: /Second showroom/ })
  await expect(branch).toHaveAttribute('aria-pressed', 'false')
  await expect(submit).toBeDisabled()
  await findAccount.clear()
  await expect(accountList.getByRole('button', { name: /Warehouse 59/ })).toHaveAttribute('aria-pressed', 'false')
  await expect(submit).toBeDisabled()
  await findAccount.fill('showroom')
  await page.getByRole('button', { name: /Main showroom/ }).click()
  await expect(page.getByTestId('checkout-balance')).toContainText('预存 · 888.00 UZS')
  await expect(page.getByText(/66\s000\.00 UZS/).first()).toBeVisible()
  await expect(page.getByText(/380\s160\.00 UZS/).first()).toBeVisible()
  await expect(page.getByText(/销售汇率 · 2026-12-01/)).toBeVisible()
  await expect(page.locator('aside').getByTestId('checkout-remaining')).toContainText(/379\s272\.00 UZS/)
  const site = page.getByRole('switch', { name: '工地价' })
  await expect(site).toHaveAttribute('aria-checked', 'false')
  await site.click()
  await expect(page.getByText(/78\s000\.00 UZS/).first()).toBeVisible()
  await expect(page.getByTestId('checkout-remaining')).toContainText(/413\s832\.00 UZS/)
  await page.evaluate(() => Reflect.set(window, '__quoteUnavailable', true))
  await branch.click()
  await expect(site).toHaveCount(0)
  await expect(page.getByTestId('checkout-balance')).toContainText('欠款 · 12.34 USD')
  await expect(page.getByTestId('checkout-balance')).not.toContainText('888')
  await expect(page.getByText(/66\s000\.00 UZS/)).toHaveCount(0)
  await expect(page.getByText(/暂时无法获取价格/)).toBeVisible()
  await expect(submit).toBeEnabled()
  await expect(page.getByTestId('checkout-remaining')).toContainText('暂无法估算')
  await page.evaluate(() => Reflect.set(window, '__quoteUnavailable', false))
  if (page.viewportSize()!.width < 768) {
    await expect(page.locator('main').getByRole('button', { name: /刷新/ })).toHaveCount(0)
    await pullPage(page)
  } else
    await page
      .locator('section')
      .filter({ has: page.locator('#pricing-country') })
      .getByRole('button', { name: '刷新', exact: true })
      .last()
      .click()
  await expect(submit).toBeEnabled()
  await expect(page.getByText(/4\.65 USD/).first()).toBeVisible()
  await expect(page.getByText('单价', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('小计', { exact: true }).first()).toBeVisible()
  await submit.click()
  await expect(page.locator('#truck-no')).toBeFocused()
  await page.locator('#truck-no').fill('85864dba')
  await page.evaluate(() => Reflect.set(window, '__stockDropped', true))
  await submit.click()
  await expect(page.getByText('原订 2 箱，当前可订 1 箱')).toBeVisible()
  await expect(submit).toBeDisabled()
  expect(await page.evaluate(() => Reflect.get(window, '__submittedItems'))).toBeUndefined()
  await page.getByRole('button', { name: '改为 1 箱' }).click()
  await expect(submit).toBeEnabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
  await submit.click()
  await expect(page.getByText(/订单内容或价格已变化/)).toBeVisible()
  expect(await page.evaluate(() => Reflect.get(window, '__submittedItems'))).toBeUndefined()
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(page).toHaveURL(/\/orders\/[^/]+\/pay$/)
  const confirmation = await page.evaluate(() => Reflect.get(window, '__confirmation'))
  expect(confirmation[0]).toMatch(/^[0-9a-f-]{36}$/)
  expect(confirmation[1]).toHaveLength(3)
  expect(confirmation[0]).toBe(await page.evaluate(() => Reflect.get(window, '__firstIntent')))
  expect(await page.evaluate(() => Reflect.get(window, '__submittedItems'))).toEqual([
    { product_id: 'tile-02', stock_level: 1, color_code: 'D1', boxes: 1 },
    { product_id: 'tile-02', stock_level: 2, color_code: 'D2', boxes: 1 },
    { product_id: 'tile-01', stock_level: 1, color_code: 'D1', boxes: 1 },
  ])
  expect(await page.evaluate(() => Reflect.get(window, '__submittedSubAccount'))).toBe('sub-2')
})

const stockRangeMock = catalogMock
  .replace(
    'records.v_products_with_colors = [product, other, soldOut]',
    `records.v_products_with_colors = [0, 1, 49, 50, 51, 99, 100, 101].map((boxes, i) => ({
    ...product, product_id: 'stock-' + i, model: 'STOCK-' + boxes,
    category: boxes >= 100 ? '60F' : '12F',
    total_boxes_level1: boxes === 100 ? 60 : boxes,
    total_boxes_level2: boxes === 100 ? 40 : 0,
    colors: boxes > 0 ? [{ color_code: 'D1', stock_level: 1, boxes }] : [],
  }))`,
  )
  .replace("role: 'admin'", "role: 'customer'")

test('catalog stock presets, custom ranges, cancel and reset work at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: stockRangeMock }),
  )
  await page.goto('/catalog')
  const search = page.getByRole('searchbox')
  await search.fill('STOCK-')
  const cards = page.getByRole('button', { name: /^STOCK-/ })
  await expect(cards).toHaveCount(7)
  const openFilters = () => page.getByRole('button', { name: /^筛选/ }).click()
  const apply = () => page.getByRole('dialog').getByRole('button', { name: '应用', exact: true }).click()
  for (const [name, count] of [
    ['1–50 箱', 3],
    ['≥50 箱', 5],
    ['≥100 箱', 2],
    ['含无货', 8],
  ] as const) {
    await openFilters()
    await page.getByRole('radio', { name, exact: true }).check()
    await expect(page.getByRole('dialog').getByRole('button', { name: '应用', exact: true })).toContainText(
      String(count),
    )
    await apply()
    await expect(cards).toHaveCount(count)
  }
  // Search and stock constraints intersect. Grade 1 + grade 2 totals qualify the 100-box model.
  await openFilters()
  await page.getByRole('radio', { name: '自定义', exact: true }).check()
  const min = page.getByRole('spinbutton', { name: '最少箱数' })
  const max = page.getByRole('spinbutton', { name: '最多箱数' })
  await min.fill('100')
  await max.fill('50')
  await expect(page.getByRole('dialog').getByRole('button', { name: '应用', exact: true })).toBeDisabled()
  await min.fill('50')
  await max.fill('100')
  expect(await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: '/tmp/catalog-stock-filter-mobile.png', fullPage: true })
  await apply()
  await expect(cards).toHaveCount(4)
  await expect(page.getByRole('button', { name: 'STOCK-100', exact: true })).toBeVisible()
  await search.fill('STOCK-1')
  await expect(cards).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'STOCK-100', exact: true })).toBeVisible()
  await openFilters()
  await page.getByRole('radio', { name: '含无货', exact: true }).check()
  await page.getByRole('dialog').getByRole('button', { name: '取消', exact: true }).click()
  await expect(cards).toHaveCount(1)
  await search.fill('STOCK-49')
  await expect(page.getByText('没有符合条件的商品', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '重置箱数', exact: true }).first().click()
  await expect(page.getByRole('button', { name: 'STOCK-49', exact: true })).toBeVisible()
  // Upper-only custom range includes zero; custom 0–0 finds sold-out models only.
  await openFilters()
  await page.getByRole('radio', { name: '自定义', exact: true }).check()
  await min.fill('0')
  await max.fill('0')
  await apply()
  await search.clear()
  await expect(page.getByText('60F', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /^12F/ }).first().click()
  await expect(cards).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'STOCK-0', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('stock filters update category totals before opening a category', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: stockRangeMock }),
  )
  await page.goto('/catalog')
  await page.getByRole('button', { name: /^筛选/ }).click()
  await page.getByRole('radio', { name: '≥100 箱', exact: true }).check()
  await page.getByRole('dialog').getByRole('button', { name: '应用', exact: true }).click()
  await expect(page.getByText('12F', { exact: true })).toHaveCount(0)
  await expect(page.getByText('201 箱', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /^60F/ }).first().click()
  await expect(page.getByRole('button', { name: 'STOCK-100', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'STOCK-101', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'STOCK-99', exact: true })).toHaveCount(0)
})

for (const lang of ['ru', 'uz', 'en']) {
  test(`stock filter dialog fits at 320px in ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 })
    await page.addInitScript((locale) => localStorage.setItem('app:locale', locale), lang)
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({ contentType: 'application/javascript', body: stockRangeMock }),
    )
    await page.goto('/catalog')
    await page.locator('main header button[aria-expanded]').last().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('radio')).toHaveCount(6)
    await dialog.getByRole('radio').last().check()
    await expect(dialog.getByRole('spinbutton')).toHaveCount(2)
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await expect(dialog).not.toContainText('__MISSING.')
  })
}

for (const [theme, locale, width] of [
  ['light', 'en', 1440],
  ['dark', 'en', 1440],
  ['light', 'uz', 390],
  ['dark', 'ru', 320],
] as const) {
  test(`commerce refinement ${theme} ${locale} at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript(
      ({ theme, locale }) => {
        localStorage.setItem('app:theme', theme)
        localStorage.setItem('app:locale', locale)
      },
      { theme, locale },
    )
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: catalogMock.replace("role: 'admin'", "role: 'customer'"),
      }),
    )
    const capture = async (stage: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await expect(page.locator('main')).not.toContainText('__MISSING.')
      await page.screenshot({
        path: `/tmp/commerce-${testInfo.project.name}-${width}-${theme}-${stage}.png`,
        fullPage: true,
        animations: 'disabled',
        scale: 'css',
      })
    }
    await page.goto('/catalog')
    await expect(page.locator('main').getByRole('button', { name: /^12F/ })).toBeVisible()
    await capture('categories')
    await page.getByRole('searchbox').fill('B60F002')
    await expect(page.getByRole('button', { name: 'B60F002', exact: true })).toBeVisible()
    await capture('products')
    await page.getByRole('button', { name: 'B60F002', exact: true }).click()
    const form = page.locator('#catalog-specification')
    await expect(form).toBeVisible()
    await expect(page.getByRole('heading', { name: 'B60F002', exact: true })).toHaveCount(1)
    await expect(page.getByRole('heading', { name: 'B60F002', exact: true, level: 1 })).toBeVisible()
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY)).toBe('none')
    if (width < 768) {
      const bottomPadding = await page.locator('main').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))
      expect(bottomPadding).toBeLessThanOrEqual(16)
      const panel = page.locator('main .scroll-mt-40')
      const trailingSpace = await panel.evaluate((el) => {
        const last = Array.from(el.children)
          .filter((child) => child.getClientRects().length)
          .pop()!
        return (
          document.documentElement.scrollHeight - Math.max(innerHeight, last.getBoundingClientRect().bottom + scrollY)
        )
      })
      expect(trailingSpace).toBeLessThanOrEqual(20)
      await form.getByRole('button', { name: /.+/ }).last().scrollIntoViewIfNeeded()
      const action = (await form.getByRole('button', { name: /.+/ }).last().boundingBox())!
      await expect(page.locator('.mobile-nav')).toHaveCount(0)
      expect(action.y + action.height).toBeLessThanOrEqual(page.viewportSize()!.height)
    }
    await capture('detail')
    await form.getByRole('button', { name: /.+/ }).last().click()
    await page.locator('main header button[aria-expanded]').first().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('spinbutton')).toHaveValue('1')
    await dialog.getByRole('spinbutton').locator('..').getByRole('button').last().click()
    await expect(dialog.getByRole('spinbutton')).toHaveValue('2')
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await capture('cart')
    await dialog.locator('footer button').click()
    await expect(page).toHaveURL(/\/checkout$/)
    await expect(page.getByRole('button', { name: /Second showroom/ })).toBeVisible()
    await page.getByRole('button', { name: /Second showroom/ }).click()
    const breadcrumb = page.locator('.app-header nav[aria-label]')
    await expect(breadcrumb.locator('a[href="/catalog"]')).toBeVisible()
    await expect(breadcrumb.locator('[aria-current="page"]')).toBeVisible()
    await expect(page.locator('main nav [aria-current="page"]')).toHaveCount(0)
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      await page.emulateMedia({ reducedMotion })
      const layers = await page.locator('.studio').evaluate((el) =>
        ['::before', '::after'].map((layer) => {
          const style = getComputedStyle(el, layer)
          return [style.animationName, style.backgroundImage, style.pointerEvents, style.position, style.backgroundSize]
        }),
      )
      const motion = reducedMotion === 'no-preference'
      expect(layers).toEqual([
        [
          motion ? 'grid-drift' : 'none',
          expect.stringContaining('linear-gradient'),
          'none',
          'fixed',
          expect.stringContaining(width < 768 ? '40px' : '48px'),
        ],
        [
          motion ? 'grid-drift, grid-breathe' : 'none',
          expect.stringContaining('radial-gradient'),
          'none',
          'fixed',
          expect.stringContaining(width < 768 ? '80px' : '96px'),
        ],
      ])
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await capture('checkout')
    const submit = page.locator(width >= 1024 ? 'aside button' : 'div.fixed button').last()
    await expect(submit).toBeEnabled()
    await expect(submit).toBeInViewport()
    if (width < 768) {
      const action = (await submit.boundingBox())!
      const actionBar = (await page.locator('.checkout-actions').boundingBox())!
      expect(actionBar.height).toBeLessThanOrEqual(72)
      await expect(page.locator('.mobile-nav')).toHaveCount(0)
      expect(action.y + action.height).toBeLessThanOrEqual(page.viewportSize()!.height)
      expect(actionBar.y + actionBar.height).toBeGreaterThanOrEqual(page.viewportSize()!.height - 24)
    }
  })
}

async function waitForMaterialPreview(dialog: Locator) {
  const stage = dialog.getByRole('img', { name: '铺贴预览', includeHidden: true })
  await expect(stage).toHaveAttribute('aria-busy', 'false', { timeout: 15000 })
  await expect(stage).toBeVisible()
}

for (const [series, width, height] of [
  ['60F', 600, 600],
  ['36E', 300, 600],
  ['12F', 600, 1200],
] as const) {
  test('paving dimensions respect actual limits for ' + series, async ({ page }) => {
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: catalogMock.replace("model: 'A12F004', category: '12F'", `model: 'A${series}004', category: '${series}'`),
      }),
    )
    await page.goto('/catalog?product=tile-01')
    await page.getByRole('button', { name: '铺贴设置', exact: true }).click()
    const tools = page.locator('.paving-tools')
    await tools.locator('summary').click()
    for (const [name, max] of [
      [/砖宽/, width],
      [/砖长/, height],
    ] as const) {
      const field = tools.getByRole('spinbutton', { name })
      await expect(field).toHaveValue(String(max))
      await expect(field).toHaveAttribute('max', String(max))
      await field.fill(String(max - 7))
      await expect(field).toHaveValue(String(max - 7))
      await field.fill(String(max + 7))
      await expect(field).toHaveValue(String(max))
    }
  })
}

// Wait for the page entrance transform to finish before comparing exact canvas coordinates in WebKit.
async function waitForLayout(target: Locator) {
  await target.evaluate(async (el) => {
    const transitions: Promise<Animation>[] = []
    for (let node: Element | null = el; node; node = node.parentElement) {
      for (const anim of node.getAnimations()) {
        if (anim.playState === 'running' && anim.effect?.getTiming().iterations !== Infinity)
          transitions.push(anim.finished)
      }
    }
    await Promise.allSettled(transitions)
    await new Promise(requestAnimationFrame)
  })
}

test('showroom applies paving and window light to one canvas across all four scenes', async ({ page }) => {
  // Software WebGL renders four scenes and rebuilds the texture atlas in this test.
  test.setTimeout(90000)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: catalogMock }),
  )
  await page.goto('/catalog?product=tile-01')
  const stage = page.locator('.stage canvas')
  await expect(stage).toBeVisible({ timeout: 18000 })
  const node = await stage.elementHandle()
  const specs = page.locator('#catalog-specification')
  await waitForLayout(stage)
  const specBounds = await specs.boundingBox()
  const bounds = await stage.boundingBox()
  await page.getByRole('button', { name: '铺贴设置', exact: true }).click()
  await expect(page.locator('.paving-tools')).toBeVisible()
  expect(await stage.boundingBox()).toEqual(bounds)
  expect(await specs.boundingBox()).toEqual(specBounds)
  const tools = page.locator('.paving-tools')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: '自然光' }).click()
  await page.getByRole('button', { name: '暖光模式' }).click()
  await tools.getByRole('button', { name: '错缝' }).click()
  await tools.getByRole('button', { name: '米色' }).click()
  await tools.getByRole('slider', { name: '缝隙间距' }).press('ArrowRight')
  await expect(page.getByRole('button', { name: '拼板预览' })).toHaveAttribute('aria-pressed', 'false')
  for (const name of ['客厅地铺', '室内墙面', '外墙铺贴', '悬浮单砖']) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect(tools.getByRole('slider', { name: '缝隙间距' })).toHaveValue('5')
    await expect(page.getByRole('button', { name: name === '外墙铺贴' ? '天空反射' : '模拟窗光' })).toBeVisible()
    if (name === '外墙铺贴') {
      await tools.getByRole('slider', { name: '缝隙间距' }).press('ArrowRight')
      await expect(tools.getByRole('slider', { name: '缝隙间距' })).toHaveValue('6')
      await tools.getByRole('slider', { name: '缝隙间距' }).press('ArrowLeft')
    }
    await expect(tools.getByRole('button', { name: '米色' })).toHaveAttribute('aria-pressed', 'true')
    expect(await stage.evaluate((el, first) => el === first, node)).toBe(true)
  }
  await page.getByRole('button', { name: '沉浸展厅' }).click()
  await expect(page.getByRole('dialog').locator('.paving-tools')).toBeVisible()
  await tools.getByText('更多设置', { exact: true }).click()
  await expect(tools).toContainText('600 × 1200 毫米 · 2 片/箱')
  await expect(tools.getByRole('spinbutton', { name: /砖宽/ })).toHaveValue('600')
  await expect(tools.getByRole('spinbutton', { name: /砖长/ })).toHaveValue('1200')
  await tools.getByRole('combobox', { name: '拼图列数' }).click()
  await page.getByRole('option', { name: '2', exact: true }).click()
  await expect(tools.getByText('2 个纹面')).toBeVisible({ timeout: 15000 })
  expect(await stage.evaluate((el, first) => el === first, node)).toBe(true)
  await tools.getByRole('button', { name: '关闭' }).click()
  await expect(tools).toBeHidden()
})

for (const reducedMotion of [false, true]) {
  test(`material layout opens on demand and remains usable with reduced motion ${reducedMotion}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 })
    await page.emulateMedia({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' })
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: catalogMock.replace("role: 'admin'", "role: 'customer'"),
      }),
    )
    await page.route(/\/src\/lib\/productShowroom\.ts(?:\?.*)?$/, (route) => route.abort())
    await page.goto('/catalog')
    await page.getByRole('searchbox').fill('A12F004')
    await page.getByRole('button', { name: 'A12F004', exact: true }).click()
    const preview = page.getByRole('button', { name: '铺贴预览', exact: true })
    await expect(preview).toBeVisible()
    await expect(page.getByRole('heading', { name: 'A12F004', exact: true })).toHaveCount(1)
    expect(
      await page.evaluate(() =>
        performance.getEntriesByType('resource').some((entry) => /ProductMaterialPreview/.test(entry.name)),
      ),
    ).toBe(false)
    await preview.click()
    const dialog = page.getByRole('dialog')
    await waitForMaterialPreview(dialog)
    await expect(dialog.getByRole('button', { name: '模拟窗光' })).toHaveCount(reducedMotion ? 0 : 1)
    await expect(dialog.getByRole('button', { name: /俯视|透视/ })).toHaveCount(0)
    const beige = dialog.getByRole('button', { name: '米色', exact: true })
    await beige.click()
    await expect(beige).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.getByRole('button', { name: '暖灰' })).toHaveAttribute('aria-pressed', 'false')
    if (reducedMotion) {
      await expect(dialog.locator('canvas')).toHaveCount(0)
      await expect(dialog.getByText('静态铺贴示意', { exact: true })).toBeVisible()
      await expect(dialog.locator('svg image')).toHaveCount(16)
    } else {
      await expect(dialog.locator('canvas')).toBeVisible()
    }
    await dialog.getByRole('button', { name: '错缝', exact: true }).click()
    await expect(dialog.getByRole('button', { name: '错缝', exact: true })).toHaveAttribute('aria-pressed', 'true')
    const spacing = dialog.getByRole('slider', { name: '缝隙间距' })
    await spacing.focus()
    await page.keyboard.press('ArrowRight')
    await expect(spacing).toHaveValue('5')
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.screenshot({
      path: `/tmp/material-preview-${reducedMotion ? 'static' : 'interactive'}.png`,
      animations: 'disabled',
    })
    if (!reducedMotion) {
      await dialog.locator('canvas').dispatchEvent('webglcontextlost')
      await expect(dialog.locator('canvas')).toHaveCount(0)
      await expect(dialog.getByText('静态铺贴示意', { exact: true })).toBeVisible()
    }
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('[role=dialog] canvas')).toHaveCount(0)
    await preview.click()
    await waitForMaterialPreview(dialog)
    await expect(page.getByRole('slider', { name: '缝隙间距' })).toHaveValue('5')
    await expect(beige).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.getByRole('button', { name: '错缝', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
    if (reducedMotion) {
      const trigger = page.getByRole('button', { name: '放大查看 A12F004' })
      await trigger.click()
      const viewer = page.getByRole('dialog', { name: 'A12F004', exact: true })
      await expect(viewer).toBeVisible()
      expect(await viewer.boundingBox()).toEqual({ x: 0, y: 0, width: 320, height: 740 })
      await expect(viewer.getByRole('button', { name: '适应窗口' })).toBeInViewport()
      await viewer.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(trigger).toBeFocused()
    }
    await page.locator('#catalog-specification').getByRole('button', { name: '加入购物车' }).click()
    await expect(page.getByRole('status')).toContainText('已加入 1 箱')
  })
}

test('preview image failure shows a usable fallback and keeps the cart available', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace("role: 'admin'", "role: 'customer'"),
    }),
  )
  await page.route('https://images.example/tile.png', (route) => route.abort())
  await page.route(/\/src\/lib\/productShowroom\.ts(?:\?.*)?$/, (route) => route.abort())
  await page.goto('/catalog')
  await page.getByRole('searchbox').fill('A12F004')
  await page.getByRole('button', { name: 'A12F004', exact: true }).click()
  await page.getByRole('button', { name: '铺贴预览', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('status')).toContainText('图片加载失败')
  await expect(dialog.locator('canvas')).toHaveCount(0)
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await page.locator('#catalog-specification').getByRole('button', { name: '加入购物车' }).click()
  await expect(page.getByRole('status')).toContainText('已加入 1 箱')
})

for (const staticMode of [false, true]) {
  test(`layout proportions, grout, crop and local texture work in ${staticMode ? 'static' : '3D'} preview`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ reducedMotion: staticMode ? 'reduce' : 'no-preference' })
    await page.addInitScript((dark) => localStorage.setItem('app:theme', dark ? 'dark' : 'light'), staticMode)
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: catalogMock.replace("role: 'admin'", "role: 'customer'"),
      }),
    )
    await page.route('https://images.example/tile.png', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="1380"><defs><linearGradient id="stone"><stop stop-color="#e7e0d4"/><stop offset="1" stop-color="#f6f2e9"/></linearGradient></defs><path fill="url(#stone)" d="M0 0h600v1200H0z"/><g fill="none" stroke="#b7ac9c" opacity=".5"><path d="M-80 900Q200 800 180 500T700 40" stroke-width="5"/><path d="M-40 910Q220 815 192 505T720 60" stroke-width="2"/><path d="M50 1250Q260 1060 430 1030T670 700" stroke-width="3"/></g><path fill="#000" d="M0 1200h600v180H0z"/><path fill="none" stroke="#fff" stroke-width="9" d="M35 1260l12 45 12-28 12 28 12-45m12 12 15-12v45m14-35q24-24 24 0l-24 35h26"/></svg>',
      }),
    )
    await page.route(/\/src\/lib\/productShowroom\.ts(?:\?.*)?$/, (route) => route.abort())
    await page.goto('/catalog')
    await page.getByRole('searchbox').fill('A12F004')
    await page.getByRole('button', { name: 'A12F004', exact: true }).click()
    await page.getByRole('button', { name: '铺贴预览', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '铺贴预览 · A12F004', includeHidden: true })
    await waitForMaterialPreview(dialog)
    const opener = dialog.getByRole('button', { name: '更多设置' })
    await expect(dialog).toHaveCSS('opacity', '1')
    const stage = dialog.locator('[role="img"]')
    const previewBounds = await stage.boundingBox()
    await dialog.getByRole('button', { name: '错缝', exact: true }).click()
    await dialog.getByRole('button', { name: '米色', exact: true }).click()
    await opener.click()
    const sheet = page.getByRole('dialog', { name: '更多设置' })
    await expect(sheet).toBeVisible()
    await expect
      .poll(() =>
        sheet.evaluate((el) => {
          const viewport = window.visualViewport
          const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight
          return Math.abs(el.getBoundingClientRect().bottom - bottom)
        }),
      )
      .toBeLessThan(1)
    expect(await stage.boundingBox()).toEqual(previewBounds)
    await expect(sheet).toContainText('600 × 1200 毫米 · 2 片/箱')
    await expect(sheet.getByRole('spinbutton', { name: /砖宽/ })).toHaveValue('600')
    await expect(sheet.getByRole('spinbutton', { name: /砖长/ })).toHaveValue('1200')
    await expect(sheet.getByRole('alert')).toHaveCount(0)
    await expect(sheet.getByRole('combobox', { name: '填缝颜色' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(opener).toBeFocused()
    expect(await stage.boundingBox()).toEqual(previewBounds)
    await dialog.locator('[role="img"]').scrollIntoViewIfNeeded()
    await page.screenshot({
      path: `/tmp/tile-layout-${testInfo.project.name}-${staticMode ? 'static' : 'top'}.png`,
      scale: 'css',
    })
    if (!staticMode) {
      const skylight = dialog.getByRole('button', { name: '模拟窗光' })
      const original = await dialog.locator('canvas').screenshot()
      await expect(dialog.getByRole('button', { name: /俯视|透视/ })).toHaveCount(0)
      await skylight.click()
      await expect(skylight).toHaveAttribute('aria-pressed', 'true')
      expect((await dialog.locator('canvas').screenshot()).equals(original)).toBeFalsy()
      await skylight.click()
      const canvasBounds = (await dialog.locator('canvas').boundingBox())!
      await page.mouse.move(canvasBounds.x + canvasBounds.width / 2, canvasBounds.y + canvasBounds.height / 2)
      if (testInfo.project.name === 'mobile-safari') {
        await dialog.locator('canvas').dispatchEvent('wheel', { deltaY: -120 })
      } else {
        await page.mouse.wheel(0, -120)
      }
      await expect(dialog.getByRole('button', { name: '俯视' })).toHaveCount(0)
      await dialog.locator('[role="img"]').scrollIntoViewIfNeeded()
      const rendered = await dialog.locator('canvas').screenshot()
      const pixels = await page.evaluate(async (png) => {
        const image = new Image()
        image.src = `data:image/png;base64,${png}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        const data = context.getImageData(0, 0, canvas.width, canvas.height).data
        let dark = 0
        let stone = 0
        for (let i = 0; i < data.length; i += 4) {
          const [r, g, b, alpha] = [data[i], data[i + 1], data[i + 2], data[i + 3]]
          if (alpha > 128 && r < 60 && g < 60 && b < 60) dark++
          if (alpha > 128 && r > 150 && b > 100 && r - b > 8 && g - b > 3) stone++
        }
        return { dark: dark / (data.length / 4), stone: stone / (data.length / 4) }
      }, rendered.toString('base64'))
      expect(pixels.dark).toBeLessThan(0.02)
      expect(pixels.stone).toBeGreaterThan(0.03)
      await page.screenshot({ path: `/tmp/tile-layout-${testInfo.project.name}-perspective.png`, scale: 'css' })
      await dialog.locator('canvas').dispatchEvent('webglcontextlost')
    }
    await expect(dialog.locator('svg image')).toHaveCount(18)
    const board = dialog.locator('[role="img"] > div > svg')
    await expect(board).toHaveAttribute('viewBox', '0 0 2412 4812')
    await expect(board.locator(':scope > rect')).toHaveAttribute('fill', '#c9b99f')
    await opener.click()
    const file = sheet.locator('input[type="file"]')
    await file.setInputFiles({ name: 'wrong.txt', mimeType: 'text/plain', buffer: Buffer.from('invalid') })
    await expect(sheet.getByRole('alert')).toContainText('5 MB')
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 120
      canvas.height = 60
      const context = canvas.getContext('2d')!
      context.fillStyle = '#ff0000'
      context.fillRect(0, 0, 60, 60)
      context.fillStyle = '#0000ff'
      context.fillRect(60, 0, 60, 60)
      return canvas.toDataURL('image/png').split(',')[1]
    })
    await file.setInputFiles({ name: 'texture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
    await waitForMaterialPreview(dialog)
    await expect(sheet.getByRole('button', { name: '恢复商品图片' })).toBeVisible()
    const readTexturePixel = async (y = 0.5) => {
      const href = await dialog.locator('svg image').first().getAttribute('href')
      return page.evaluate(
        async ({ source, y }) => {
          const image = new Image()
          image.src = source!
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 1
          const context = canvas.getContext('2d')!
          const x = Math.floor(image.naturalWidth / 2)
          context.drawImage(image, x, Math.floor(y * image.naturalHeight), 1, 1, 0, 0, 1, 1)
          return [...context.getImageData(0, 0, 1, 1).data]
        },
        { source: href, y },
      )
    }
    await expect(sheet.getByRole('combobox', { name: '图片显示' })).toHaveCount(0)
    // A landscape source turns counterclockwise on a portrait tile.
    // Both ends remain visible until the customer explicitly zooms in.
    const vertical = sheet.getByRole('slider', { name: '垂直裁切' })
    const zoom = sheet.getByRole('slider', { name: '裁切缩放' })
    await expect.poll(async () => (await readTexturePixel(0.05))[2]).toBeGreaterThan(240)
    await expect.poll(async () => (await readTexturePixel(0.95))[0]).toBeGreaterThan(240)
    await zoom.fill('2')
    await vertical.fill('100')
    await expect.poll(async () => (await readTexturePixel())[0]).toBeGreaterThan(240)
    await vertical.fill('0')
    await expect.poll(async () => (await readTexturePixel())[2]).toBeGreaterThan(240)
    await zoom.fill('1')
    await sheet.getByRole('combobox', { name: '拼图列数' }).click()
    await page.getByRole('option', { name: '2', exact: true }).click()
    await expect.poll(async () => (await readTexturePixel())[0]).toBeGreaterThan(240)
    const textures = await dialog
      .locator('svg image')
      .evaluateAll((images) => images.slice(0, 3).map((image) => image.getAttribute('href')))
    expect(textures[0]).not.toEqual(textures[1])
    expect(textures[0]).toEqual(textures[2])
    await expect(sheet.getByRole('alert')).toHaveCount(0)
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await sheet.getByRole('button', { name: '恢复商品图片' }).click()
    await waitForMaterialPreview(dialog)
    await expect(sheet.getByRole('button', { name: '恢复商品图片' })).toHaveCount(0)
    await sheet.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(sheet).toBeHidden()
    await page.setViewportSize({ width: 1280, height: 900 })
    await dialog.locator('summary').click()
    await expect(dialog).toContainText('600 × 1200 毫米 · 2 片/箱')
    await expect(dialog.getByRole('spinbutton', { name: /砖宽/ })).toHaveValue('600')
    await expect(dialog.getByRole('spinbutton', { name: /砖长/ })).toHaveValue('1200')
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(page.locator('[role=dialog] canvas')).toHaveCount(0)
  })
}

test('same-series shortcuts respect stock and reset the selected quantity', async ({ page, isMobile }) => {
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1600, height: 960 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: stockRangeMock }),
  )
  await page.goto('/catalog')
  await page.getByRole('searchbox').fill('STOCK-49')
  await page.getByRole('button', { name: 'STOCK-49', exact: true }).click()
  await expect(page).toHaveURL(/\/catalog\?product=stock-2$/)
  if (isMobile) {
    await expect(page.getByRole('heading', { name: /同系列商品/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'STOCK-50', exact: true })).toHaveCount(0)
    await expect(page.locator('.mobile-nav')).toHaveCount(0)
    await page.setViewportSize({ width: 1024, height: 844 })
  }
  await expect(page.getByRole('heading', { name: /同系列商品/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^STOCK-(0|100|101)$/ })).toHaveCount(0)
  await page.locator('#catalog-quantity').fill('12')
  const related = page.getByRole('button', { name: 'STOCK-50', exact: true })
  await related.scrollIntoViewIfNeeded()
  const thumbnail = related.locator('.sample-face img')
  await expect(thumbnail).toHaveCSS('object-position', '50% 0%')
  // A square sample in the wider related-product slot should trim evenly, without stretching.
  await expect(thumbnail).toHaveCSS('--tile-visible', '1')
  // Measure the final crop after the 1.04x image entrance has settled.
  await expect(thumbnail).toHaveClass(/photo-ready/)
  const fit = await thumbnail.evaluate(async (img) => {
    await Promise.all(img.getAnimations().map((a) => a.finished))
    const frame = img.parentElement!
    const box = frame.getBoundingClientRect()
    const face = img.getBoundingClientRect()
    return {
      coverage: Math.min(face.width / frame.clientWidth, face.height / frame.clientHeight),
      offset: Math.abs(face.top + face.height / 2 - box.top - box.height / 2),
      ratio: face.width / face.height,
    }
  })
  expect(fit.coverage).toBeCloseTo(1, 2)
  expect(fit.offset).toBeLessThan(1)
  expect(fit.ratio).toBeCloseTo(1, 2)
  await related.click()
  await expect(page).toHaveURL(/\/catalog\?product=stock-3$/)
  await expect(page.getByRole('heading', { name: 'STOCK-50', exact: true })).toBeVisible()
  await expect(page.locator('#catalog-quantity')).toHaveValue('1')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
  await page.goBack()
  await expect(page.getByRole('searchbox')).toHaveValue('STOCK-49')
  await page.goForward()
  await expect(page.getByRole('heading', { name: 'STOCK-50', exact: true })).toBeVisible()
})

test('catalog tab restores the product link and order draft after visiting orders', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock
        .replace("role: 'admin'", "role: 'customer'")
        .replace("category: '60F', image_url: null", "category: '60F'"),
    }),
  )
  await page.goto('/catalog?product=tile-02')
  const title = page.getByRole('heading', { name: 'B60F002', exact: true })
  const grade = page.getByRole('combobox', { name: '等级' })
  const quantity = page.locator('#catalog-quantity')
  await grade.click()
  await page.getByRole('option', { name: /^L2\b/ }).click()
  await quantity.fill('3')
  await page.getByRole('button', { name: '客厅地铺' }).click()
  await page
    .locator('a[href="/orders"]')
    .first()
    .evaluate((link: HTMLAnchorElement) => link.click())
  await expect(page).toHaveURL(/\/orders$/)
  await expect(page.locator('.stage canvas')).toHaveCount(0)
  await page.locator('a[href="/catalog"]:visible').first().click()
  await expect(page).toHaveURL(/\/catalog\?product=tile-02$/)
  await expect(title).toBeVisible()
  await expect(grade).toContainText('L2')
  await expect(page.getByRole('combobox', { name: '色号' })).toContainText('D2')
  await expect(quantity).toHaveValue('3')
  await expect(page.getByRole('button', { name: '客厅地铺' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.stage canvas')).toBeVisible()
  await page.reload()
  await expect(title).toBeVisible()
  await page.locator('main header').getByRole('button', { name: '返回', exact: true }).click()
  await expect(page).toHaveURL(/\/catalog$/)
  await expect(page.getByRole('searchbox')).toBeVisible()
})

for (const mode of ['offline', 'unpriced', 'no-rate']) {
  test('checkout submits ' + mode + ' without inventing a price', async ({ page }) => {
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: catalogMock.replace("role: 'admin'", "role: 'customer'").replace(
          "if(body.action==='balances')",
          `
     if(body.action==='create-order'){
       window.__pending=body.expected
       return {data:{order:{id:'00000000-0000-4000-8000-000000000123'}},error:null}
     }
     if(body.action==='quote'){
       if('${mode}'==='offline')return {data:null,error:{message:'offline'}}
       const priced='${mode}'==='no-rate'
       return {data:{quote:{currency:'USD',price_basis:'m2',items:body.items.map(i=>({...i,m2_per_box:1.44,unit_price:priced?5.5:null,line_total:priced?7.92:null}))}},error:null}
     }
     if(body.action==='balances')`,
        ),
      }),
    )
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto('/catalog')
    await page.getByRole('searchbox').fill('B60F002')
    await page.getByRole('button', { name: 'B60F002', exact: true }).click()
    await page.locator('#catalog-specification').getByRole('button', { name: '加入购物车' }).click()
    await page.locator('main header').getByRole('button', { name: '返回', exact: true }).click()
    await page.locator('.cart-dock').getByRole('button', { name: '去下单' }).click()
    await page.getByRole('button', { name: /Main showroom/ }).click()
    const submit = page.getByRole('button', { name: '提交订单', exact: true })
    await expect(submit).toBeEnabled()
    await page.locator('#truck-no').fill('10F002AW')
    await expect(page.getByTestId('checkout-remaining')).toContainText('暂无法估算')
    if (mode === 'no-rate') await expect(page.getByText(/5\.50 USD/).first()).toBeVisible()
    await submit.click()
    await expect(page).toHaveURL(/000000000123\/pay$/)
    const expected = await page.evaluate(() => Reflect.get(window, '__pending'))
    if (mode === 'offline') expect(expected).toEqual([])
    else expect(expected[0].unit_price).toBe(mode === 'no-rate' ? 5.5 : null)
  })
}

test('catalog sidebar and cart summary preserve a selection through checkout', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace("role: 'admin'", "role: 'customer'"),
    }),
  )
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.goto('/catalog')
  const toggle = page.getByRole('button', { name: '侧边导航' })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('.app-sidebar nav a').first()).toHaveAccessibleName(/.+/)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.getByRole('searchbox').fill('B60F002')
  await page.getByRole('button', { name: 'B60F002', exact: true }).click()
  await page.locator('#catalog-specification').getByRole('button', { name: '加入购物车' }).click()
  await page.locator('main header').getByRole('button', { name: '返回', exact: true }).click()
  const dock = page.locator('.cart-dock')
  await expect(dock).toContainText('1.44 ㎡')
  await expect(dock).toBeInViewport()
  expect(await dock.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await dock.getByRole('button', { name: '去下单' }).click()
  await expect(page).toHaveURL(/\/checkout$/)
  await expect(page.locator('main')).toContainText('B60F002')
  await expect(page.locator('main')).toContainText('1.44 ㎡/箱')
})

const pagedCatalog = catalogMock
  .replace(
    'records.v_products_with_colors = [product, other, soldOut]',
    "records.v_products_with_colors = Array.from({length:96},(_,i)=>({...product,product_id:'p'+String(i).padStart(3,'0'),model:'ZP'+i}))",
  )
  .replace('let patch = null', 'let patch = null, cursor, take')
  .replace('gt: () => chain', 'gt: (key,id) => {cursor=id;return chain}')
  .replace('limit: () => chain', 'limit: n => {take=n;return chain}')
  .replace(
    'if(ids)rows=',
    `if(table==='v_products_with_colors' && cursor) {
      if(cursor==='p047' && window.holdPage) {
        window.holdPage=false
        const ok = await new Promise(resolve => window.finishPage=resolve)
        if(!ok) return {data:null,error:{message:'Second page unavailable'}}
      }
      rows=rows.filter(row=>row.product_id>cursor).slice(0,take)
    }
    if(ids)rows=`,
  )

const compactDirectory = pagedCatalog
  .replace(
    /if \(name === 'catalog_compact'\).*/,
    `if (name === 'catalog_compact') return {
      data: records.v_products_with_colors.map(p => [p.product_id, p.model, p.category, p.image_url,
        p.remark, p.conversion_rate, null, 0, p.total_boxes_level1, p.total_boxes_level2, ['D1']])
    }`,
  )
  .replace(
    'function from(table) {',
    `function from(table) {
       if (table === 'v_products_with_colors') {
         const query = {
           select: () => query,
           in: async (key, ids) => {
             const attempts = window.detailBatches ??= []
             attempts.push(ids)
             if (attempts.length === 1) {
               const ok = await new Promise(resolve => window.releaseDetails = resolve)
               if(!ok) return {error:{message:'offline'}}
             }
             return {data:records[table].filter(row => ids.includes(row[key]))}
           }
         }
         return query
       }`,
  )

for (const guest of [false, true]) {
  test(
    'compact directory is searchable before page details arrive for ' + (guest ? 'guest' : 'admin'),
    async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 680 })
      if (guest) await page.addInitScript(() => Reflect.set(window, '__catalogGuest', true))
      await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
        route.fulfill({ contentType: 'application/javascript', body: compactDirectory }),
      )
      await page.goto(guest ? '/guest/products' : '/admin/products')
      const count = page.locator('.catalog-tools [aria-live=polite]')
      await expect(count).toHaveText('96 / 96')
      const batches = () =>
        page.evaluate(() => Reflect.get(window, 'detailBatches')?.map((batch: string[]) => batch.length))
      await expect.poll(batches).toEqual([48])
      const search = page.locator('.catalog-tools input[type=search]')
      const inspect = (model: string) =>
        page.locator('button.catalog-list-cells').filter({ hasText: model }).first().click()
      if (guest) {
        await search.fill('ZP95')
        await expect(count).toHaveText('1 / 96')
        await inspect('ZP95')
        const dialog = page.getByRole('dialog', { name: 'ZP95' })
        await expect(dialog).toContainText('D1')
        await page.evaluate(() => Reflect.get(window, 'releaseDetails')(false))
        await expect(dialog).not.toContainText('商品加载失败')
        await expect(dialog).toContainText('D1')
        await expect(dialog.getByRole('button', { name: /替换|删除/ })).toHaveCount(0)
        expect(await batches()).toEqual([48, 1])
      } else {
        await inspect('ZP0')
        const dialog = page.getByRole('dialog', { name: 'ZP0' })
        await expect(dialog.getByRole('status')).toBeVisible()
        await page.evaluate(() => Reflect.get(window, 'releaseDetails')(false))
        await expect(dialog.getByRole('alert')).toContainText('商品加载失败')
        await dialog.getByRole('button', { name: '重试', exact: true }).click()
        await expect(dialog).toContainText('D1')
        await expect(dialog.getByRole('button', { name: '替换', exact: true })).toBeEnabled()
        expect(await batches()).toEqual([48, 48])
      }
    },
  )
}

for (const fail of [false, true]) {
  test(
    'product directory previews the first page before ' +
      (fail ? 'a failed page and pull retry' : 'finishing the search index'),
    async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 680 })
      await page.addInitScript(() => Reflect.set(window, 'holdPage', true))
      await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
        route.fulfill({ contentType: 'application/javascript', body: pagedCatalog }),
      )
      await page.goto('/admin/products')
      const rows = page.locator('button.catalog-list-cells')
      const count = page.locator('.catalog-tools [aria-live=polite]')
      await expect(rows).toHaveCount(48)
      await expect(count).toHaveText(/加载中/)
      await expect(await toolbarAction(page, '批量导入图册', '.catalog-tools')).toBeDisabled()
      await page.getByRole('button', { name: '图册', exact: true }).click()
      await expect(page.locator('.tile-card')).toHaveCount(48)
      await page.getByRole('button', { name: 'ZP0', exact: true }).click()
      await expect(page.getByRole('dialog', { name: 'ZP0' })).toBeVisible()
      if (fail) {
        await page.evaluate(() => Reflect.get(window, 'finishPage')(false))
        await expect(page.getByRole('dialog', { name: 'ZP0' })).toHaveCount(0)
        await expect(page.locator('main [role=alert]')).toContainText('下拉刷新库存')
        await expect(page.locator('.tile-card')).toHaveCount(0)
        await pullPage(page)
        await expect(count).toHaveText('96 / 96')
        await expect(page.locator('.tile-card')).toHaveCount(48)
        return
      }
      await page.keyboard.press('Escape')
      await page.locator('.catalog-tools input[type=search]').fill('ZP95')
      await expect(page.locator('.tile-grid[aria-busy=true]')).toBeVisible()
      await page.evaluate(() => Reflect.get(window, 'finishPage')(true))
      await expect(count).toHaveText('1 / 96')
      await expect(page.locator('.tile-card')).toHaveCount(1)
      await expect(page.locator('.tile-card')).toContainText('ZP95')
      await expect(await toolbarAction(page, '批量导入图册', '.catalog-tools')).toBeEnabled()
    },
  )
}

test('admin gallery scrolls over clipped images and keeps a stable page height', async ({ page, isMobile }) => {
  // WebKit mobile does not expose a wheel device. Check the chain and page movement separately.
  const scroll = (dy: number) =>
    isMobile ? page.evaluate((delta) => window.scrollBy(0, delta), dy) : page.mouse.wheel(0, dy)
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: pagedCatalog,
    }),
  )
  await page.goto('/admin/products')
  await (await toolbarAction(page, '图册', '.catalog-tools')).click()
  const photo = page.locator('.sample-face img').first()
  await expect(photo).toHaveCSS('object-fit', 'cover')
  const header = page.locator('.app-header')
  const tools = page.locator('.catalog-tools')
  await expect(tools).not.toHaveCSS('background-size', /3px 3px$/)
  await page.evaluate(() => window.scrollTo(0, 6))
  await expect(header).not.toHaveClass(/app-header--scrolled/)
  await page.evaluate(() => window.scrollTo(0, 80))
  await expect(header).toHaveClass(/app-header--scrolled/)
  await expect(tools).not.toHaveCSS('background-size', /3px 3px$/)
  const before = await page.evaluate(() => document.documentElement.scrollHeight)
  await photo.hover()
  await expect(page.locator('.sample-face').first()).toHaveCSS('overscroll-behavior-y', 'auto')
  await scroll(750)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(400)
  await expect(header).toHaveCSS('background-size', /3px 3px$/)
  await expect(tools).toHaveCSS('background-size', /3px 3px$/)
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(before)
  await page.locator('.tile-card').nth(15).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  const y = await page.evaluate(() => scrollY)
  await scroll(550)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y + 200)
})

test('showroom keeps the order draft across room, immersive and photo views', async ({ page, isMobile }) => {
  test.setTimeout(60000)
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace(
        "image_url: 'https://images.example/tile.png'",
        "$&, image_urls: ['https://images.example/tile.png','https://images.example/tile2.png']",
      ),
    }),
  )
  await page.route('https://images.example/tile*.png', (r) =>
    r.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      ...(process.env.SHOWROOM_IMAGE
        ? { path: process.env.SHOWROOM_IMAGE, contentType: 'image/webp' }
        : {
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="700"><rect width="500" height="700" fill="#b0a290"/><path d="M0 450L500 120" stroke="white" stroke-width="8"/></svg>',
          }),
    }),
  )
  if (!isMobile) await page.setViewportSize({ width: 2280, height: 960 })
  await page.goto('/catalog?product=tile-01')
  const input = page.locator('#catalog-quantity')
  await input.fill('3')
  const capture = async (name: string) => {
    // Keep screenshots used by assertions below. Local review images are optional.
    if (process.env.CI && !process.env.SHOWROOM_DIR) return
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    const filename = name + (isMobile ? '-mobile' : '') + '.png'
    return page.screenshot({
      path: process.env.SHOWROOM_DIR ? process.env.SHOWROOM_DIR + '/' + filename : test.info().outputPath(filename),
      scale: 'css',
      animations: 'disabled',
    })
  }
  const stage = page.locator('.stage canvas')
  await expect(stage.or(page.getByText('当前使用原图，可打开铺贴预览'))).toBeVisible({ timeout: 18000 })
  if (!(await stage.count())) {
    expect(
      isMobile || !(await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))),
    ).toBeTruthy()
    await expect(input).toHaveValue('3')
    return
  }
  await expect(page.locator('.stage')).toHaveAttribute('aria-busy', 'false')
  if (!isMobile) {
    const header = await page.locator('.catalog-tools').boundingBox()
    const panel = await page.locator('#catalog-specification').locator('..').boundingBox()
    expect(panel?.width).toBeCloseTo(header!.width, 0)
    expect(panel?.x).toBeCloseTo(header!.x, 0)
    const settings = page.getByRole('button', { name: '铺贴设置', exact: true })
    await settings.hover()
    await expect(page.getByRole('tooltip')).toContainText('缝隙')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('tooltip')).toBeHidden()
    await page.mouse.move(0, 0)
  }
  await waitForLayout(stage)
  const bounds = await stage.boundingBox()
  const checkStage = async () => expect(await stage.boundingBox()).toEqual(bounds)
  await capture('tile')
  const panel = page.getByRole('button', { name: '拼板预览' })
  await panel.click()
  await expect(panel).toHaveAttribute('aria-pressed', 'true')
  await capture('panel')
  await panel.click()
  for (let i = 0; i < 16; i++) await stage.locator('..').press('ArrowRight')
  await capture('back')
  await stage.locator('..').press('Home')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const preview = page.getByRole('button', { name: '铺贴预览', exact: true })
  // Compare the rendered tile without toolbar hover/focus styles.
  const rect = (await stage.boundingBox())!
  const image = () =>
    page.screenshot({
      clip: {
        x: rect.x + rect.width * 0.25,
        y: rect.y + rect.height * 0.3,
        width: rect.width * 0.5,
        height: rect.height * 0.4,
      },
    })
  await stage.locator('..').press('ArrowRight')
  await stage.locator('..').press('ArrowUp')
  await capture('rotated')
  const single = await image()
  await preview.click()
  await expect(preview).toHaveAttribute('aria-pressed', 'true')
  await capture('board')
  if (isMobile) {
    await expect(page.getByRole('button', { name: /俯视|透视/ })).toHaveCount(0)
  } else {
    await page.getByRole('button', { name: '俯视', exact: true }).click()
    await expect(page.getByRole('button', { name: '俯视', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await capture('board-top')
  }
  await preview.click()
  await capture('restored')
  await expect.poll(async () => (await image()).equals(single)).toBe(true)
  const before = await stage.screenshot()
  await stage.locator('..').press('ArrowRight')
  await expect.poll(async () => !(await stage.screenshot()).equals(before)).toBe(true)
  await page.getByRole('button', { name: '客厅地铺' }).click()
  await expect(page.getByRole('button', { name: '客厅地铺' })).toHaveAttribute('aria-pressed', 'true')
  await checkStage()
  await capture('floor')
  await page.getByRole('button', { name: '沉浸展厅' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('canvas')).toBeVisible()
  await dialog.getByRole('button', { name: '室内墙面' }).click()
  await dialog.getByRole('button', { name: '自然光' }).click()
  await expect(dialog.getByRole('button', { name: '室内墙面' })).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByRole('button', { name: '暖光模式' })).toBeVisible()
  await capture('wall')
  const exterior = dialog.getByRole('button', { name: '外墙铺贴' })
  await exterior.click()
  await expect(exterior).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByRole('button', { name: '暖光模式' })).toBeVisible()
  await capture('exterior')
  await dialog.getByRole('button', { name: '退出展厅' }).click()
  await expect(dialog).toBeHidden()
  await expect(stage).toBeVisible()
  await page.getByRole('button', { name: '沉浸展厅' }).click()
  await dialog.locator('canvas').dblclick()
  await expect(dialog).toBeHidden()
  if (isMobile) {
    await expect(stage).toBeVisible()
    await page.getByRole('button', { name: '沉浸展厅' }).click()
    await dialog.locator('canvas').evaluate((canvas) => {
      const host = canvas.parentElement!
      const touch = { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 120 }
      host.dispatchEvent(new PointerEvent('pointerdown', { ...touch, clientY: 120 }))
      host.dispatchEvent(new PointerEvent('pointerup', { ...touch, clientY: 230 }))
    })
    await expect(dialog).toBeHidden()
  }
  // The native close event moves the canvas back into the page after the dialog is hidden.
  await expect(stage).toBeVisible()
  await checkStage()
  await page.getByRole('button', { name: '原图', exact: true }).click()
  const photo = page.locator('.photo-stage')
  await expect(photo.locator('button[aria-pressed]')).toHaveCount(2)
  expect(await photo.boundingBox()).toEqual(bounds)
  await photo.locator('button[aria-pressed]').last().click()
  await expect(photo.getByText('2/2')).toBeVisible()
  await capture('photo')
  expect(await photo.boundingBox()).toEqual(bounds)
  await expect(input).toHaveValue('3')
  await page.getByRole('button', { name: '加入购物车' }).click()
  await expect(page.getByRole('status')).toContainText('已加入 3 箱')
})

test('catalog faces are selectable and manual corrections follow the current model', async ({ page, isMobile }) => {
  test.setTimeout(60000)
  // Use the actual catalog sheet when available. CI has no access to the local image archive.
  const sample =
    'docs/product-images/assets/v1/4e437487b713d3030d00f4d692e55991a34e9022639ced596452ba2df514b765/detail.webp'
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace('A12F004', 'J12G955').replace("role: 'admin'", "role: 'customer'"),
    }),
  )
  await page.route('https://images.example/tile.png', (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      ...(existsSync(sample)
        ? { path: sample, contentType: 'image/webp' }
        : {
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1137"><path fill="#b09988" d="M0 0h534v1060H0z"/><path fill="#efdec3" d="M534 0h532v1060H534z"/><path fill="#b2c7c9" d="M1066 0h534v1060h-534z"/><path d="M0 1060h1600v77H0z"/><path fill="white" d="M700 1070h120v48H700z"/></svg>',
          }),
    }),
  )
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 })
  await page.goto('/catalog?product=tile-01')
  const stage = page.locator('.stage')
  const face = stage.locator('[aria-live]')
  await expect(face).toContainText('1 / 3', { timeout: 18000 })
  const snap = async (name: string) => {
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    await page.screenshot({ path: test.info().outputPath(name + '.png'), scale: 'css', animations: 'disabled' })
  }
  await snap('single')
  const orderAction = page.locator('#catalog-specification button[type=submit]')
  await expect(orderAction).toBeInViewport({ ratio: 1 })
  if (isMobile) {
    const action = (await orderAction.boundingBox())!
    await expect(page.locator('.mobile-nav')).toHaveCount(0)
    expect(action.y + action.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  }
  await page.locator('#catalog-quantity').fill('3')
  await stage.getByRole('button', { name: '下一纹面' }).click()
  await expect(face).toContainText('2 / 3')
  await snap('second')
  await page.getByRole('button', { name: '客厅地铺' }).click()
  await snap('lounge')
  await page.getByRole('button', { name: '室内墙面' }).click()
  await snap('gallery')
  await page.getByRole('button', { name: '悬浮单砖' }).click()
  await expect(face).toContainText('2 / 3')
  const preview = page.getByRole('button', { name: '铺贴设置', exact: true })
  await preview.click()
  const dialog = page.locator('.paving-tools')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('3 个纹面')).toBeVisible()
  await snap('pattern')
  if (isMobile) {
    await expect(page.getByRole('button', { name: /俯视|透视/ })).toHaveCount(0)
  } else {
    const top = dialog.getByRole('button', { name: '俯视', exact: true })
    await top.click()
    await expect(dialog.getByRole('button', { name: '透视', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await stage.locator('canvas').dispatchEvent('wheel', { deltaY: -120 })
    await expect(dialog.getByRole('button', { name: '透视', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await dialog.getByRole('button', { name: '透视', exact: true }).click()
    await snap('overhead')
  }
  await dialog.getByText('更多设置', { exact: true }).click()
  const settings = dialog
  const columns = settings.getByRole('combobox', { name: '拼图列数' })
  await columns.click()
  await page.getByRole('option', { name: '2', exact: true }).click()
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(face).toContainText('1 / 2')
  await expect(page.locator('#catalog-quantity')).toHaveValue('3')
  await preview.click()
  await expect(dialog).toBeVisible()
  await dialog.getByText('更多设置', { exact: true }).click()
  await expect(columns).toContainText('2')
  await columns.click()
  await page.getByRole('option', { name: '自动', exact: true }).click()
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(face).toContainText('1 / 3')
  await preview.click()
  const random = dialog.getByRole('button', { name: '随机纹路' })
  const again = dialog.getByRole('button', { name: '换一组' })
  await expect(again).toBeDisabled()
  await random.click()
  await expect(random).toHaveAttribute('aria-pressed', 'true')
  await expect(again).toBeEnabled()
  await again.click()
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(stage.locator('[aria-live]')).toHaveCount(0)
  await preview.click()
  await expect(random).toHaveAttribute('aria-pressed', 'true')
  await random.click()
  await expect(again).toBeDisabled()
  await dialog.getByText('更多设置', { exact: true }).click()
  await columns.click()
  await page.getByRole('option', { name: '1', exact: true }).click()
  await expect(dialog.getByText('1 个纹面')).toBeVisible()
  await expect(random).toHaveCount(0)
})

test('catalog sheets match the face counts in the local image archive', async ({ page }) => {
  const archive = 'docs/product-images'
  const manifest = archive + '/product-images.json'
  test.skip(!existsSync(manifest), 'Optional local catalog archive')
  test.setTimeout(60000)
  const { assets } = JSON.parse(readFileSync(manifest, 'utf8')) as {
    assets: { id: string; sources: { path: string }[] }[]
  }
  await page.goto('/')
  const examples = new Map([
    ['B12J801-1.jpg', 4],
    ['B12J802-1.jpg', 4],
    ['W12J576.jpg', 4],
    ['W12J577.jpg', 4],
    ['W12J578.jpg', 4],
    ['B12J804-1.jpg', 4],
    ['B12J805-1.jpg', 4],
    ['B12J806.jpg', 4],
    ['W12J576-1#-ok0806.jpg', 4],
    ['W12J578-2#中鱼骨-2-a补ok.jpg', 4],
    ['B60F605=B12F453.jpg', 8],
    ['J12G955.jpg', 3],
    ['J12F6096.jpg', 9],
  ])
  const counts = new Map([
    ['两', 2],
    ['二', 2],
    ['三', 3],
    ['四', 4],
    ['六', 6],
    ['九', 9],
  ])
  let checked = 0
  for (const { id, sources } of assets) {
    const name = sources
      .map((s) => s.path.split('/').pop()!)
      .find((file) => /一石[两二三四六九]面|单面/.test(file) || examples.has(file))
    if (!name) continue
    const expected = examples.get(name) ?? (name.includes('单面') ? 1 : counts.get(name.match(/一石(.)面/)![1]))
    const data = readFileSync(archive + '/assets/v1/' + id + '/detail.webp').toString('base64')
    const count = await page.evaluate(
      async ({ data, id }) => {
        const modulePath = '/src/lib/tilePreviewTexture.ts'
        const { analyzeTilePreviewImage } = await import(modulePath)
        const image = new Image()
        image.src = 'data:image/webp;base64,' + data + '#/assets/v1/' + id + '/detail.webp'
        await image.decode()
        const { columns, rows } = analyzeTilePreviewImage(image, true)
        return (columns.seams.length + 1) * (rows.seams.length + 1)
      },
      { data, id },
    )
    expect.soft(count, name).toBe(expected)
    checked++
  }
  expect(checked).toBeGreaterThan(0)
})

test('mobile showroom keeps the preview large while 13 shades scroll independently', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace(
        "[{ color_code: 'D1', stock_level: 1, boxes: 20 }]",
        'Array.from({length:13}, (_,i) => ({color_code:"D"+(i+1), stock_level:1, boxes:100+i, boxes_per_pallet:70}))',
      ),
    }),
  )
  await page.goto('/catalog?product=tile-01')
  const list = page.locator('.batch-editor .overflow-y-auto')
  await expect(list).toBeVisible()
  const stage = page.locator('.stage')
  await expect(stage).toBeVisible()
  expect((await stage.boundingBox())!.height).toBeGreaterThanOrEqual(260)
  const lastShade = page.getByLabel('D13 箱', { exact: true })
  await lastShade.scrollIntoViewIfNeeded()
  await lastShade.fill('2')
  expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect(page.locator('.order-summary')).toContainText('2 箱')
  await expect(page.locator('#catalog-specification button[type=submit]')).toBeInViewport({ ratio: 1 })
})

test('mobile showroom gives extra viewport height to the preview', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: catalogMock }),
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/catalog?product=tile-01')
  const stage = page.locator('.stage')
  const form = page.locator('#catalog-specification')
  await expect(form).toBeVisible()
  await expect(stage).toBeVisible()
  const initial = (await stage.boundingBox())!
  await page.setViewportSize({ width: 390, height: 944 })
  await expect.poll(async () => (await stage.boundingBox())!.height - initial.height).toBeGreaterThan(95)
  const bottom = await form.evaluate((el) => el.getBoundingClientRect().bottom)
  expect(bottom).toBeGreaterThan(920)
  expect(bottom).toBeLessThanOrEqual(944)
})

test('narrow showroom and layout controls fit translated labels', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.addInitScript(() => {
    localStorage.setItem('app:locale', 'ru')
    localStorage.setItem('app:theme', 'dark')
  })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace("role: 'admin'", "role: 'customer'"),
    }),
  )
  await page.route('https://images.example/tile.png', (r) =>
    r.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="200"><rect width="900" height="200" fill="#524a3a"/><path stroke="#ccc" stroke-width="3" d="M100 0v200M200 0v200M300 0v200M400 0v200M500 0v200M600 0v200M700 0v200M800 0v200"/></svg>',
    }),
  )
  await page.goto('/catalog?product=tile-01')
  const count = page.locator('.stage [aria-live]')
  await expect(count).toContainText('1 / 9', { timeout: 18000 })
  const labels = page.locator('.stage-tools button')
  await expect(labels).toHaveCount(5)
  for (const label of await labels.all()) await expect(label).toHaveAccessibleName(/.+/)
  expect(
    await labels.evaluateAll((buttons) => buttons.every((button) => button.scrollWidth <= button.clientWidth)),
  ).toBe(true)
  await page.getByRole('button', { name: 'Предыдущий рисунок' }).click()
  await expect(count).toContainText('9 / 9')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.screenshot({ path: test.info().outputPath('narrow.png'), scale: 'css' })
  const button = (await page.locator('#catalog-specification button[type=submit]').boundingBox())!
  await expect(page.locator('.mobile-nav')).toHaveCount(0)
  expect(button.y + button.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  await page.getByRole('button', { name: 'Настройки укладки' }).click()
  const dialog = page.locator('.paving-tools')
  await expect(dialog.getByText('Рисунков: 9')).toBeVisible()
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: test.info().outputPath('narrow-layout.png'), scale: 'css' })
})

for (const size of [33, 70]) {
  test(`pallet ordering converts ${size} boxes per pallet`, async ({ page }) => {
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: catalogMock.replace('boxes: 20 }', `boxes: 150, boxes_per_pallet: ${size} }`),
      }),
    )
    await page.goto('/catalog?product=tile-02')
    const form = page.locator('#catalog-specification')
    const quantity = form.getByRole('spinbutton')
    const byPallet = form.getByRole('button', { name: '托', exact: true })
    const byBox = form.getByRole('button', { name: '箱', exact: true })
    await quantity.fill('12')
    // Compare both unit modes at rest, after the first data reveal.
    await form.evaluate(async (el) => {
      const reveals = el.getAnimations({ subtree: true }).filter((a) => a.effect?.getTiming().duration === 320)
      await Promise.all(reveals.map((a) => a.finished))
    })
    const inputBounds = await quantity.boundingBox()
    const cartButton = form.getByRole('button', { name: '加入购物车' })
    const cartBounds = await cartButton.boundingBox()
    await byPallet.click()
    await expect(quantity).toHaveValue('1')
    expect(await quantity.boundingBox()).toEqual(inputBounds)
    expect(await cartButton.boundingBox()).toEqual(cartBounds)
    await byBox.click()
    await expect(quantity).toHaveValue('12')
    await byPallet.click()
    await expect(quantity).toHaveAttribute('max', String(Math.floor(150 / size)))
    await quantity.fill('2')
    await expect(form).toContainText((size * 2 * 1.44).toFixed(2))
    await form.getByRole('button', { name: '箱', exact: true }).click()
    await expect(quantity).toHaveValue(String(size * 2))
    await form.getByRole('button', { name: '托', exact: true }).click()
    await form.getByRole('button', { name: '加入购物车' }).click()
    await expect(quantity).toHaveAttribute('max', String(Math.floor(150 / size) - 2))
    if (size === 70) await expect(quantity).toBeDisabled()
  })
}

test('paving requests zoom on demand and keeps the board usable if unavailable', async ({ page }) => {
  const base = 'https://images.example/assets/v1/' + 'b'.repeat(64)
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace('https://images.example/tile.png', base + '/detail.webp'),
    }),
  )
  await page.route(base + '/detail.webp', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240"><rect width="480" height="240" fill="gray"/></svg>',
    }),
  )
  let requests = 0
  await page.route(base + '/zoom.webp', (route) => {
    requests++
    return route.fulfill({ status: 404, body: '' })
  })
  await page.goto('/catalog?product=tile-01')
  const board = page.getByRole('button', { name: '铺贴预览', exact: true })
  await expect(page.locator('.stage canvas')).toBeVisible({ timeout: 18000 })
  expect(requests).toBe(0)
  await board.click()
  await expect.poll(() => requests).toBe(1)
  await expect(board).toHaveAttribute('aria-pressed', 'true')
  await board.click()
  await expect(board).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.stage canvas')).toBeVisible()
})

test('missing receipt variant blocks ordering until a stocked option is selected', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace("role: 'admin'", "role: 'customer'"),
    }),
  )
  await page.goto('/catalog?product=tile-02&level=2&color=missing')
  const form = page.locator('#catalog-specification')
  const qty = form.locator('#catalog-quantity')
  const add = form.locator('button[type=submit]')
  await expect(qty).toBeDisabled()
  await expect(qty).toHaveValue('0')
  await expect(form.getByRole('button', { name: '增加', exact: true })).toBeDisabled()
  await expect(form.getByRole('button', { name: /全部 · 0 箱/ })).toBeDisabled()
  await expect(add).toBeDisabled()
  await form.getByRole('combobox', { name: '色号' }).click()
  await page.getByRole('option', { name: /D2/ }).click()
  await expect(qty).toHaveValue('1')
  await qty.fill('5')
  await add.click()
  await expect(qty).toBeDisabled()
  await expect(add).toBeDisabled()
  const filledCart = page.locator('main header .cart-filled')
  await expect(filledCart.locator('.cart-dot')).toBeVisible()
  const icon = filledCart.locator('svg')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(icon).toHaveCSS('animation-name', /cart-feedback/)
  await expect(icon).toHaveCSS('animation-duration', '0.32s')
  await expect(icon).toHaveCSS('animation-iteration-count', '1')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(icon).toHaveCSS('animation-name', 'none')
  await expect(filledCart.locator('.cart-count')).toContainText('5 箱')
  await page.goto('/catalog?product=tile-01&level=2&color=D2')
  await expect(qty).toBeDisabled()
  await expect(add).toBeDisabled()
  await form.getByRole('combobox', { name: '等级' }).click()
  await page.getByRole('option', { name: /^L1\b/ }).click()
  await expect(qty).toBeEnabled()
  await expect(add).toBeEnabled()
  await page.goto('/catalog?product=tile-03')
  await expect(form.getByRole('button', { name: '收藏型号' })).toBeVisible()
  for (const level of [1, 2]) {
    await expect(form.getByRole('button', { name: '到货提醒 L' + level })).toBeEnabled()
  }
  await expect(qty).toHaveCount(0)
  await expect(add).toHaveCount(0)
})

test('mobile catalog pull refresh reads fresh stock once and keeps the selected category and mode', async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const mock = stockRangeMock.replace(
    "if (name === 'catalog_compact') return",
    `
    if (name === 'catalog_compact') {
      window.__stockReads = (window.__stockReads || 0) + 1
      if (window.__stockReads === 2) {
        await new Promise(resolve => { window.__finishRead = resolve })
        records.v_products_with_colors[7].total_boxes_level1=321
      }
      if (window.__stockReads === 3) return {error: new Error('offline')}
    }
    if (name === 'catalog_compact') return`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/catalog')
  const rail = page.getByRole('button', { name: '60F', exact: true })
  await rail.click()
  await page.getByRole('button', { name: '快速采购', exact: true }).click()
  const panel = page.locator('.sample-panel')
  const tray = page.locator('main > .tile-pull')
  const reads = () => page.evaluate(() => Reflect.get(window, '__stockReads'))
  const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : null
  async function drag(target: Locator, distance: number) {
    const rect = (await target.boundingBox())!
    const x = Math.round(rect.x + rect.width / 2)
    const y = Math.round(rect.y + 16)
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      for (const dy of [20, distance])
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + dy }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await target.evaluate(
        (el, { x, y, distance }) => {
          for (const [type, dy] of [
            ['touchstart', 0],
            ['touchmove', 20],
            ['touchmove', distance],
            ['touchend', 0],
          ] as const) {
            const event = new Event(type, { bubbles: true, cancelable: true })
            Object.defineProperty(event, 'touches', {
              value: type === 'touchend' ? [] : [{ clientX: x, clientY: y + dy }],
            })
            el.dispatchEvent(event)
          }
        },
        { x, y, distance },
      )
    }
  }
  await expect(panel).toContainText('201 箱')
  await drag(rail, 140)
  await drag(panel, 52)
  expect(await reads()).toBe(1)
  await drag(panel, 140)
  await expect(tray).toHaveAttribute('data-state', 'refreshing')
  await drag(panel, 140)
  expect(await reads()).toBe(2)
  await page.evaluate(() => Reflect.get(window, '__finishRead')())
  await expect(tray).toHaveText('库存已更新')
  await expect(panel.locator('.quick-model').last()).toContainText('321 箱')
  await expect(rail).toHaveAttribute('aria-pressed', 'true')
  await expect(tray).toHaveCSS('height', '0px')
  await drag(panel, 140)
  await expect(tray).toHaveText('刷新失败')
  await expect(panel.locator('.quick-model').last()).toContainText('321 箱')
  expect(await reads()).toBe(3)
})

test('mobile category keeps its products across quick ordering and gallery modes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: stockRangeMock.replace("'60F' : '12F'", "'60F' : '12S;处理;6.5'"),
    }),
  )
  await page.goto('/catalog')
  const category = page.getByRole('button', { name: '12S;处理', exact: true })
  await expect(category).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '快速采购', exact: true }).click()
  await expect(page.locator('.quick-model')).toHaveCount(5)
  await page.locator('.quick-model').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.locator('body')).not.toContainText('12S;处理;6.5')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '商品图册', exact: true }).click()
  await expect(category).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.tile-grid button')).toHaveCount(5)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('mobile catalog shows models immediately and remembers the category across searches', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: stockRangeMock }),
  )
  await page.goto('/catalog')
  const grid = page.locator('.tile-grid')
  await expect(grid.getByRole('button')).toHaveCount(5)
  const second = page.getByRole('button', { name: '60F', exact: true })
  await second.click()
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(grid.getByRole('button')).toHaveCount(2)
  const search = page.getByRole('searchbox')
  await search.fill('STOCK-49')
  await expect(page.getByRole('button', { name: 'STOCK-49', exact: true })).toBeVisible()
  await search.clear()
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await grid.getByRole('button', { name: /^STOCK-100/ }).click()
  await expect(page).toHaveURL(/product=stock-6/)
})

test('customer catalog places the first category directly under the compact tools', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: stockRangeMock }),
  )
  await page.goto('/catalog')
  const first = page.getByRole('button', { name: /^12F/ }).first()
  await expect(first).toBeVisible()
  for (const width of [1680, 1024, 320]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(page.locator('.tile-grid')).toHaveCount(width === 320 ? 1 : 0)
    const row = await first.boundingBox()
    const tools = await page.locator('.catalog-tools').boundingBox()
    expect(row!.y).toBeLessThanOrEqual(210)
    expect(tools!.height).toBeLessThanOrEqual(width === 320 ? 112 : 96)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    if (width > 320) {
      const cart = await page.locator('.catalog-cart').boundingBox()
      const search = await page.locator('.catalog-search').boundingBox()
      expect(Math.abs(cart!.y - search!.y)).toBeLessThan(4)
      expect(search!.x + search!.width).toBeLessThan(cart!.x)
    }
  }
})

test('reservation-only model opens from inventory and can be added to cart', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  const mock = catalogMock
    .replace("role: 'admin'", "role: 'customer'")
    .replace('total_boxes_level1: 20', 'reserved_boxes: 20, total_boxes_level1: 20')
    .replace('stock_level: 1, boxes: 20', 'stock_level: 1, boxes: 20, reserved_boxes: 20')
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/catalog?model=A12F004&level=1&color=D1')
  const form = page.locator('#catalog-specification')
  await expect(form).toContainText('含预留 20 箱')
  await expect(form).toContainText('可订 20 箱')
  await form.getByRole('button', { name: '加入购物车' }).click()
  await expect(page.locator('main header').getByRole('button', { name: '购物车', exact: true })).toHaveText(
    /购物车.*1 箱/,
  )
})

test('quick order returns to the same filtered list for continuous ordering', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: catalogMock }),
  )
  await page.goto('/catalog')
  await page.getByRole('searchbox').fill('A12F004')
  const toolbar = page.locator('.catalog-search')
  const mode = toolbar.getByRole('button', { name: '快速采购' })
  await expect(mode).toBeVisible()
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    const input = (await toolbar.getByRole('searchbox').boundingBox())!
    const toggle = (await mode.boundingBox())!
    expect(Math.abs(input.y - toggle.y)).toBeLessThan(2)
    expect(input.width).toBeGreaterThan(110)
    expect(input.x + input.width).toBeLessThanOrEqual(toggle.x)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await mode.click()
  for (const boxes of [1, 2]) {
    await page
      .getByRole('button', { name: /^A12F004/ })
      .first()
      .click()
    await expect(page.locator('.showroom-panel')).toHaveCount(0)
    await page.locator('#catalog-quantity').fill('1')
    await page.locator('#catalog-specification button[type=submit]').click()
    await expect(page.getByRole('button', { name: '快速采购' })).toHaveAttribute('aria-pressed', 'true')
    expect(
      await page.evaluate(
        () =>
          JSON.parse(
            localStorage.getItem(
              Object.keys(localStorage).find((k) => k.startsWith('cart:current:')) ?? 'cart:current',
            )!,
          )[0].boxes,
      ),
    ).toBe(boxes)
  }
  await page.getByRole('button', { name: '商品图册' }).click()
  await expect(page.locator('.tile-card')).toHaveCount(1)
})

test('wide quick ordering keeps the list and uses the selected grade rate and remaining boxes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace("role: 'admin'", "role: 'customer'"),
    }),
  )
  await page.goto('/catalog')
  const search = page.getByRole('searchbox')
  await search.fill('F00')
  const card = page.locator('.tile-card').filter({ hasText: 'B60F002' })
  await expect(card).toContainText('L1 · 1.44 ㎡/箱')
  await expect(card).toContainText('L2 · 1.2 ㎡/箱')
  await page.getByRole('button', { name: '快速采购' }).click()
  const model = page.locator('.quick-model').filter({ hasText: 'B60F002' })
  await expect(model).toContainText('L2 · 1.2 ㎡/箱')
  await model.click()
  const form = page.locator('#catalog-specification')
  await expect(form).toBeVisible()
  const row = (await model.boundingBox())!
  expect((await form.boundingBox())!.x).toBeGreaterThan(row.x + row.width)
  await form.getByRole('combobox', { name: '等级' }).click()
  await page.getByRole('option', { name: /^L2/ }).click()
  await expect(form).toContainText('型号总库存 25 箱')
  await expect(form).toContainText('当前可订 5 箱')
  await form.getByRole('button', { name: /全部 · 5 箱/ }).click()
  await expect(form).toContainText('6.00 ㎡')
  await form.getByRole('button', { name: /加入购物车.*5 箱/ }).click()
  await expect(form).toHaveCount(0)
  await expect(search).toHaveValue('F00')
  await expect(model).toBeFocused()
  await model.click()
  await form.getByRole('combobox', { name: '等级' }).click()
  await page.getByRole('option', { name: /^L2/ }).click()
  await expect(form).toContainText('当前可订 0 箱')
  await expect(form.locator('button[type=submit]')).toBeDisabled()
  await page.locator('.quick-model').filter({ hasText: 'A12F004' }).click()
  await expect(form).toContainText('型号总库存 20 箱')
  await search.fill('B60')
  await expect(form).toHaveCount(0)
})

test('mobile quick sheet keeps the result position and URL for dismissal and multi-shade add', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const body = catalogMock.replace(
    '[product, other, soldOut]',
    `Array.from({length:30},(_,i)=>({
    ...product,product_id:'sample-'+i,model:'B12DE'+(24460+i),category:'12DE',
    total_boxes_level1:1094,total_boxes_level2:234,
    colors:[{color_code:'D3',stock_level:1,boxes:102,boxes_per_pallet:70},
      {color_code:'D2',stock_level:1,boxes:992,boxes_per_pallet:70},
      {color_code:'D2',stock_level:2,boxes:234}]
  }))`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/catalog')
  await page.getByRole('searchbox').fill('B12DE')
  await page.getByRole('button', { name: '快速采购' }).click()
  const row = page.locator('.quick-model').filter({ hasText: 'B12DE24469' })
  const sheet = page.getByRole('dialog', { name: 'B12DE24469' })
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const state = () => page.evaluate(() => [location.href, history.length, window.scrollY])
  const before = await state()
  expect(before[2]).toBeGreaterThan(0)
  for (const action of ['close', 'swipe', 'outside', 'add']) {
    await row.click()
    await expect(sheet).toBeVisible()
    await expect(sheet).toBeFocused()
    await expect.poll(async () => Math.round(await sheet.evaluate((el) => el.getBoundingClientRect().bottom))).toBe(844)
    await expect(page.locator('.quick-row')).toHaveCount(30)
    expect(page.url()).toEqual(before[0])
    await expect(sheet).toContainText('当前可订 1,094 箱')
    if (action === 'close') await sheet.getByRole('button', { name: '关闭' }).click()
    if (action === 'swipe') {
      const header = (await sheet.locator('header').boundingBox())!
      await page.mouse.move(header.x + 100, header.y + 12)
      await page.mouse.down()
      await page.mouse.move(header.x + 100, header.y + 105, { steps: 8 })
      await page.mouse.up()
    }
    if (action === 'outside') await page.mouse.click(80, 100)
    if (action === 'add') {
      await sheet.getByLabel('D3 托').fill('1')
      await sheet.getByLabel('D2 箱').fill('5')
      await expect(sheet).toContainText('108.00 ㎡')
      await sheet.getByRole('button', { name: /加入购物车.*75 箱/ }).click()
    }
    await expect(page.locator('.quick-order-sheet')).toHaveCount(0)
    await expect.poll(state).toEqual(before)
    await expect(page.getByRole('searchbox')).toHaveValue('B12DE')
  }
  await expect(page.locator('.cart-count')).toContainText('75 箱')
  const receipt = page.locator('.cart-receipt')
  await expect(row).toContainText('已在购物车 75 箱')
  await expect(receipt).toContainText('本次新增 +75 箱')
  await expect(receipt).toContainText('D3 × 70')
  await expect(receipt).toContainText('D2 × 5')
  await expect(receipt).toHaveCSS('opacity', '1')
  await page.screenshot({ path: test.info().outputPath('addition.png'), scale: 'css', animations: 'disabled' })
  await row.click()
  await sheet.getByLabel('D2 箱').fill('3')
  await sheet.getByRole('button', { name: /加入购物车.*3 箱/ }).click()
  await expect(row).toContainText('已在购物车 78 箱')
  await expect(receipt).toContainText('本次新增 +3 箱')
  await expect(receipt).toContainText('D2 × 3')
  await receipt.getByRole('button', { name: '撤销本次' }).click()
  await expect(receipt).toHaveCount(0)
  await expect(row).toContainText('已在购物车 75 箱')
  await expect(page.locator('.cart-count')).toContainText('75 箱')
  await expect.poll(state).toEqual(before)
  await page.getByRole('searchbox').fill('')
  await expect(page.locator('.search-history')).toContainText('B12DE24469')
  await page.locator('.search-history').getByRole('button', { name: 'B12DE', exact: true }).click()
  await expect(page.getByRole('searchbox')).toHaveValue('B12DE')
})

test('quick sheet allows grade and calculator popovers on a small customer screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace("role: 'admin'", "role: 'customer'"),
    }),
  )
  await page.goto('/catalog')
  await page.getByRole('searchbox').fill('B60F002')
  await page.getByRole('button', { name: '快速采购' }).click()
  await page.locator('.quick-model').first().click()
  const sheet = page.locator('.quick-order-sheet')
  await sheet.getByRole('combobox', { name: '等级' }).click()
  await page.getByRole('option', { name: /^L2/ }).click()
  await sheet.getByRole('button', { name: '目标铺贴面积' }).click()
  await page.locator('#target-area').fill('6')
  await page.getByRole('button', { name: '确认', exact: true }).click()
  await expect(sheet.locator('#catalog-quantity')).toHaveValue('5')
  await expect(sheet).toContainText('6.00 ㎡')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await page.locator('.quick-row button').first().click()
  await expect(page).toHaveURL(/product=tile-02/)
  await expect(page.locator('.product-panel')).toBeVisible()
  await expect(sheet).toHaveCount(0)
})

const delayedSpecsMock = catalogMock
  .replace("role: 'admin'", "role: 'customer'")
  .replace(
    '...product.colors,',
    "{ color_code: 'D1', stock_level: 1, boxes: 12 }, { color_code: 'D3', stock_level: 1, boxes: 8 },",
  )
  .replace(
    /if \(name === 'catalog_compact'\).*/,
    `if (name === 'catalog_compact') return {
      data: records.v_products_with_colors.map(p => [p.product_id, p.model, p.category, p.image_url,
        p.remark, p.conversion_rate, p.conversion_rate_level2, 0, p.total_boxes_level1,
        p.total_boxes_level2, p.colors.map(c => c.color_code)]), error: null
    }`,
  )
  .replace(
    "if (operation !== 'select')",
    `if (table === 'v_products_with_colors') {
      const ok = await new Promise(resolve => window.__finishSpecs = resolve)
      delete window.__finishSpecs
      if (!ok) return { data: null, error: { message: 'offline' } }
    }
    if (operation !== 'select')`,
  )

for (const mode of ['detail', 'sheet', 'split', 'guest'] as const) {
  test(`specification skeleton during deferred loading in ${mode}`, async ({ page }) => {
    await page.setViewportSize({ width: mode === 'split' ? 1440 : 390, height: 844 })
    await page.emulateMedia({ reducedMotion: mode === 'split' ? 'reduce' : 'no-preference' })
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({ contentType: 'application/javascript', body: delayedSpecsMock }),
    )
    const finish = async (success: boolean) => {
      await page.waitForFunction(() => typeof Reflect.get(window, '__finishSpecs') === 'function')
      await page.evaluate((ok) => Reflect.get(window, '__finishSpecs')(ok), success)
    }

    const row = page.locator('.quick-model').first()
    if (mode === 'guest') await page.addInitScript(() => Reflect.set(window, '__catalogGuest', true))
    if (mode === 'detail' || mode === 'guest') {
      await page.goto('/catalog?product=tile-01')
    } else {
      await page.goto('/catalog')
      await page.getByRole('searchbox').fill('B60F002')
      await page.getByRole('button', { name: '快速采购' }).click()
      await row.click()
    }
    const panel = page.locator(mode === 'sheet' ? '.quick-order-sheet' : '.product-panel')
    const skeleton = panel.locator('.specification-skeleton')
    const form = panel.locator('#catalog-specification')
    await expect(skeleton).toBeVisible()
    await expect(skeleton).toHaveAttribute('aria-busy', 'true')
    await expect(form).toHaveCount(0)
    if (mode === 'guest') {
      await expect(skeleton.locator('.order-summary')).toHaveCount(0)
      await finish(true)
      await expect(panel).toContainText('D1')
      await expect(skeleton).toHaveCount(0)
      await expect(form).toHaveCount(0)
      return
    }
    const placeholderHeight = await skeleton.evaluate((element) => element.offsetHeight)
    const block = skeleton.locator('span[aria-hidden="true"]').first()
    await expect(block).toHaveCSS('animation-name', mode === 'split' ? 'none' : 'skeleton-breathe')
    expect(await block.evaluate((el) => getComputedStyle(el, '::after').animationName)).toBe('none')

    if (mode === 'sheet') {
      await finish(false)
      await expect(panel.getByRole('alert')).toHaveText('商品加载失败')
      await expect(skeleton).toHaveCount(0)
      await panel.getByRole('button', { name: '刷新', exact: true }).click()
      await expect(skeleton).toBeVisible()
    }
    await finish(true)
    await expect(form).toBeVisible()
    await expect(skeleton).toHaveCount(0)
    const formHeight = await form.evaluate((element) => element.offsetHeight)
    expect(Math.abs(formHeight - placeholderHeight)).toBeLessThanOrEqual(4)
    if (mode === 'sheet') {
      await page.keyboard.press('Escape')
      await expect(panel).toHaveCount(0)
      await row.click()
      await expect(form).toBeVisible()
      await expect(skeleton).toHaveCount(0)
    }
  })
}

for (const pallet of [true, false]) {
  test(`single shade quick sheet keeps its height with pallet support ${pallet}`, async ({ page }) => {
    const body = pallet
      ? delayedSpecsMock.replace('boxes: 20 }', 'boxes: 20, boxes_per_pallet: 10 }')
      : delayedSpecsMock
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({ contentType: 'application/javascript', body }),
    )
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/catalog')
    await page.getByRole('searchbox').fill('A12F004')
    await page.getByRole('button', { name: '快速采购' }).click()
    await page.locator('.quick-model').first().click()
    const sheet = page.locator('.quick-order-sheet')
    await expect(sheet.locator('.specification-skeleton')).toBeVisible()
    const height = () => sheet.evaluate((el) => el.offsetHeight)
    const before = await height()
    await page.waitForFunction(() => typeof Reflect.get(window, '__finishSpecs') === 'function')
    await page.evaluate(() => Reflect.get(window, '__finishSpecs')(true))
    await expect(sheet.locator('#catalog-quantity')).toBeVisible()
    await expect(sheet.locator('[role="group"] button[aria-pressed]')).toHaveCount(pallet ? 2 : 0)
    expect(await height()).toBe(before)
  })
}

test('cart dock stays anchored across short and long quick lists', async ({ page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 390 : 1366, height: 840 })
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: catalogMock.replace(
        'records.v_products_with_colors = [product, other, soldOut]',
        `records.v_products_with_colors=[product,other,...Array.from({length:60},(_,i)=>({...other,product_id:'p'+i,model:'B60F1'+i}))]`,
      ),
    }),
  )
  await page.goto('/catalog?product=tile-02')
  await page
    .locator('#catalog-specification')
    .getByRole('button', { name: /加入购物车/ })
    .click()
  await page.goto('/catalog')
  const search = page.getByRole('searchbox')
  await search.fill('B60F002')
  await page.getByRole('button', { name: '快速采购' }).click()
  await expect(page.locator('.quick-row')).toHaveCount(1)
  const dock = page.locator('.cart-dock')
  await expect(dock).toBeVisible()
  const initial = (await dock.boundingBox())!
  expect(initial.y + initial.height).toBeGreaterThan(750)
  if (isMobile)
    expect(initial.y + initial.height).toBeLessThanOrEqual((await page.locator('.mobile-nav').boundingBox())!.y)
  await page.screenshot({ path: '/tmp/tp-dock-' + page.viewportSize()!.width + '.png', scale: 'css' })
  await search.fill('B60')
  await expect(page.locator('.quick-row').nth(8)).toBeVisible()
  await expect(page.locator('.quick-list + nav')).toBeVisible()
  await page.getByRole('button', { name: '商品图册' }).click()
  await expect(page.locator('.tile-grid + nav')).toBeVisible()
  await page.locator('.tile-grid + nav button').last().click()
  await expect(page.locator('.tile-grid + nav')).toContainText('2 / 2')
  await expect(page.locator('.tile-grid > *').first()).toBeInViewport()
  await page.locator('.tile-grid + nav button').first().click()
  await page.getByRole('button', { name: '快速采购' }).click()
  if (!isMobile) {
    await page.getByRole('button', { name: '下一页' }).click()
    await page.getByRole('button', { name: '上一页' }).click()
    await page.screenshot({ path: '/tmp/tp-dock-desktop-long.png', scale: 'css' })
    await page.locator('.quick-list').evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    const last = page.locator('.quick-row').last()
    await expect.poll(() => last.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThan(initial.y)
    await last.locator('.quick-model').click()
    await expect(page.locator('.product-panel')).toBeVisible()
    await expect
      .poll(
        async () =>
          (await dock.evaluate((el) => el.getBoundingClientRect().right)) -
          (await page.locator('.product-panel').boundingBox())!.x,
      )
      .toBeLessThan(0)
    await expect(last).toBeInViewport()
    return
  }
  await page.locator('.quick-row').last().scrollIntoViewIfNeeded()
  await expect.poll(async () => Math.abs((await dock.boundingBox())!.y - initial.y)).toBeLessThan(2)
  await expect(page.locator('.quick-row').last()).toBeInViewport()
})

test('grade restock works inside sold out quick order without shade input', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const body = catalogMock.replace("role: 'admin'", "role: 'customer'").replace(
    'function from(table) {',
    `
 let marks=[]
 function from(table){
 if(table==='customer_bookmarks')return {
 select(){return this},eq(){return this},then(resolve){resolve({data:[...marks]})},
 insert(row){if(row.shade!=='')throw Error('shade');marks.push(row);return {}},
 delete(){return this},match(row){marks=marks.filter(r=>r.grade!==row.grade);return {}}
 }
 `,
  )
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
  await page.goto('/catalog')
  await page.getByRole('searchbox').fill('B60F002')
  await page.getByRole('button', { name: /^筛选/ }).click()
  await page.getByRole('radio', { name: '含无货', exact: true }).check()
  await page.getByRole('dialog').getByRole('button', { name: '应用', exact: true }).click()
  await page.getByRole('button', { name: '快速采购' }).click()
  const row = page.locator('.quick-model').filter({ hasText: '清仓' })
  await row.click()
  const panel = page.locator('.quick-order-sheet')
  await expect(panel.locator('input')).toHaveCount(0)
  const bell = panel.getByRole('button', { name: '到货提醒 L1' })
  await bell.click()
  await expect(bell).toHaveAttribute('aria-pressed', 'true')
  await panel.getByRole('button', { name: '收藏型号' }).click()
  await page.keyboard.press('Escape')
  await row.click()
  await expect(bell).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.getByRole('button', { name: /取消收藏/ })).toBeVisible()
  await page.screenshot({ path: '/tmp/grade-alert.png', animations: 'disabled', scale: 'css' })
  await bell.click()
  await expect(bell).toHaveAttribute('aria-pressed', 'false')
  await page.goto('/catalog?product=tile-01')
  const star = page.locator('#catalog-specification .bookmark-actions').getByRole('button', { name: '收藏型号' })
  await expect(star).toBeVisible()
  await star.click()
  await expect(star).toHaveCount(0)
  await expect(page.locator('#catalog-specification').getByRole('button', { name: '取消收藏' })).toBeVisible()
  await expect(page.locator('#catalog-quantity')).toHaveValue('1')
  await expect(page.locator('.product-panel a[href^="/showroom"]')).toHaveCount(0)
  await expect(page.locator('#catalog-quantity')).toBeVisible()
})

for (const [model, asset] of [
  ['B12F453', 'd05fc32c8524612557e47283786de51c94e428e6efef9006efc92dcfa7fee92e'],
  ['B12J804', 'f76a74fa415a38a813e7e2496a44d8a8ef8074306299a3ed75254d8ac1a71291'],
] as const) {
  test(`${model} shows one face in the showroom and enlarged photo`, async ({ page }) => {
    const path = '/assets/v1/' + asset + '/detail.webp'
    const sample = 'docs/product-images' + path
    test.skip(!existsSync(sample), 'Optional local catalog archive')
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: catalogMock
          .replace('A12F004', model)
          .replace('/tile.png', path)
          .replace("role: 'admin'", "role: 'customer'"),
      }),
    )
    await page.route('https://images.example/assets/**', (route) =>
      route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, path: sample, contentType: 'image/webp' }),
    )
    await page.goto('/catalog?product=tile-01')
    await expect(page.locator('.stage [aria-live]')).toContainText('1 / 4', { timeout: 18000 })
    await page.getByRole('button', { name: '原图', exact: true }).click()

    const photo = page.locator('.photo-stage .sample-face > img').first()
    const enlarged = page.getByRole('dialog').locator('img').first()
    for (const image of [photo, enlarged]) {
      if (image === enlarged) await page.getByRole('button', { name: '放大查看 ' + model }).click()
      await expect(image).toHaveCSS('object-fit', 'fill')
      await expect
        .poll(() =>
          image.evaluate((img, model) => {
            const box = img.parentElement!.getBoundingClientRect()
            const sheet = img.getBoundingClientRect()
            const rotated = box.height > box.width
            const { clipPath, transform } = getComputedStyle(img)
            if (!clipPath.startsWith('inset') || Math.abs(new DOMMatrix(transform).b + Number(rotated)) > 0.01)
              return false
            const [x, y, w, h] =
              model === 'B12J804'
                ? [6 / 1600, 6 / 866, 788 / 1600, 395 / 866]
                : [125 / 907, 6 / 1600, 776 / 907, 388 / 1600]
            const left = sheet.left + (rotated ? y : x) * sheet.width
            const top = sheet.top + (rotated ? 1 - x - w : y) * sheet.height
            const width = (rotated ? h : w) * sheet.width
            const height = (rotated ? w : h) * sheet.height
            return (
              left >= box.left - 1 &&
              top >= box.top - 1 &&
              left + width <= box.right + 1 &&
              top + height <= box.bottom + 1 &&
              Math.max(width / box.width, height / box.height) > 0.99
            )
          }, model),
        )
        .toBe(true)
    }
  })
}

test('texture preserves each corner when switching between landscape and portrait', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const path = '/src/lib/tilePreviewTexture.ts'
    const { createTilePreviewTexture } = await import(path)
    const source = document.createElement('canvas')
    source.width = 240
    source.height = 140
    const ctx = source.getContext('2d')!
    for (const [i, color] of ['#ff0000', '#00ff00', '#0000ff', '#ffff00'].entries()) {
      ctx.fillStyle = color
      ctx.fillRect(20 + (i % 2) * 180, 20 + Math.floor(i / 2) * 80, 20, 20)
    }
    return [2, 0.5].map((ratio) => {
      const tile = createTilePreviewTexture(source, {
        face: { x: 20, y: 20, width: 200, height: 100 },
        ratio,
        maxEdge: 200,
        x: 0.5,
        y: 0.5,
        zoom: 1,
      })
      const c = tile.getContext('2d')
      return [
        [4, 4],
        [tile.width - 5, 4],
        [4, tile.height - 5],
        [tile.width - 5, tile.height - 5],
      ].map(([x, y]) => Array.from(c.getImageData(x, y, 1, 1).data).slice(0, 3))
    })
  })
  const red = [255, 0, 0],
    green = [0, 255, 0],
    blue = [0, 0, 255],
    yellow = [255, 255, 0]
  expect(result).toEqual([
    [red, green, blue, yellow],
    [green, yellow, red, blue],
  ])
})

test('wide tile sheets cover both category and product thumbnails', async ({ page }) => {
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: stockRangeMock }),
  )
  const sample =
    'docs/product-images/assets/v1/d50b216c934f86541ec5be5e18b55d79f5ebd0f26407047a0f2ebc9fbdfc574d/list.webp'
  await page.route('https://images.example/tile.png', (route) =>
    route.fulfill(
      existsSync(sample)
        ? { path: sample, contentType: 'image/webp' }
        : {
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="180"><rect width="640" height="180" fill="beige"/></svg>',
          },
    ),
  )
  await page.goto('/catalog')
  const category = page.getByRole('button', { name: /^12F/ }).first()
  const grid = page.locator('.tile-grid').first()
  const mobile = page.viewportSize()!.width < 640
  for (const frame of mobile ? [grid] : [category, grid]) {
    const photo = frame.locator('.sample-face img').first()
    await expect(photo).toBeVisible()
    await expect
      .poll(() =>
        photo.evaluate((img) => {
          const box = img.parentElement!.getBoundingClientRect()
          const face = img.getBoundingClientRect()
          const fraction = Number(getComputedStyle(img).getPropertyValue('--tile-visible'))
          return face.width >= box.width - 1 && face.height * fraction >= box.height - 1
        }),
      )
      .toBe(true)
    if (frame === category) await category.click()
  }
})
