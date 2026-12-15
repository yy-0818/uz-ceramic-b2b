import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const workflowMock = uiSupabaseModule
  .replace(
    'function from(table) {',
    `
const makeOrder = (id, status, price = 5) => ({ id, order_no: id, account_id: parent.id,
  status, currency: 'USD', created_at: now, account: parent,
  items: [{ id: id + '-item', product_id: 'tile-1', color_code:'D19', boxes: 10, stock_level: 1,
    m2_per_box: 1.44, m2_total: 14.4, unit_price: price, line_total: price === null ? null : 72 }]
})
records.orders = [makeOrder('NEW-ORDER', 'pending'), makeOrder('OLD-REVIEW', 'audited'),
  makeOrder('NO-PRICE', 'pending', null), makeOrder('BOOKED', 'accounted')]
function from(table) {
`,
  )
  .replace('in: () => chain', 'in: (key, values) => { filters.push([key, values]); return chain }')
  .replace('row[key] === value', 'Array.isArray(value) ? value.includes(row[key]) : row[key] === value')
  .replace(
    'if (patch) rows.forEach',
    `if (patch && table === 'orders') window.__lastOrderUpdate = patch;
    if (patch) rows.forEach`,
  )

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: workflowMock }),
  )
})

test('finance receives new and historical orders directly, and blocks unpriced orders', async ({ page }) => {
  await page.goto('/finance')
  const newRow = page.getByRole('row').filter({ hasText: 'NEW-ORDER' })
  const legacyRow = page.getByRole('row').filter({ hasText: 'OLD-REVIEW' })
  const unpriced = page.getByRole('row').filter({ hasText: 'NO-PRICE' })
  await expect(newRow).toBeVisible()
  await expect(legacyRow).toBeVisible()
  await expect(page.getByText('BOOKED', { exact: true })).toHaveCount(0)
  await expect(unpriced.getByRole('button', { name: '记账', exact: true })).toBeDisabled()
  await expect(unpriced).toContainText('价格尚未就绪')
  await newRow.getByRole('button', { name: '记账', exact: true }).click()
  await expect(newRow).toHaveCount(0)
  expect(await page.evaluate(() => Reflect.get(window, '__lastOrderUpdate'))).toMatchObject({ status: 'accounted' })
  await legacyRow.getByRole('button', { name: '记账', exact: true }).click()
  await expect(legacyRow).toHaveCount(0)
})

test('retired review URL opens orders and offers no review status or navigation', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/audit')
  await expect(page).toHaveURL(/\/orders$/)
  await expect(page.getByRole('link', { name: '审核', exact: true })).toHaveCount(0)
  await expect(page.getByText('已审核', { exact: true })).toHaveCount(0)
  await expect(page.getByText('待记账', { exact: true }).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('order detail offers accounting directly and has no review action', async ({ page }) => {
  await page.goto('/orders/NEW-ORDER')
  await expect(page.getByRole('button', { name: '审核', exact: true })).toHaveCount(0)
  const account = page.getByRole('button', { name: '记账', exact: true })
  await expect(account).toBeEnabled()
  await account.click()
  await expect(account).toHaveCount(0)
  await expect(page.getByRole('button', { name: '发货', exact: true })).toBeVisible()
  expect(await page.evaluate(() => Reflect.get(window, '__lastOrderUpdate'))).toMatchObject({ status: 'accounted' })
})

test('order columns align on desktop and become labeled fields on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/orders')
  await expect(page.locator('thead > tr > th')).toHaveCount(7)
  await expect(page.locator('tr > tr')).toHaveCount(0)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.locator('main a[href="/orders/NEW-ORDER"]').click()
  await expect(page.locator('table.order-lines thead')).toHaveCSS('clip-path', 'inset(100%)')
  await expect(page.locator('table.order-lines td[data-label]')).toHaveCount(5)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('warehouse verifies grade, shade and boxes before shipping', async ({ page }) => {
  await page.goto('/warehouse')
  await page.getByRole('button', { name: '发货', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('等级 1')
  await expect(dialog).toContainText('D19')
  await expect(dialog).toContainText('10 箱')
  expect(await page.evaluate(() => Reflect.get(window, '__lastOrderUpdate'))).toBeUndefined()
  await dialog.getByRole('button', { name: '发货' }).click()
  await expect(page.getByText('BOOKED', { exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => Reflect.get(window, '__lastOrderUpdate'))).toMatchObject({ status: 'shipped' })
})
