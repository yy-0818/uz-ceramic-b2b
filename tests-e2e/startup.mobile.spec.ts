import { pullPage } from './support/pagePull'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const client = /\/src\/lib\/supabase\.ts(?:\?.*)?$/
const finder = /\/src\/components\/finder\/Finder\.vue(?:\?.*)?$/
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
  await page.setViewportSize({ width: 375, height: 680 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(client, (route) => route.fulfill({ contentType: 'application/javascript', body: uiSupabaseModule }))
})

for (const path of ['/catalog?hub=find', '/orders?tab=platform', '/workspace']) {
  test('restores the original destination once after a hung session at ' + path, async ({ page }) => {
    let loads = 0
    await page.addInitScript(() => {
      // Shorten only the startup watchdog. Navigation and mock data use real time.
      const schedule = window.setTimeout
      window.setTimeout = ((handler: TimerHandler, ms: number, ...args: unknown[]) =>
        schedule(handler, ms === 15000 && document.getElementById('startup') ? 2500 : ms, ...args)) as typeof setTimeout
    })
    await page.route(client, (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body:
          ++loads === 1
            ? uiSupabaseModule.replace('getSession: async () =>', 'getSession: async () => new Promise(() => {}) ||')
            : uiSupabaseModule,
      }),
    )
    await page.goto(path, { waitUntil: 'commit' })
    await expect(page.locator('#startup')).toBeVisible()
    await expect(page.locator('main')).toHaveCount(0)
    await expect(page.locator('main')).toBeVisible({ timeout: 12000 })
    await expect(page.locator('#startup')).toHaveCount(0)
    expect(loads).toBe(2)
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(path)
    expect(await page.evaluate(() => sessionStorage.getItem('app:startup-retried'))).toBeNull()
  })
}

test('a permanently missing entry module retries once and leaves a manual way out', async ({ page }) => {
  let attempts = 0
  await page.route(/\/src\/main\.ts(?:\?.*)?$/, (route) => {
    attempts++
    return route.abort()
  })
  await page.goto('/catalog?hub=find', { waitUntil: 'commit' })
  await expect.poll(() => attempts).toBe(2)
  await expect(page.locator('#startup.failed a')).toHaveText(/重新加载/)
  await page.evaluate(() => document.getElementById('startup')?.dispatchEvent(new Event('startup-failed')))
  await expect(page.locator('#startup.failed a')).toBeVisible()
  expect(attempts).toBe(2)
})

test('a recovery link never automatically replays on a missing module', async ({ page }) => {
  let attempts = 0
  await page.route(/\/src\/main\.ts(?:\?.*)?$/, (route) => {
    attempts++
    return route.abort()
  })
  await page.goto('/?type=recovery&token_hash=fixture')
  await expect(page.locator('#startup.failed a')).toBeVisible()
  expect(attempts).toBe(1)
})

test('preloads finder during the inventory read and keeps a visible placeholder through both waits', async ({
  page,
}) => {
  const mock = uiSupabaseModule.replace(
    "if (name === 'catalog_compact')",
    `
    if (name === 'catalog_startup_preview') {
      admin.role='customer'
      return { data:{ profile:admin, account:parent, categories:[{cat:'12F',boxes:10,models:1,colors:1}] } }
    }
    if (name === 'catalog_compact') {
      await new Promise(resolve => window.finishInventory=resolve)
      return {data:[['id1','MODEL-12F','12F',null,'',1,1,1,10,0,[]]]}
    }
    if (name === 'catalog_compact')`,
  )
  await page.route(client, (route) => route.fulfill({ contentType: 'application/javascript', body: mock }))
  let finish!: () => void
  const chunk = new Promise<void>((resolve) => (finish = resolve))
  let started = false
  await page.route(finder, async (route) => {
    started = true
    await chunk
    await route.continue()
  })
  await page.goto('/catalog?hub=find')
  try {
    await expect.poll(() => started).toBe(true)
    await expect(page.locator('.catalog [aria-busy=true] .loading-placeholder').first()).toBeVisible()
    await page.evaluate(() => (window as any).finishInventory())
    await expect(page.locator('.catalog [aria-busy=true]')).toHaveCount(0)
    await expect(page.locator('.catalog [role=status] .loading-placeholder').first()).toBeVisible()
  } finally {
    finish()
  }
  await expect(page.locator('.finder .tile')).toContainText('MODEL-12F')
})

test('a broken lazy staff panel leaves navigation and a recovery action available', async ({ page }) => {
  await page.route(/\/src\/views\/admin\/StaffManagementPage\.vue(?:\?.*)?$/, (route) => route.abort())
  await page.goto('/settings/staff')
  await expect(page.getByRole('alert').filter({ hasText: '这部分内容加载失败' })).toBeVisible()
  await expect(page.getByRole('button', { name: '重新加载', exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '移动端导航' })).toBeVisible()
})

test('a stalled inventory read can be replaced by a pull without leaving the finder', async ({ page }) => {
  await page.addInitScript(() => {
    const schedule = window.setTimeout
    window.setTimeout = ((handler: TimerHandler, ms: number, ...args: unknown[]) =>
      schedule(handler, ms === 25000 ? 900 : ms, ...args)) as typeof setTimeout
  })
  const mock = uiSupabaseModule.replace(
    "if (name === 'catalog_compact')",
    `
    if (name === 'catalog_compact') {
      if (!window.initialRead) {
        window.initialRead = true
        await new Promise(resolve => window.finishOldRead=resolve)
        return {data:[]}
      }
      return {data:[['id1','MODEL-12F','12F',null,'',1,1,1,10,0,[]]]}
    }
    if (name === 'catalog_compact')`,
  )
  await page.route(client, (route) => route.fulfill({ contentType: 'application/javascript', body: mock }))
  await page.goto('/catalog?hub=find')
  const error = page.locator('.catalog [role=alert]').filter({ hasText: '加载超时' })
  await expect(error).toContainText('下拉刷新库存')
  await pullPage(page)
  await expect(error).toHaveCount(0)
  await page.evaluate(() => (window as any).finishOldRead())
  await expect(page.locator('.finder .tile')).toContainText('MODEL-12F')
  await expect(page).toHaveURL(/catalog\?hub=find$/)
})
