import { expect, test } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const line = {
  product_id: 'tile',
  model: 'A12F004',
  color_code: 'D1',
  stock_level: 1,
  boxes: 58,
  conversion_rate: 1.44,
}
const customer =
  uiSupabaseModule +
  `
admin.role = 'customer'
admin.is_super_admin = false
records.v_products_with_colors = [{
  ...${JSON.stringify(line)}, category: '12F', image_url: null,
  total_boxes_level1: 73, total_boxes_level2: 0, colors: [{ color_code: 'D1', stock_level: 1, boxes: 73 }]
}]
`

for (const [theme, width] of [
  ['light', 390],
  ['dark', 320],
] as const) {
  test(`filled cart stays legible when global button styles load last (${theme})`, async ({ page, baseURL }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
    await page.setViewportSize({ width, height: 844 })
    await page.addInitScript(
      ({ theme, line }) => {
        localStorage.setItem('app:locale', 'zh')
        localStorage.setItem('app:theme', theme)
        localStorage.setItem('catalog:quick', 'true')
        localStorage.setItem('cart:current:admin-1', JSON.stringify([line]))
        if (theme === 'dark') {
          localStorage.setItem(
            'tileport:nav:admin-1',
            JSON.stringify({ paths: ['/catalog', '/inventory', '/finance/balances', '/orders'], showLabels: true }),
          )
        }
      },
      { theme, line },
    )
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({ contentType: 'application/javascript', body: customer }),
    )
    await page.goto('/catalog')
    const cart = page.locator('.catalog-home').getByRole('button', { name: '购物车', exact: true })
    await expect(cart.locator('.cart-count')).toHaveText('58 箱')
    await expect(cart.locator('.cart-dot')).toBeVisible()

    // Repeat with the actual app stylesheet last, as can happen with lazy route styles.
    await page
      .locator('style[data-vite-dev-id$="/src/assets/main.css"]')
      .evaluate((style) => document.head.append(style))
    await expect(cart).toHaveCSS('background-image', /linear-gradient/)
    await expect(cart).toHaveCSS('background-color', /^rgb\(/)
    await expect(cart).toHaveCSS('color', 'rgb(255, 255, 255)')
    // Simulate a phone with a home indicator and check both rows of the shared panel.
    await page.addStyleTag({ content: ':root { --safe-bottom: 34px; }' })
    const nav = (await page.locator('.mobile-nav').boundingBox())!
    const dock = (await page.locator('.cart-dock').boundingBox())!
    expect(nav.x).toBeGreaterThanOrEqual(12)
    expect(nav.x).toBeLessThanOrEqual(16)
    expect(nav.width).toBeCloseTo(dock.width)
    expect(nav.x).toBeCloseTo(dock.x)
    expect(nav.x + nav.width / 2).toBeCloseTo(width / 2, 1)
    expect(844 - nav.y - nav.height).toBeGreaterThanOrEqual(24)
    expect(844 - nav.y - nav.height).toBeLessThan(34)
    expect(nav.y - dock.y - dock.height).toBeCloseTo(6)
    const summary = page.locator('.cart-dock')
    await expect(summary).toContainText('83.52 ㎡')
    const boxes = (await summary.getByText('58 箱').boundingBox())!
    const area = (await summary.getByText('83.52 ㎡').boundingBox())!
    expect(area.y).toBeCloseTo(boxes.y)
    expect(area.x).toBeGreaterThanOrEqual(boxes.x + boxes.width)
    const panelHeight = await summary.evaluate((el) => parseFloat(getComputedStyle(el, '::before').height))
    expect(panelHeight).toBeCloseTo(nav.y + nav.height - dock.y)
    const tabs = page.locator('.mobile-nav a')
    await expect(tabs).toHaveCount(theme === 'dark' ? 5 : 4)
    expect(await tabs.evaluateAll((links) => links.every((a) => a.clientWidth >= 44 && a.clientHeight >= 44))).toBe(
      true,
    )
    if (theme === 'dark') {
      await expect(tabs.last()).toHaveText('我的工作台')
      expect(
        await tabs
          .last()
          .locator('span')
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true)
    }
    const stock = page.locator('.mobile-samples .quick-model').getByText('73 箱', { exact: true })
    await expect(stock).toBeVisible()
    const stockBox = (await stock.boundingBox())!
    const chat = (await page.locator('.chat-fab').boundingBox())!
    expect(stockBox.x + stockBox.width).toBeLessThan(chat.x)
    expect(chat.y + chat.height).toBeLessThan(dock.y)
    const surface = () =>
      summary.evaluate((el) => {
        const style = getComputedStyle(el, '::before')
        return [style.backgroundImage, style.backgroundSize, style.backdropFilter]
      })
    // A single glass surface covers both rows only when products pass underneath.
    await expect.poll(surface).toEqual(['none', 'auto', 'none'])
    await page.locator('.mobile-samples').evaluate((list) => (list.style.minHeight = '140vh'))
    await expect
      .poll(surface)
      .toEqual([expect.stringMatching(/radial-gradient/), '3px 3px', expect.stringMatching(/blur/)])
    await expect(page.locator('.mobile-nav')).toHaveCSS('backdrop-filter', 'none')
    await page.locator('.mobile-samples').evaluate((list) => list.style.removeProperty('min-height'))
    await expect.poll(surface).toEqual(['none', 'auto', 'none'])
    await cart.click()
    const quantity = page.getByRole('dialog').getByRole('spinbutton')
    await expect(quantity).toHaveValue('58')
    // iPhone Mirroring sends an off-screen mouse press just before the actual touch.
    await quantity.evaluate(() => {
      document.documentElement.dispatchEvent(
        new PointerEvent('pointerdown', { pointerType: 'mouse', clientX: -1, clientY: -1, bubbles: true }),
      )
    })
    await quantity.click({ timeout: 3000 })
    await expect(quantity).toHaveValue('58')
    await page.locator('.dialog-overlay').click({ position: { x: 10, y: 10 } })
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await summary.getByRole('button', { name: /58 箱/ }).click()
    await expect(quantity).toHaveValue('58')
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
    await tabs.last().click()
    await expect(page.locator('.desk')).toBeVisible()
    await expect(summary).toHaveCount(0)
    await tabs.first().click()
    await expect(summary).toContainText('83.52 ㎡')
  })
}

test('on a narrow phone large order totals wrap before the checkout label', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
  await page.setViewportSize({ width: 320, height: 740 })
  await page.addInitScript(
    (item) => {
      localStorage.setItem('app:locale', 'zh')
      localStorage.setItem('cart:current:admin-1', JSON.stringify([item]))
    },
    // Four digits can fit on one line with narrower fallback fonts on Linux.
    { ...line, boxes: 15388 },
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: customer }),
  )
  await page.goto('/catalog')
  const dock = page.locator('.cart-dock')
  await expect(dock).toContainText('22158.72 ㎡')
  const boxes = (await dock.getByText('15388 箱').boundingBox())!
  const area = (await dock.getByText('22158.72 ㎡').boundingBox())!
  expect(area.x).toBeCloseTo(boxes.x)
  expect(area.y).toBeGreaterThan(boxes.y)
  const checkout = dock.getByRole('button', { name: '去下单' })
  await expect(checkout).toHaveCSS('height', '44px')
  expect(area.x + area.width).toBeLessThan((await checkout.boundingBox())!.x)
})
