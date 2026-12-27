import { createHash } from 'node:crypto'
import JSZip from 'jszip'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const assetId = 'a'.repeat(64)
const base = `https://images.example/assets/v1/${assetId}`
const webp = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAAAdQ5jKXuf+BiOh/AAA=', 'base64')
const mock = uiSupabaseModule
  .replace(
    'function from(table) {',
    `
const product = { id: 'product-1', product_id: 'product-1', model: 'A12F004', category: '12F', conversion_rate: 1.44,
  image_url: '${base}/detail.webp', total_boxes_level1: 20, total_boxes_level2: 0, colors: [{ color_code: 'D1', stock_level: 1, boxes: 20 }] }
records.products = [product]
records.v_products_with_colors = [product]
function from(table) {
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
  await expect(page.getByRole('button', { name: '12F', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator(`img[src="${base}/list.webp"]`)).toBeVisible()
  expect(requests).not.toContain(`${base}/zoom.webp`)
  await page.getByText('A12F004', { exact: true }).click()
  await expect.poll(() => requests.includes(`${base}/detail.webp`)).toBe(true)
  await page.getByRole('button', { name: '原图', exact: true }).click()
  await expect(
    page.getByRole('img', { name: 'A12F004', exact: true }).and(page.locator(`img[src="${base}/detail.webp"]`)),
  ).toBeVisible()
  expect(requests).not.toContain(`${base}/zoom.webp`)
  const opener = page.getByRole('button', { name: '放大查看 A12F004' })
  await opener.focus()
  await opener.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'A12F004' })
  await expect(dialog.locator(`img[src="${base}/zoom.webp"]`)).toBeVisible()
  await expect(dialog).toHaveCSS('opacity', '1')
  const initialBounds = await dialog.boundingBox()
  expect(initialBounds).toEqual({ x: 0, y: 0, width: 390, height: 844 })
  const zoomIn = dialog.getByRole('button', { name: '放大', exact: true })
  const viewport = dialog.locator('div[tabindex="0"]')
  const imageArea = (await viewport.boundingBox())!
  expect((await zoomIn.boundingBox())!.y).toBeGreaterThan(imageArea.y + imageArea.height)
  await zoomIn.click()
  await expect(dialog).toContainText('150%')
  const centerError = (factor: number) =>
    viewport.evaluate(
      (element, factor) =>
        Math.max(
          Math.abs(element.scrollLeft - (element.clientWidth * (factor - 1)) / 2),
          Math.abs(element.scrollTop - (element.clientHeight * (factor - 1)) / 2),
        ),
      factor,
    )
  await expect.poll(() => centerError(1.5)).toBeLessThan(2)
  await dialog.getByRole('button', { name: '放大', exact: true }).click()
  await expect(dialog).toContainText('200%')
  await expect.poll(() => centerError(2)).toBeLessThan(2)
  await dialog.getByRole('button', { name: '缩小', exact: true }).click()
  await expect.poll(() => centerError(1.5)).toBeLessThan(2)
  expect(await dialog.boundingBox()).toEqual(initialBounds)

  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 360 })
    window.visualViewport!.dispatchEvent(new Event('resize'))
  })
  expect(await dialog.boundingBox()).toEqual(initialBounds)
  const bounds = (await viewport.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width * 0.8, bounds.y + 80)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width * 0.2, bounds.y + 80, { steps: 5 })
  await page.mouse.up()
  expect(await viewport.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
  await dialog.getByRole('button', { name: '适应窗口' }).click()
  await expect(dialog).toContainText('100%')
  expect(await dialog.boundingBox()).toEqual(initialBounds)
  const cdp = await page.context().newCDPSession(page)
  const midpoint = { x: bounds.x + bounds.width * 0.6, y: bounds.y + bounds.height * 0.4 }
  const touches = (radius: number) => [
    { id: 1, x: midpoint.x - radius, y: midpoint.y },
    { id: 2, x: midpoint.x + radius, y: midpoint.y },
  ]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touches(30) })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touches(60) })
  await expect(dialog).toContainText('200%')
  const pinchError = await viewport.evaluate((element, point) => {
    const rect = element.getBoundingClientRect()
    return Math.max(
      Math.abs(element.scrollLeft - (point.x - rect.left)),
      Math.abs(element.scrollTop - (point.y - rect.top)),
    )
  }, midpoint)
  expect(pinchError).toBeLessThan(3)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touches(30) })
  await expect(dialog).toContainText('100%')
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
  await page.screenshot({ path: test.info().outputPath('viewer-mobile.png'), fullPage: true })
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await expect(opener).toBeFocused()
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
  await dialog.getByRole('checkbox', { name: /替换已有图库/ }).check()
  await dialog.getByRole('button', { name: /确认上传/ }).click()
  await expect(dialog.getByRole('status')).toContainText('成功 1')
  const uploads = await page.evaluate(() => (window as any).__imageUploads as string[])
  expect(uploads.map((p) => p.split('/').pop())).toEqual(['list.webp', 'detail.webp', 'zoom.webp'])
  await dialog.getByRole('button', { name: '完成', exact: true }).click()
  await expect(dialog).not.toBeVisible()
})

test('single uploads generate all three WebP sizes in the browser', async ({ page }) => {
  await page.goto('/admin/products')
  await page.getByRole('button', { name: /A12F004/ }).click()
  await page.getByRole('button', { name: '替换', exact: true }).click()
  await page
    .locator('input[type=file][accept^="image/jpeg"]')
    .setInputFiles({ name: 'A12F004.webp', mimeType: 'image/webp', buffer: webp })
  await expect.poll(async () => page.evaluate(() => ((window as any).__imageUploads ?? []).length)).toBe(3)
  await expect(page.getByText('已上传', { exact: true })).toBeVisible()
})

test('visible galleries load all small slides together, pause, and only zoom the selected slide', async ({ page }) => {
  let releaseImage!: () => void
  const imageGate = new Promise<void>((resolve) => {
    releaseImage = resolve
  })
  await page.route(`${base}/detail.webp`, async (route) => {
    await imageGate
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="320"><path fill="#743c30" d="M0 0h640v320H0z"/></svg>',
    })
  })
  const otherBase = `https://images.example/assets/v1/${'b'.repeat(64)}`
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: mock.replace(
        `image_url: '${base}/detail.webp'`,
        `image_url: '${base}/detail.webp', image_urls: ['${base}/detail.webp', '${otherBase}/detail.webp']`,
      ),
    }),
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('https://images.example/')) requests.push(request.url())
  })
  await page.goto('/catalog')
  await page.getByText('12F', { exact: true }).click()
  await expect.poll(() => requests.includes(`${otherBase}/list.webp`)).toBe(true)
  expect(requests).toContain(`${base}/list.webp`)
  expect(requests.some((url) => /detail|zoom/.test(url))).toBe(false)
  const captionButton = page.getByRole('button', { name: '下一张图片' })
  const cardImage = await page.locator(`img[src="${base}/list.webp"]`).boundingBox()
  const cardControls = await captionButton.boundingBox()
  const modelName = await page.getByRole('button', { name: 'A12F004', exact: true }).boundingBox()
  expect(cardControls!.y).toBeGreaterThanOrEqual(cardImage!.y + cardImage!.height)
  expect(Math.abs(cardControls!.y + cardControls!.height / 2 - modelName!.y - modelName!.height / 2)).toBeLessThan(2)
  await page.getByRole('button', { name: '下一张图片' }).click()
  await expect(page.locator(`img[src="${otherBase}/list.webp"]`)).toBeVisible()
  await page.getByText('A12F004', { exact: true }).click()
  await page.getByRole('button', { name: '原图', exact: true }).click()
  await expect.poll(() => requests.includes(`${otherBase}/detail.webp`)).toBe(true)
  await expect(page.getByRole('heading', { name: 'A12F004', exact: true })).toHaveCount(1)
  const next = page.getByRole('button', { name: '下一张图片' })
  const detailImage = page.getByRole('img', { name: 'A12F004' })
  const firstThumbnail = page.getByRole('button', { name: '查看第 1 张图片' })
  const secondThumbnail = page.getByRole('button', { name: '查看第 2 张图片' })
  await expect(firstThumbnail).toHaveAttribute('aria-pressed', 'true')
  const trigger = page.getByRole('button', { name: '放大查看 A12F004' })
  const loadingBounds = await trigger.boundingBox()
  releaseImage()
  await expect.poll(() => detailImage.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(640)
  const bounds = (await detailImage.boundingBox())!
  expect(bounds).toEqual(loadingBounds)
  const pager = (await next.boundingBox())!
  expect(pager.y + pager.height).toBeLessThanOrEqual(bounds.y + bounds.height)
  expect(pager.x + pager.width).toBeLessThan((await firstThumbnail.boundingBox())!.x)
  await secondThumbnail.click()
  await expect(secondThumbnail).toHaveAttribute('aria-pressed', 'true')
  await expect(detailImage).toHaveAttribute('src', `${otherBase}/detail.webp`)
  await firstThumbnail.click()
  await next.click()
  await page.getByRole('button', { name: '放大查看 A12F004' }).click()
  await expect(page.getByRole('dialog').locator(`img[src="${otherBase}/zoom.webp"]`)).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText('2/2')
  expect(requests).not.toContain(`${base}/zoom.webp`)
  await page.setViewportSize({ width: 320, height: 740 })
  const dialog = page.getByRole('dialog')
  const image = (await dialog.locator('div[tabindex="0"]').boundingBox())!
  const previous = dialog.getByRole('button', { name: '上一张图片' })
  expect((await previous.boundingBox())!.y).toBeGreaterThan(image.y + image.height)
  expect((await dialog.getByRole('button', { name: '放大', exact: true }).boundingBox())!.y).toBeGreaterThan(
    image.y + image.height,
  )
  const overlay = page.locator('.dialog-lightbox-overlay')
  await expect(overlay).toHaveCSS('animation-name', 'none')
  const backdrop = await overlay.elementHandle()
  await previous.click()
  expect(await overlay.evaluate((element, original) => element === original, backdrop)).toBe(true)
  await expect(page.getByRole('dialog').locator(`img[src="${base}/zoom.webp"]`)).toBeVisible()
  const viewport = dialog.locator('div[tabindex="0"]')
  await viewport.click()
  await expect(dialog).toHaveClass(/viewer-quiet/)
  await viewport.click()
  await expect(dialog).not.toHaveClass(/viewer-quiet/)
  async function drag(dx: number, dy: number) {
    await page.mouse.move(image.x + image.width * 0.65, image.y + image.height * 0.4)
    await page.mouse.down()
    await page.mouse.move(image.x + image.width * 0.65 + dx, image.y + image.height * 0.4 + dy, { steps: 6 })
    await page.mouse.up()
  }
  await drag(-110, 0)
  await expect(dialog.getByRole('button', { name: 'A12F004 2/2' })).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.locator(`img[src="${otherBase}/zoom.webp"]`)).toBeVisible()
  await drag(0, 125)
  await expect(dialog).not.toBeVisible()
})

