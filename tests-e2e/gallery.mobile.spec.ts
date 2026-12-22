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
  await page.goto('/settings')
  const group = page.getByRole('group', { name: /登录首页/ })
  await group.getByText('我的工作台').click()
  if (capturePreviews)
    await page.screenshot({
      path: '/tmp/landing-' + page.viewportSize()!.width + '.png',
      scale: 'css',
      animations: 'disabled',
    })
  await page.goto('/')
  await expect(page).toHaveURL(/\/workspace$/)
  await page.goto('/settings')
  await group.getByText('商品', { exact: true }).click()
  await page.goto('/')
  await expect(page).toHaveURL(/\/catalog$/)
  await page.goto('/settings')
  await group.getByText('系统默认').click()
  await page.goto('/')
  await expect(page).toHaveURL(/\/admin\/products$/)
})
test('pair floor and wall, swap and open product', async ({ page, isMobile }) => {
  await page.goto('/showroom')
  const gallery = page.locator('.gallery')
  await gallery.getByRole('button', { name: /墙砖.*原墙面/ }).click()
  await gallery.getByRole('button', { name: 'B12G002', exact: true }).click()
  await expect(gallery.locator('a[href^="/catalog?product"]')).toHaveAttribute('href', '/catalog?product=b')
  await expect(gallery.locator('.stage[aria-busy=false] canvas').first()).toBeVisible({ timeout: 25000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await expect(gallery.locator('.tile-loader')).toHaveCount(0)
  if (capturePreviews)
    await page.screenshot({ path: '/tmp/gallery-' + isMobile + '.png', scale: 'css', animations: 'disabled' })
  await gallery.getByRole('button', { name: '交换墙地砖' }).click()
  await expect(gallery.locator('a[href^="/catalog?product"]')).toHaveAttribute('href', '/catalog?product=a')
})

test('catalog permission protects showroom and landing choices', async ({ page }) => {
  const body = uiSupabaseModule.replace('!window.__ordinaryAdmin', "false, staff_permissions:['orders']")
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
  await page.addInitScript(() => localStorage.setItem('tileport:home:admin-1', '/catalog'))
  await page.goto('/showroom')
  await expect(page).toHaveURL(/\/orders$/)
  await page.goto('/')
  await expect(page).toHaveURL(/\/orders$/)
  await page.goto('/settings')
  await expect(page.getByRole('group', { name: /登录首页/ }).getByText('商品', { exact: true })).toHaveCount(0)
})
test('render each furnished space with paired tiles', async ({ page, isMobile }) => {
  test.setTimeout(120000)
  await page.goto('/showroom')
  const g = page.locator('.gallery')
  await g.getByRole('button', { name: /墙砖.*原墙面/ }).click()
  await g.getByRole('button', { name: 'B12G002', exact: true }).click()
  for (const name of ['厨房', '卫生间', '商业空间', '卧室']) {
    if (isMobile) {
      await g.getByRole('combobox', { name: '瓷砖展厅' }).click()
      if (capturePreviews && name === '厨房')
        await page.screenshot({ path: '/tmp/scene-menu.png', scale: 'css', animations: 'disabled' })
      await page.getByRole('option', { name, exact: true }).click()
    } else await g.getByRole('button', { name, exact: true }).first().click()
    await expect(g.locator('.stage[aria-busy=false] canvas').first()).toBeVisible({ timeout: 25000 })
    if (capturePreviews && page.viewportSize()!.width > 1000) {
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      )
      await page.screenshot({ path: '/tmp/room-' + name + '.png', scale: 'css', animations: 'disabled' })
    }
  }
})
test('restore a plan, project a local photo and add each surface', async ({ page, isMobile }) => {
  test.setTimeout(90000)
  await page.goto('/showroom')
  const g = page.locator('.gallery')
  await g.getByRole('button', { name: /墙砖.*原墙面/ }).click()
  await g.getByText('推荐搭配').click()
  await expect(g.getByText(/按色调/)).toBeVisible({ timeout: 15000 })
  await g.getByRole('button', { name: 'B12G002', exact: true }).first().click()
  if (isMobile) await g.getByRole('button', { name: '展厅工具' }).click()
  await g.getByRole('button', { name: '用砖估算' }).click()
  await g.getByLabel('长 m', { exact: true }).fill('6')
  if (isMobile) await g.getByRole('button', { name: '关闭' }).click()
  await g.getByRole('button', { name: '收藏方案' }).click()
  await g.getByRole('button', { name: '分享链接' }).click()
  const url = await g.locator('input[readonly]').inputValue()
  expect(JSON.parse(new URL(url).searchParams.get('plan')!).measure.length).toBe(6)
  await page.goto(url)
  await expect(page).toHaveURL(/plan=/)
  if (isMobile) await g.getByRole('button', { name: '展厅工具' }).click()
  await g.getByRole('button', { name: '用砖估算' }).click()
  await expect(g.getByLabel('长 m', { exact: true })).toHaveValue('6')
  await g.getByLabel('长 m', { exact: true }).fill('9')
  if (isMobile) await g.getByRole('button', { name: '关闭' }).click()
  await g.getByText('本机方案 · 1').click()
  await g.getByRole('button', { name: /客厅.*A60F001.*B12G002/ }).click()
  await expect(g.getByLabel('长 m', { exact: true })).toHaveValue('6')
  if (isMobile) await g.getByRole('button', { name: '展厅工具' }).click()
  if (capturePreviews) await page.screenshot({ path: '/tmp/estimate-' + isMobile + '.png', scale: 'css' })
  for (const side of ['地砖', '墙砖']) {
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
  await g.getByRole('combobox', { name: '房间照片试铺' }).click()
  await page.getByRole('option', { name: '墙砖' }).click()
  await expect(g.locator('[style*="matrix3d"]')).toBeVisible()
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
