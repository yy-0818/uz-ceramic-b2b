import type { Locator } from '@playwright/test'
import { expect, test } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const line = {
  product_id: 'tile-a',
  model: 'A12F008-33',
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
const tile = {
  ...${JSON.stringify(line)}, category: '12F', image_url: null,
  total_boxes_level1: 1006, total_boxes_level2: 0, colors: [{ color_code: 'D1', stock_level: 1, boxes: 1006 }]
}
records.v_products_with_colors = [tile, { ...tile, product_id: 'tile-b', model: 'A12F009-33' }]
`

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
  await page.addInitScript((item) => {
    localStorage.setItem('app:locale', 'zh')
    localStorage.setItem('cart:current:admin-1', JSON.stringify([item]))
  }, line)
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: customer }),
  )
})

for (const width of [320, 390]) {
  test(`catalog text stays clear of the resting chat button at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 })
    await page.goto('/catalog')
    const chat = page.locator('.chat-fab')
    await expect(chat).toBeInViewport({ ratio: 1 })
    const edge = (await chat.boundingBox())!.x
    // A row can scroll past the button at any height. Measure the text, not its full-width card.
    async function clearOfChat(label: Locator) {
      await expect(label).toBeVisible()
      const right = await label.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return range.getBoundingClientRect().right
      })
      expect(right, (await label.textContent()) ?? '').toBeLessThan(edge)
    }
    async function checkRightCard(card: Locator) {
      await clearOfChat(card.getByText('1,006 箱', { exact: true }))
      await clearOfChat(card.getByText('1448.64 ㎡', { exact: true }))
    }

    await checkRightCard(page.locator('.sample-panel .photo-card').nth(1))
    const search = page.getByRole('searchbox')
    await search.fill('A12F')
    await search.blur()
    await checkRightCard(page.locator('.tile-card').nth(1))
    await page.getByRole('button', { name: '快速采购' }).click()
    const row = page.locator('.quick-row .quick-model').nth(1)
    await clearOfChat(row.getByText('1,006 箱'))
    if (width >= 360) await clearOfChat(row.getByText('›', { exact: true }))
  })
}

test('chat leaves the quick order undo button usable and undo restores the previous cart', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/catalog')
  await page.getByRole('button', { name: '快速采购' }).click()
  const row = page.locator('.quick-model').filter({ hasText: line.model })
  await expect(row).toContainText('已在购物车 58 箱')
  await row.click()
  const sheet = page.locator('.quick-order-sheet')
  await sheet.locator('#catalog-quantity').fill('3')
  await sheet.getByRole('button', { name: /加入购物车.*3 箱/ }).click()
  const receipt = page.locator('.cart-receipt')
  const undo = receipt.getByRole('button', { name: '撤销本次' })
  await expect(receipt).toContainText('本次新增 +3 箱')
  await expect(row).toContainText('已在购物车 61 箱')
  await expect(undo).toBeInViewport({ ratio: 1 })
  const chat = page.locator('.chat-fab')
  await expect(chat).toBeInViewport({ ratio: 1 })
  const fab = (await chat.boundingBox())!
  const button = (await undo.boundingBox())!
  expect(button.x + button.width <= fab.x || button.y >= fab.y + fab.height || button.y + button.height <= fab.y).toBe(
    true,
  )
  await undo.click()
  await expect(receipt).toHaveCount(0)
  await expect(row).toContainText('已在购物车 58 箱')
  await expect(page.locator('.cart-dock')).toContainText('83.52 ㎡')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart:current:admin-1')!))).toEqual([line])
})
