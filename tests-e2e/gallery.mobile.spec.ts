import { toolbarAction } from './support/toolbar'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
const capturePreviews = !process.env.CI
test.beforeEach(async ({ page, baseURL, isMobile }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocks only')
  await page.setViewportSize({ width: isMobile ? 390 : 1366, height: 844 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body = uiSupabaseModule
    .replace(
      'if (window.__catalogGuest) records.v_products_with_colors',
      "records.v_products_with_colors=['a','b'].map(product_id=>({product_id,conversion_rate:1.44,colors:[{stock_level:1,color_code:'D2',boxes:100}]})); if (window.__catalogGuest) records.v_products_with_colors",
    )
    .replace(
      "if (name === 'catalog_compact')",
      `if(name==='catalog_compact')return {data:[['a','A60F001','60F','/showroom/mineral.webp',null,1.44,null,1,10,0,[]],['b','B12G002','12G','/showroom/oak.webp',null,1.44,null,2,10,0,[]],
 ...Array.from({length:window.__denseGallery?48:0},(_,i)=>['model-'+i,i===3?'RUNN60P918C1':'W12P'+(503+i),'12P','/showroom/'+['mineral','soft','oak','planks'][i%4]+'.webp',null,1.44,null,2,10,0,[]])],error:null}
 if (name === 'catalog_compact')`,
    )
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
})
test('choose login home without overriding deep links', async ({ page }) => {
  await page.goto('/workspace')
  await page.locator('.desk').getByRole('button', { name: '编辑', exact: true }).click()
  await page.locator('.desk').getByRole('button', { name: '登录首页', exact: true }).click()
  const group = page.getByRole('group', { name: /登录首页/ })
  await group.getByText('我的工作台').click()
  await page.locator('.desk').getByRole('button', { name: '完成', exact: true }).click()
  if (capturePreviews)
    await page.screenshot({
      path: '/tmp/landing-' + page.viewportSize()!.width + '.png',
      scale: 'css',
      animations: 'disabled',
    })
  await page.goto('/')
  await expect(page).toHaveURL(/\/workspace$/)
  await page.goto('/workspace')
  await page.locator('.desk').getByRole('button', { name: '编辑', exact: true }).click()
  await page.locator('.desk').getByRole('button', { name: '登录首页', exact: true }).click()
  await group.getByText('商品', { exact: true }).click()
  await page.locator('.desk').getByRole('button', { name: '完成', exact: true }).click()
  await page.goto('/')
  await expect(page).toHaveURL(/\/catalog$/)
  await page.goto('/workspace')
  await page.locator('.desk').getByRole('button', { name: '编辑', exact: true }).click()
  await page.locator('.desk').getByRole('button', { name: '登录首页', exact: true }).click()
  await group.getByText('系统默认').click()
  await page.locator('.desk').getByRole('button', { name: '完成', exact: true }).click()
  await page.goto('/')
  await expect(page).toHaveURL(/\/admin\/products$/)
})
test('select a floor tile and open its product without wall controls', async ({ page, isMobile }) => {
  await page.goto('/showroom')
  const gallery = page.locator('.gallery')
  await expect(gallery.locator('.surface-strip button')).toHaveCount(1)
  if (isMobile) await gallery.locator('.floor-only button').click()
  await gallery.getByRole('button', { name: 'B12G002', exact: true }).click()
  await expect(gallery.locator('a[href^="/catalog?product"]')).toHaveAttribute('href', '/catalog?product=b')
  await expect(gallery.locator('.stage[aria-busy=false] canvas').first()).toBeVisible({ timeout: 25000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await expect(gallery.locator('.tile-loader')).toHaveCount(0)
  if (capturePreviews)
    await page.screenshot({ path: '/tmp/gallery-' + isMobile + '.png', scale: 'css', animations: 'disabled' })
  await gallery.locator('.floor-only button').click()
  await gallery.getByRole('button', { name: 'A60F001', exact: true }).click()
  await expect(gallery.locator('a[href^="/catalog?product"]')).toHaveAttribute('href', '/catalog?product=a')
  if (isMobile) await gallery.locator('.floor-only button').click()
  const area = page.getByLabel('铺贴面积 ㎡', { exact: true })
  await gallery.locator('details').filter({ has: area }).locator('summary').click()
  await area.fill('180')
  const estimate = gallery.getByRole('link', { name: /L1 · 132 箱/ })
  await expect(estimate).toHaveAttribute('href', '/catalog?product=a&level=1')
  await area.fill('0')
  await expect(estimate).toHaveCount(0)
})

test('catalog permission protects showroom and landing choices', async ({ page }) => {
  const body = uiSupabaseModule.replace('!window.__ordinaryAdmin', "false, staff_permissions:['orders']")
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
  await page.addInitScript(() => localStorage.setItem('tileport:home:admin-1', '/catalog'))
  await page.goto('/showroom')
  await expect(page).toHaveURL(/\/orders$/)
  await page.goto('/')
  await expect(page).toHaveURL(/\/orders$/)
  await page.goto('/workspace')
  await page.locator('.desk').getByRole('button', { name: '编辑', exact: true }).click()
  await page.locator('.desk').getByRole('button', { name: '登录首页', exact: true }).click()
  await expect(page.getByRole('group', { name: /登录首页/ })).toBeVisible()
  await expect(page.getByRole('group', { name: /登录首页/ }).getByText('商品', { exact: true })).toHaveCount(0)
})
test('render each furnished space with a compact floor selector', async ({ page, isMobile }) => {
  test.setTimeout(120000)
  await page.goto('/showroom')
  const g = page.locator('.gallery')
  for (const name of ['厨房', '卫生间', '商业空间', '卧室']) {
    if (isMobile) {
      await g.getByRole('combobox', { name: '瓷砖展厅' }).click()
      if (capturePreviews && name === '厨房')
        await page.screenshot({ path: '/tmp/scene-menu.png', scale: 'css', animations: 'disabled' })
      await page.getByRole('option', { name, exact: true }).click()
    } else await g.getByRole('button', { name, exact: true }).first().click()
    await expect(g.locator('.stage[aria-busy=false] canvas').first()).toBeVisible({ timeout: 25000 })
    if (capturePreviews) {
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      )
      await page.screenshot({
        path: (isMobile ? '/tmp/phone-' : '/tmp/room-') + name + '.png',
        scale: 'css',
        animations: 'disabled',
      })
    }
  }
})
test('restore a plan, project a local photo and add floor tiles', async ({ page, isMobile }) => {
  test.setTimeout(90000)
  await page.goto('/showroom')
  const g = page.locator('.gallery')
  if (isMobile) await g.getByRole('button', { name: '展厅工具' }).click()
  await g.getByRole('button', { name: '用砖估算' }).click()
  const canvas = g.locator('.stage canvas').first()
  await g.getByLabel('长 m', { exact: true }).fill('6')
  await g.getByLabel('宽 m', { exact: true }).fill('5')
  await g.getByLabel('墙高 m', { exact: true }).fill('3')
  await expect(canvas).toHaveAttribute('data-room-size', '6x5x3', { timeout: 25000 })
  if (isMobile) await g.getByRole('button', { name: '关闭' }).click()
  await (await toolbarAction(page, '收藏方案', '.scene-bar')).click()
  await (await toolbarAction(page, '分享链接', '.scene-bar')).click()
  const url = await g.locator('input[readonly]').inputValue()
  expect(JSON.parse(new URL(url).searchParams.get('plan')!).measure.length).toBe(6)
  await page.goto(url)
  await expect(canvas).toHaveAttribute('data-room-size', '6x5x3', { timeout: 25000 })
  await expect(page).toHaveURL(/plan=/)
  if (isMobile) await g.getByRole('button', { name: '展厅工具' }).click()
  await g.getByRole('button', { name: '用砖估算' }).click()
  await expect(g.getByLabel('长 m', { exact: true })).toHaveValue('6')
  await g.getByLabel('长 m', { exact: true }).fill('9')
  if (isMobile) await g.getByRole('button', { name: '关闭' }).click()
  await g.getByText('本机方案 · 1').click()
  await g.getByRole('button', { name: /客厅.*A60F001/ }).click()
  await expect(g.getByLabel('长 m', { exact: true })).toHaveValue('6')
  if (isMobile) await g.getByRole('button', { name: '展厅工具' }).click()
  if (capturePreviews) await page.screenshot({ path: '/tmp/estimate-' + isMobile + '.png', scale: 'css' })
  for (const side of ['地砖']) {
    await g.getByRole('combobox', { name: side + ' 选择等级和色号' }).click()
    if (capturePreviews && side === '地砖')
      await page.screenshot({ path: '/tmp/grade-menu-' + isMobile + '.png', scale: 'css', animations: 'disabled' })
    await page.getByRole('option', { name: /L1.*D2/ }).click()
    await g
      .getByRole('button', { name: '加入购物车', exact: true })
      .nth(side === '地砖' ? 0 : 1)
      .click()
    await expect(g.getByText('已加入购物车', { exact: true })).toBeVisible()
  }
  await g.getByRole('button', { name: '房间照片试铺' }).click()
  await g
    .getByLabel('房间照片试铺', { exact: true })
    .and(page.locator('input'))
    .setInputFiles('public/showroom/oak.webp')
  await expect(g.locator('[style*="matrix3d"]')).toBeVisible()
  await expect(g.getByRole('combobox', { name: '房间照片试铺' })).toHaveCount(0)
  if (capturePreviews) await page.screenshot({ path: '/tmp/photo-' + isMobile + '.png', scale: 'css' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
})
test('dense showroom keeps the material list inside the workspace', async ({ page, isMobile }) => {
  await page.addInitScript(() => Reflect.set(window, '__denseGallery', true))
  await page.goto('/showroom')
  const gallery = page.locator('.gallery')
  await expect(gallery.locator('.modes')).toHaveCount(0)
  if (isMobile) {
    await expect(gallery.locator('.tool-drawer')).toBeHidden()
    expect(await gallery.locator('.stage').evaluate((e) => Math.abs(e.clientHeight - innerHeight))).toBeLessThan(2)
    await expect(page.locator('.mobile-nav')).toHaveCount(0)
    await gallery.getByRole('button', { name: '展厅工具' }).click()
  } else {
    const bottom = await page.locator('.app-sidebar').evaluate((e) => e.getBoundingClientRect().bottom)
    expect(Math.abs((await gallery.evaluate((e) => e.getBoundingClientRect().bottom)) - bottom)).toBeLessThan(2)
  }
  const grid = gallery.locator('.samples')
  await expect(grid.getByRole('button')).toHaveCount(50)
  await expect(gallery.locator('.stage[aria-busy=false] canvas').first()).toBeVisible({ timeout: 25000 })
  const metrics = await grid.evaluate((el) => ({
    cols: getComputedStyle(el).gridTemplateColumns.split(' ').length,
    scroll: el.scrollHeight > el.clientHeight,
    top: el.getBoundingClientRect().top,
  }))
  expect(metrics.cols).toBeGreaterThanOrEqual(4)
  expect(metrics.scroll).toBeTruthy()
  expect(metrics.top).toBeLessThan(660)
  expect(
    await gallery.evaluate(
      (el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight,
    ),
  ).toBeTruthy()
  if (capturePreviews)
    await page.screenshot({ path: '/tmp/compact-' + isMobile + '.png', animations: 'disabled', scale: 'css' })
  await grid.getByRole('button').last().click()
  await expect(gallery.getByRole('button', { name: /地砖.*W12P550/ })).toBeVisible()
})
test('showroom loader waits for texture and honors reduced motion', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  let release!: () => void
  const hold = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/showroom/mineral.webp', async (r) => {
    await hold
    await r.continue()
  })
  await page.goto('/showroom', { waitUntil: 'domcontentloaded' })
  const loader = page.locator('.stage .room-loading')
  try {
    await expect(loader).toBeVisible()
    await expect(loader.locator('i').first()).toHaveCSS('animation-name', 'none')
    if (capturePreviews) await page.screenshot({ path: '/tmp/loader-' + isMobile + '.png', scale: 'css' })
  } finally {
    release()
  }
  await expect(page.locator('.stage[aria-busy=false] canvas').first()).toBeVisible({ timeout: 25000 })
  await expect(loader).toHaveCount(0)
})

test('resize a large room and retain the last valid size during input', async ({ page, isMobile }) => {
  test.setTimeout(90000)
  const errors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error' && msg.text().includes('Shader Error')) errors.push(msg.text())
  })
  const plan = {
    space: 'living',
    floor: 'a',
    wall: '',
    measure: { length: 5, width: 4, height: 2.8, loss: 8, openings: 0 },
    split: {
      columns: 2,
      rows: 2,
      settings: { gap: 4, grout: '#b4b0a8', cropX: 50, cropY: 50, cropZoom: 1, patternSeed: 719 },
    },
  }
  await page.goto('/showroom?plan=' + encodeURIComponent(JSON.stringify(plan)))
  const g = page.locator('.gallery')
  const canvas = g.locator('.stage[aria-busy=false] canvas').first()
  const checkSize = (size: string) => expect(canvas).toHaveAttribute('data-room-size', size, { timeout: 25000 })
  await checkSize('5x4x2.8')
  const tools = g.getByRole('button', { name: '铺贴设置', exact: true })
  await tools.click()
  const panel = page.locator('.paving-tools')
  await expect(panel.getByRole('button', { name: '随机纹路' })).toHaveAttribute('aria-pressed', 'true')
  await panel.getByRole('button', { name: '换一组' }).click()
  await panel.getByRole('button', { name: '关闭', exact: true }).click()
  if (isMobile) await g.getByRole('button', { name: '展厅工具' }).click()
  await g.getByRole('button', { name: '用砖估算' }).click()
  const length = g.getByLabel('长 m', { exact: true })
  const width = g.getByLabel('宽 m', { exact: true })
  await length.clear()
  await width.fill('100')
  await checkSize('5x4x2.8')
  await length.fill('120')
  await checkSize('120x100x2.8')
  await width.fill('3.5')
  await length.fill('4.2')
  await g.getByLabel('墙高 m', { exact: true }).fill('3.4')
  await checkSize('4.2x3.5x3.4')
  if (isMobile) await g.getByRole('button', { name: '关闭' }).click()
  if (capturePreviews)
    await page.screenshot({ path: '/tmp/resized-' + isMobile + '.png', scale: 'css', animations: 'disabled' })
  expect(errors).toEqual([])
})

test('compact showroom actions stay accessible after save and share', async ({ page, isMobile }) => {
  test.skip(!isMobile)
  await page.setViewportSize({ width: 320, height: 660 })
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => undefined } }),
  )
  await page.goto('/showroom')
  const g = page.locator('.gallery')
  await g.getByRole('combobox', { name: '瓷砖展厅' }).click()
  await page.getByRole('option', { name: '商业空间' }).click()
  await (await toolbarAction(page, '收藏方案', '.scene-bar')).click()
  await (await toolbarAction(page, '分享链接', '.scene-bar')).click()
  await expect(g.getByRole('status').filter({ hasText: '已复制' })).toBeVisible()
  await expect(g.locator('input[readonly]')).toBeHidden()
  await expect(g.locator('.stage[aria-busy=false] canvas').first()).toBeVisible({ timeout: 25000 })
  for (const width of [320, 390, 720]) {
    await page.setViewportSize({ width, height: width === 720 ? 375 : 740 })
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    await expect
      .poll(() =>
        g.evaluate((root) => {
          const bar = root.querySelector('.scene-bar')!.getBoundingClientRect()
          const tools = root.querySelector('.stage-tools')!.getBoundingClientRect()
          const buttons = [
            ...root.querySelectorAll(
              '.scene-bar > div > button,.scene-bar summary,.stage-tools button,.zoom button,.surface-strip button,.floating-tools',
            ),
          ]
            .map((b) => b.getBoundingClientRect())
            .filter((b) => b.width)
          return (
            tools.top >= bar.bottom &&
            buttons.every(
              (b) => b.width >= 44 && b.height >= 44 && b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight,
            )
          )
        }),
      )
      .toBe(true)
    if (capturePreviews) await page.screenshot({ path: '/tmp/shop-mobile-' + width + '.png', scale: 'css' })
  }
})