test('catalog pages cap mounted cards and defer offscreen image requests', async ({ page }) => {
  const pagedMock = mock.replace(
    'records.v_products_with_colors = [product]',
    `records.v_products_with_colors = Array.from({ length: 60 }, (_, i) => ({ ...product,
      product_id: 'product-' + String(i).padStart(3, '0'), model: 'A12F' + String(i).padStart(3, '0'),
      image_url: 'https://images.example/assets/v1/' + i.toString(16).padStart(64, '0') + '/detail.webp',
    }))`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: pagedMock }),
  )
  await page.setViewportSize({ width: 390, height: 844 })
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('https://images.example/')) requests.push(request.url())
  })
  await page.goto('/catalog')
  const cards = page.locator('.tile-grid').getByRole('button', { name: /^A12F/ })
  await expect(cards).toHaveCount(48)
  const thumbnail = (index: number) =>
    `https://images.example/assets/v1/${index.toString(16).padStart(64, '0')}/list.webp`
  await expect(page.locator(`img[src="${thumbnail(0)}"]`)).toBeVisible()
  await expect.poll(() => requests.includes(thumbnail(0))).toBe(true)
  expect(requests).not.toContain(thumbnail(40))
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(cards).toHaveCount(12)
  await expect(page.getByText('A12F048', { exact: true })).toBeAttached()
})

