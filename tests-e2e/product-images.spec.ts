import { createHash } from 'node:crypto'
import JSZip from 'jszip'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const assetId = 'a'.repeat(64)
const base = `https://images.example/assets/v1/${assetId}`
const webp = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAAAdQ5jKXuf+BiOh/AAA=', 'base64')
const mock = uiSupabaseModule
  .replace(
    'const records = { users: [admin, checker], accounts: [parent, sub] }',
    `
const product = { id: 'product-1', product_id: 'product-1', model: 'A12F004', category: '12F', conversion_rate: 1.44,
  image_url: '${base}/detail.webp', total_boxes_level1: 20, total_boxes_level2: 0, colors: [{ color_code: 'D1', stock_level: 1, boxes: 20 }] }
const records = { users: [admin, checker], accounts: [parent, sub], products: [product], v_products_with_colors: [product] }
`,
  )
  .replace('let patch = null', 'let patch = null; let after = null')
  .replace('gt: () => chain', 'gt: (key, value) => { after = [key, value]; return chain }')
  .replace(
    'if (patch) rows.forEach',
    'if (after) rows = rows.filter(row => row[after[0]] > after[1]); if (patch) rows.forEach',
  )
  .replace(
    'from, channel, removeChannel:',
    `storage: { from: () => ({
    upload: async (path) => { window.__imageUploads = [...(window.__imageUploads || []), path]; return { error: null } },
    getPublicUrl: (path) => ({ data: { publicUrl: 'https://images.example/' + path } }),
  }) }, from, channel, removeChannel:`,
  )

async function packageBuffer() {
  const sha = createHash('sha256').update(webp).digest('hex')
  const id = createHash('sha256').update(sha.repeat(3)).digest('hex')
  const zip = new JSZip()
  const variants: Record<string, unknown> = {}
  for (const key of ['list', 'detail', 'zoom']) {
    const path = `assets/v1/${id}/${key}.webp`
    variants[key] = { path, sha256: sha, bytes: webp.length }
    zip.file(path, webp)
  }
  zip.file(
    'product-images.json',
    JSON.stringify({ version: 1, assets: [{ id, variants, sources: [{ path: 'A12F004-纹理.jpg' }] }] }),
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
  await page.addInitScript(() => {
    localStorage.setItem('app:locale', 'zh')
  })
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.route('https://images.example/**', (route) => route.fulfill({ contentType: 'image/webp', body: webp }))
})

test('catalog loads small, detail and zoom images only as needed; viewer works on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('https://images.example/')) requests.push(request.url())
  })
  await page.goto('/catalog')
  await page.getByText('12F', { exact: true }).click()
  await expect(page.locator(`img[src="${base}/list.webp"]`)).toBeVisible()
  expect(requests).not.toContain(`${base}/zoom.webp`)
  await page.getByText('A12F004', { exact: true }).click()
  await expect(page.locator(`img[src="${base}/detail.webp"]`)).toBeVisible()
  expect(requests).not.toContain(`${base}/zoom.webp`)
  await page.getByRole('button', { name: '放大查看 A12F004' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator(`img[src="${base}/zoom.webp"]`)).toBeVisible()
  await dialog.getByRole('button', { name: '放大', exact: true }).click()
  await expect(dialog).toContainText('150%')
  await dialog.getByRole('button', { name: '放大', exact: true }).click()
  const viewport = dialog.locator('div[tabindex="0"]')
  const bounds = (await viewport.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width * 0.8, bounds.y + 80)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width * 0.2, bounds.y + 80, { steps: 5 })
  await page.mouse.up()
  expect(await viewport.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
  await dialog.getByRole('button', { name: '适应窗口' }).click()
  await expect(dialog).toContainText('100%')
  await page.screenshot({ path: 'docs/product-image-audit/viewer-mobile.png', fullPage: true })
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await expect(page.getByRole('button', { name: '放大查看 A12F004' })).toBeFocused()
})

test('prepared imports preview without uploading and publish three variants after confirmation', async ({ page }) => {
  await page.goto('/admin/products')
  await page.getByRole('button', { name: /批量导入/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog
    .locator('input[type=file]')
    .setInputFiles({ name: 'products.zip', mimeType: 'application/zip', buffer: await packageBuffer() })
  await expect(dialog.getByRole('textbox', { name: /商品型号/ })).toHaveValue('A12F004')
  expect(await page.evaluate(() => (window as any).__imageUploads ?? [])).toEqual([])
  await dialog.getByRole('checkbox', { name: /替换已有主图/ }).check()
  await dialog.getByRole('button', { name: /确认上传/ }).click()
  await expect(dialog.getByRole('status')).toContainText('成功 1')
  const uploads = await page.evaluate(() => (window as any).__imageUploads as string[])
  expect(uploads.map((p) => p.split('/').pop())).toEqual(['list.webp', 'detail.webp', 'zoom.webp'])
  await dialog.getByRole('button', { name: '完成', exact: true }).click()
  await expect(dialog).not.toBeVisible()
})

test('single uploads generate all three WebP sizes in the browser', async ({ page }) => {
  await page.goto('/admin/products')
  await page.getByRole('button', { name: '替换', exact: true }).click()
  await page
    .locator('input[type=file][accept^="image/jpeg"]')
    .setInputFiles({ name: 'A12F004.webp', mimeType: 'image/webp', buffer: webp })
  await expect.poll(async () => page.evaluate(() => ((window as any).__imageUploads ?? []).length)).toBe(3)
  await expect(page.getByText('已上传', { exact: true })).toBeVisible()
})