test('facade keeps preset views and zoom controls on desktop only', async ({ page, isMobile }) => {
  await page.goto('/showroom')
  const gallery = page.locator('.gallery')
  if (isMobile) {
    await gallery.getByRole('combobox', { name: '瓷砖展厅' }).click()
    await page.getByRole('option', { name: '大厦外墙' }).click()
  } else await gallery.getByRole('button', { name: '大厦外墙' }).first().click()
  const facade = gallery.locator('.facade')
  await expect(facade.locator('canvas').first()).toBeVisible({ timeout: 25000 })
  await expect(facade.locator('.views, .zoom')).toHaveCount(isMobile ? 0 : 2)
  if (capturePreviews)
    await page.screenshot({ path: '/tmp/showcase-' + isMobile + '.png', scale: 'css', animations: 'disabled' })
  if (!isMobile) {
    for (const name of ['正立面', '背立面', '入口', '3D']) {
      const button = facade.getByRole('button', { name, exact: true })
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
    }
  }
})

async function mockAnonymous(visitor: import('@playwright/test').Page) {
  const anonymous = uiSupabaseModule
    .replace("session: { user: signedInUser, access_token: 'ui-test-token' }", 'session: null')
    .replace('user: signedInUser', 'user:null')
  await visitor.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: anonymous }),
  )
}
test('shared models open without a session or catalog access', async ({ page, browser, isMobile, baseURL }) => {
  test.setTimeout(120000)
  const visitor = await browser.newPage({ baseURL, viewport: page.viewportSize()! })
  await mockAnonymous(visitor)
  await page.goto('/showroom')
  const g = page.locator('.gallery')
  for (const facade of [false, true]) {
    if (facade) {
      if (isMobile) {
        await g.getByRole('combobox', { name: '瓷砖展厅' }).click()
        await page.getByRole('option', { name: '大厦外墙' }).click()
      } else await g.getByRole('button', { name: '大厦外墙' }).first().click()
      await g.getByRole('button', { name: /配砖.*原/ }).click()
      await g.getByRole('button', { name: 'B12G002', exact: true }).first().click()
      await g.locator('.toolbar button').first().click()
    }
    await (await toolbarAction(page, '分享链接', '.scene-bar')).click()
    const url = await g.locator('input[readonly]').inputValue()
    await visitor.goto(url)
    const view = visitor.locator('.shared-showroom')
    await expect(
      view.locator(facade ? '.facade[data-light="1"] canvas' : '.stage[aria-busy=false] canvas').first(),
    ).toBeVisible({ timeout: 25000 })
    await expect(visitor.locator('button,input,nav,aside,.gallery,.app-sidebar')).toHaveCount(0)
    if (capturePreviews)
      await visitor.screenshot({
        path: '/tmp/visitor-' + facade + '-' + isMobile + '.png',
        scale: 'css',
        timeout: 30000,
      })
  }
  await visitor.goto('/showroom/view?plan=invalid')
  await expect(visitor.locator('.shared-showroom [role=alert]')).toBeVisible()
  await visitor.goto('/showroom')
  await expect(visitor).toHaveURL(/\/login/)
  await visitor.close()
})