test('clicking the product image opens a larger preview above the product dialog and its overlay', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/admin/products')
  await page.getByText('A12F004', { exact: true }).click()

  const detail = page.getByRole('dialog', { name: 'A12F004' })
  const imageTrigger = detail.getByRole('button', { name: '放大查看 A12F004' })
  await expect(detail.getByText('查看大图', { exact: true })).toHaveCount(0)
  await expect(detail).toHaveCSS('opacity', '1')
  const detailBounds = (await detail.boundingBox())!
  const detailBackdrop = await page.locator('.dialog-overlay').elementHandle()
  await imageTrigger.click()
  const overlay = page.locator('.dialog-lightbox-overlay')
  await expect(overlay).toHaveCSS('animation-name', 'none')

  const preview = page.getByRole('dialog', { name: 'A12F004' })
  await expect(preview.locator(`img[src="${base}/zoom.webp"]`)).toBeVisible()
  await expect(preview).toHaveCSS('opacity', '1')
  const previewBounds = (await preview.boundingBox())!
  expect(previewBounds.width).toBeGreaterThan(detailBounds.width)

  const coveringElement = await page.evaluate(() =>
    document.elementFromPoint(2, window.innerHeight / 2)?.classList.contains('z-[102]'),
  )
  expect(coveringElement).toBe(true)

  await preview.getByRole('button', { name: '关闭' }).click()
  await expect(imageTrigger).toBeVisible()
  await expect(overlay).toHaveCount(0)
  expect(
    await page.locator('.dialog-overlay').evaluate((element, original) => element === original, detailBackdrop),
  ).toBe(true)
})

test('product directory crops list thumbnails and keeps its header compact', async ({ page }) => {
  await page.goto('/admin/products')
  await expect(page.locator('.collection-cover h1')).toHaveText('产品大全')
  const image = page.locator('.catalog-list-cells img').first()
  await expect(image).toHaveAttribute('src', base + '/list.webp')
  await expect(image).toHaveCSS('object-fit', 'cover')
  await expect(image).toHaveCSS('object-position', '50% 0%')
  await expect.poll(() => image.evaluate((el) => el.style.getPropertyValue('--tile-visible'))).toBeTruthy()
  for (const width of [1680, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const cover = await page.locator('.collection-cover').boundingBox()
    const tools = await page.locator('.catalog-tools').boundingBox()
    expect(cover!.height).toBeLessThanOrEqual(90)
    expect(tools!.height).toBeLessThanOrEqual(width >= 1024 ? 68 : 114)
    expect(await page.locator('.catalog-tools').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect(
      await page
        .locator('.app-header')
        .getByText('产品大全', { exact: true })
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true)
  }
})
