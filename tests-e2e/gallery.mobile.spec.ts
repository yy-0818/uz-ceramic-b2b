import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
test.beforeEach(async ({ page, baseURL, isMobile }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocks only')
  await page.setViewportSize({ width: isMobile ? 390 : 1366, height: 844 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body = uiSupabaseModule.replace(
    "if (name === 'catalog_compact')",
    `if(name==='catalog_compact')return {data:[['a','A60F001','60F','/showroom/mineral.webp',null,1.44,null,1,10,0,[]],['b','B12G002','12G','/showroom/oak.webp',null,1.44,null,2,10,0,[]]],error:null}
 if (name === 'catalog_compact')`,
  )
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
})
test('choose login home without overriding deep links', async ({ page }) => {
  await page.goto('/settings')
  const group = page.getByRole('group', { name: /登录首页/ })
  await group.getByText('我的工作台').click()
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
  await expect(gallery.getByRole('link', { name: '查看商品' })).toHaveAttribute('href', '/catalog?product=b')
  await expect(gallery.locator('.stage[aria-busy=false] canvas').first()).toBeVisible({ timeout: 15000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await expect(gallery.locator('.tile-loader')).toHaveCount(0)
  await page.screenshot({ path: '/tmp/gallery-' + isMobile + '.png', scale: 'css', animations: 'disabled' })
  await gallery.getByRole('button', { name: '交换墙地砖' }).click()
  await expect(gallery.getByRole('link', { name: '查看商品' })).toHaveAttribute('href', '/catalog?product=a')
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