test('terrace renders three perspectives and shares the tiled stairs', async ({ page, isMobile, browser, baseURL }) => {
  test.setTimeout(90000)
  await page.goto('/showroom')
  const g = page.locator('.gallery')
  if (isMobile) {
    await g.getByRole('combobox', { name: '瓷砖展厅' }).click()
    await page.getByRole('option', { name: '室外庭院' }).click()
  } else await g.getByRole('button', { name: '室外庭院', exact: true }).first().click()
  const model = g.locator('.stage[aria-busy=false] canvas').first()
  await expect(model).toBeVisible({ timeout: 25000 })
  if (capturePreviews) {
    await page.waitForLoadState('networkidle')
    await expect(g.locator('.model-host.revealed')).toHaveCSS('opacity', '1', { timeout: 15000 })
    await page.screenshot({
      animations: 'disabled',
      path: '/tmp/terrace-' + isMobile + '.png',
      scale: 'css',
      timeout: 30000,
    })
  }
  await expect(g.locator('.floor-only button')).toHaveAccessibleName(/地砖.*(A60F001|B12G002)/)
  await g.locator('.floor-only button').click()
  await g.getByRole('button', { name: '用砖估算' }).click()
  await expect(g.getByLabel('长 m', { exact: true })).toBeVisible()
  await g.getByRole('button', { name: '选材', exact: true }).click()
  await g.getByRole('button', { name: 'A60F001', exact: true }).first().click()
  await expect(g.locator('.surface-strip button')).toHaveCount(1)
  await expect(model).toBeVisible({ timeout: 25000 })
  for (const [label, angle] of [
    ['铺贴', 'paving'],
    ['全景', 'garden'],
    ['台阶', 'steps'],
  ] as const) {
    await g.getByRole('button', { name: label, exact: true }).click()
    await expect(model).toHaveAttribute('data-patio-view', angle)
  }
  if (capturePreviews) {
    await page.waitForFunction(() => !document.querySelector('.stage canvas')?.getAnimations().length)
    await page.screenshot({ path: '/tmp/stair-ui-' + isMobile + '.png', scale: 'css', timeout: 30000 })
  }
  await (await toolbarAction(page, '分享链接', '.scene-bar')).click()
  const url = await g.locator('input[readonly]').inputValue()
  expect(JSON.parse(new URL(url).searchParams.get('plan')!)).toMatchObject({
    space: 'terrace',
    wall: '',
    floor: 'a',
    patioView: 'steps',
  })
  const visitor = await browser.newPage({ baseURL, viewport: page.viewportSize()! })
  await mockAnonymous(visitor)
  await visitor.goto(url)
  await expect(visitor.locator('.shared-showroom .stage[aria-busy=false] canvas').first()).toBeVisible({
    timeout: 25000,
  })
  await expect(visitor.locator('.stage canvas').first()).toHaveAttribute('data-patio-view', 'steps')
  await expect(visitor.locator('button,input,nav,aside,.gallery,.app-sidebar')).toHaveCount(0)
  await visitor.close()
})

