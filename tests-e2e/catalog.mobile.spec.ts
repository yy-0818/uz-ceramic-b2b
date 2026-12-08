import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const catalogMock = uiSupabaseModule.replace(
  'const records = { users: [admin, checker], accounts: [parent, sub] }',
  `
const product = { product_id: 'tile-01', model: 'A12F004', category: '12F', conversion_rate: 1.44,
  image_url: 'https://images.example/tile.png', total_boxes_level1: 20, total_boxes_level2: 0, colors: [{ color_code: 'D1', stock_level: 1, boxes: 20 }] }
const other = { ...product, product_id: 'tile-02', model: 'B60F002', category: '60F', image_url: null,
  conversion_rate_level2: 1.2, total_boxes_level2: 5, colors: [
    ...product.colors, { color_code: 'D2', stock_level: 2, boxes: 5 },
  ] }
const soldOut = { ...other, product_id: 'tile-03', model: 'B60F002清仓', total_boxes_level1: 0, total_boxes_level2: 0, colors: [] }
const branch = { ...sub, id: 'sub-2', account_name: 'Tashkent · Second showroom', is_main: false }
const outside = { ...sub, id: 'sub-other', parent_id: 'other-parent', account_name: 'Other customer showroom' }
const records = { users: [admin, checker], accounts: [parent, sub, branch, outside], v_products_with_colors: [product, other, soldOut] }
`,
)

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route('https://images.example/tile.png', (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLuoAAAAASUVORK5CYII=',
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
  await page.getByRole('button', { name: '图册', exact: true }).click()
  await expect(loading.locator(':scope > [aria-hidden="true"]')).toHaveCount(8)
  await page.getByRole('button', { name: '列表', exact: true }).click()
  await expect(loading.locator('li')).toHaveCount(8)
  await page.waitForFunction(() => typeof Reflect.get(window, '__releaseCatalog') === 'function')
  await page.evaluate(() => Reflect.get(window, '__releaseCatalog')())
  await expect(loading).toHaveCount(0)
  await expect(page.getByRole('button', { name: '列表', exact: true })).toHaveAttribute('aria-pressed', 'true')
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
  await page.getByRole('button', { name: '图册', exact: true }).click()
  await expect(page.getByRole('button', { name: '图册', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('B60F002', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '列表', exact: true }).click()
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

test('customer searches across categories, reveals sold-out models and adds a color to the cart', async ({
  page,
  isMobile,
}) => {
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
  if (isMobile) await page.getByRole('button', { name: '筛选' }).click()
  await page.getByRole('checkbox', { name: '显示无货' }).check()
  if (isMobile) await page.getByRole('dialog').getByRole('button', { name: '完成' }).click()
  await expect(page.getByRole('button', { name: 'B60F002清仓', exact: true })).toBeVisible()

  await search.clear()
  await page.getByText('12F', { exact: true }).click()
  await search.fill('B60F002')
  await page.getByRole('button', { name: 'B60F002', exact: true }).click()
  await expect(page.getByRole('combobox', { name: '色号' })).toContainText('D1')
  await page.getByRole('button', { name: '返回', exact: true }).last().click()
  await expect(search).toHaveValue('B60F002')
  await page.getByRole('button', { name: 'B60F002', exact: true }).click()
  const quantity = page.getByRole('spinbutton', { name: /数量/ })
  const addToCart = page.locator('#catalog-specification').getByRole('button', { name: '加入购物车' })
  await expect(addToCart).toBeVisible()
  await expect(addToCart).toHaveCSS('position', 'static')
  await addToCart.click()
  await page.getByRole('combobox', { name: '等级' }).click()
  await page.getByRole('option', { name: 'L2', exact: true }).click()
  await expect(page.getByRole('combobox', { name: '色号' })).toContainText('D2')
  await quantity.fill('6')
  await expect(addToCart).toBeDisabled()
  await quantity.fill('2')
  await expect(page.getByText('2.40 м²', { exact: true })).toBeVisible()
  await addToCart.click()
  await expect(page.getByRole('status')).toContainText('已加入 2 箱')
  await page.getByRole('button', { name: '返回', exact: true }).last().click()
  await search.fill('A12F004')
  await page.getByRole('button', { name: 'A12F004', exact: true }).click()
  await page.locator('#catalog-specification').getByRole('button', { name: '加入购物车' }).click()
  const cartButton = page.locator('main header').getByRole('button', { name: '购物车', exact: true })
  await expect(cartButton).toHaveText(/购物车.*4 箱/)
  await cartButton.click()
  const cart = page.getByRole('dialog', { name: '购物车' })
  await expect(cart.getByRole('img', { name: 'A12F004' })).toBeVisible()
  await expect(cart.getByText('暂无图片', { exact: true })).toHaveCount(2)
  await expect(cart.getByRole('spinbutton').first()).not.toBeFocused()
  const bounds = (await cart.boundingBox())!
  expect(Math.abs(bounds.x + bounds.width / 2 - page.viewportSize()!.width / 2)).toBeLessThan(2)
  await expect(cart.getByRole('spinbutton', { name: '数量' }).nth(1)).toHaveValue('2')
  await cart.getByText('去下单', { exact: true }).click()
  await expect(page).toHaveURL(/\/checkout$/)
  await expect(page.getByRole('button', { name: '加入购物车' })).toHaveCount(0)

  const submit = page.getByRole('button', { name: '提交订单', exact: true })
  await expect(page.getByRole('img', { name: 'A12F004' })).toBeVisible()
  await expect(page.getByText('暂无图片', { exact: true })).toHaveCount(2)
  await expect(page.getByRole('heading', { name: '客户账号（双步选）' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Other customer showroom/ })).toHaveCount(0)
  const branch = page.getByRole('button', { name: /Second showroom/ })
  await expect(branch).toHaveAttribute('aria-pressed', 'false')
  await expect(submit).toBeDisabled()
  await branch.click()
  await expect(submit).toBeEnabled()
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
  await expect(page).toHaveURL(/\/orders\/[^/]+\/pay$/)
  expect(await page.evaluate(() => Reflect.get(window, '__submittedItems'))).toEqual([
    { product_id: 'tile-02', stock_level: 1, color_code: 'D1', boxes: 1 },
    { product_id: 'tile-02', stock_level: 2, color_code: 'D2', boxes: 1 },
    { product_id: 'tile-01', stock_level: 1, color_code: 'D1', boxes: 1 },
  ])
  expect(await page.evaluate(() => Reflect.get(window, '__submittedSubAccount'))).toBe('sub-2')
})