test('compare two floor finishes at one camera position and save a thumbnail', async ({ page, isMobile }) => {
  test.setTimeout(75000)
  await page.goto('/showroom')
  const gallery = page.locator('.gallery')
  const canvas = gallery.locator('.stage[aria-busy=false] .model-host canvas')
  await expect(canvas).toBeVisible({ timeout: 25000 })
  await canvas.evaluate((el) => el.setAttribute('data-original', 'true'))
  await gallery.locator('.model-host').press('ArrowRight')
  await gallery.getByRole('button', { name: '对比型号', exact: true }).click()
  if (isMobile) await gallery.locator('.floor-only button').click()
  await gallery.getByRole('button', { name: 'B12G002', exact: true }).click()
  const divider = gallery.getByRole('slider', { name: '拖动对比线' })
  await expect(divider).toBeVisible({ timeout: 25000 })
  await expect(canvas).toHaveAttribute('data-original', 'true')
  await expect(gallery.locator('.model-host canvas')).toHaveCount(1)
  await expect(gallery.locator('.comparison-still canvas')).toBeVisible()
  await divider.press('ArrowRight')
  await expect(divider).toHaveValue('51')
  await expect(gallery.locator('.comparison')).toContainText('A60F001')
  await expect(gallery.locator('.comparison')).toContainText('B12G002')
  await page.screenshot({ path: test.info().outputPath('compare.png'), scale: 'css', animations: 'disabled' })
  await gallery.locator('.comparison button').click()
  await expect(divider).toHaveCount(0)
  await (await toolbarAction(page, '收藏方案', '.scene-bar')).click()
  await expect(gallery.locator('.scene-bar details img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/)
  await gallery.locator('.model-host').click()
  await expect(gallery.getByRole('button', { name: '显示工具' })).toBeVisible()
  await gallery.getByRole('button', { name: '显示工具' }).click()
  await expect(gallery.getByRole('button', { name: '对比型号' })).toBeVisible()
})

test('showroom selection exports product samples without internal fields', async ({ page, isMobile }) => {
  await page.goto('/showroom')
  const gallery = page.locator('.gallery')
  const board = page.locator('dialog.sample-board')
  const open = async () => {
    if (isMobile) await gallery.locator('.floor-only button').click()
    await gallery.getByRole('button', { name: /^选品册/ }).click()
  }
  await open()
  const img = board.getByAltText('铺贴预览')
  await expect(img).toBeVisible()
  await board.getByRole('button', { name: '错缝' }).click()
  await board.getByRole('button', { name: '加入选品册' }).click()
  await expect(board.getByRole('link', { name: '保存图片' })).toHaveAttribute('href', /^data:image\/jpeg/)
  await board.getByRole('button', { name: '关闭' }).click()
  await gallery.getByRole('button', { name: 'B12G002', exact: true }).click()
  await open()
  await board.getByRole('button', { name: '加入选品册' }).click()
  if (process.env.SHOT_DIR) {
    await board.screenshot({ path: process.env.SHOT_DIR + '/board-' + isMobile + '.png' })
    const download = page.waitForEvent('download')
    await board.getByRole('link', { name: '保存图片' }).click()
    await (await download).saveAs(process.env.SHOT_DIR + '/selection-' + isMobile + '.jpg')
  }
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }))
  await board.getByRole('button', { name: '复制清单' }).click()
  await expect(board.locator('textarea')).toHaveValue(/A60F001.*错缝[\s\S]*B12G002.*对缝/)
  await expect(board.locator('textarea')).not.toHaveValue(/库存|价格|https:|D2|USD|L1/)

  await board.getByRole('button', { name: '移除 A60F001' }).click()
  await expect(board).not.toContainText('A60F001')
})
