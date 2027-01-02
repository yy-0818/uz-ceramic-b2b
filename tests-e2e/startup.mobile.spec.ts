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

test('slow administrator profile restoration keeps the first settings page and chat entry', async ({ page }) => {
  await page.clock.install()
  let loads = 0
  const body =
    uiSupabaseModule +
    `
    admin.is_super_admin = false
    const rpc = supabase.rpc
    supabase.rpc = async (name, args) => {
      if (name !== 'catalog_startup_preview') return rpc(name, args)
      await new Promise(resolve => window.releaseProfile = resolve)
      return {data: { profile: admin }, error: null}
    }
  `
  await page.route(client, (route) => {
    loads++
    return route.fulfill({ contentType: 'application/javascript', body })
  })
  await page.goto('/settings')
  await page.waitForFunction(() => !!Reflect.get(window, 'releaseProfile'))
  await page.clock.fastForward(16000)
  await expect(page.locator('#startup')).toBeVisible()
  await expect(page.locator('main, .chat-fab')).toHaveCount(0)
  expect(await page.evaluate(() => sessionStorage.getItem('app:startup-retried'))).toBeNull()
  await page.evaluate(() => Reflect.get(window, 'releaseProfile')())
  await expect(page.locator('main')).toBeVisible()
  await expect(page.locator('.chat-fab')).toBeVisible()
  await expect(page.locator('#startup')).toHaveCount(0)
  expect(loads).toBe(1)
})

for (const path of ['/catalog?hub=find', '/orders?tab=platform', '/workspace']) {
  test('restores the original destination once after a hung session at ' + path, async ({ page }) => {
    let loads = 0
    await page.clock.install()
    await page.route(client, (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body:
          ++loads === 1
            ? uiSupabaseModule + '\nsupabase.auth.getSession = () => new Promise(() => window.sessionHung = true)'
            : uiSupabaseModule,
      }),
    )
    await page.goto(path, { waitUntil: 'commit' })
    await page.waitForFunction(() => Reflect.get(window, 'sessionHung'))
    await expect(page.locator('#startup')).toBeVisible()
    await expect(page.locator('main')).toHaveCount(0)
    await page.clock.fastForward(16000)
    await expect(page.locator('main')).toBeVisible({ timeout: 12000 })
    await expect(page.locator('#startup')).toHaveCount(0)
    expect(loads).toBe(2)
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(path)
    expect(await page.evaluate(() => sessionStorage.getItem('app:startup-retried'))).toBeNull()
  })
}

test('an unstarted entry waits offline and retries when the connection returns', async ({ page }) => {
  await page.clock.install()
  let attempts = 0
  await page.route(/\/src\/main\.ts(?:\?.*)?$/, (route) => {
    if (++attempts === 1) return route.fulfill({ contentType: 'application/javascript', body: '' })
    return route.continue()
  })
  await page.goto('/settings')
  await page.context().setOffline(true)
  await page.clock.fastForward(16000)
  await expect(page.locator('#startup.failed a')).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('app:startup-retried'))).toBeNull()
  await page.context().setOffline(false)
  await expect(page.locator('main')).toBeVisible()
  expect(attempts).toBe(2)
})

test('a failed session restore gets another chance after a second startup loses connectivity', async ({ page }) => {
  let attempts = 0
  await page.route(client, (route) => {
    const failure = `\nsupabase.auth.getSession = () => new Promise(resolve => {
      window.failSession = () => resolve({data:{session:null}, error:new TypeError('offline')})
    })`
    return route.fulfill({
      contentType: 'application/javascript',
      body: uiSupabaseModule + (++attempts < 3 ? failure : ''),
    })
  })
  await page.goto('/settings')
  await page.waitForFunction(() => !!Reflect.get(window, 'failSession'))
  await page.evaluate(() => Reflect.get(window, 'failSession')())
  await expect.poll(() => attempts).toBe(2)
  await page.waitForFunction(() => !!Reflect.get(window, 'failSession'))
  await page.context().setOffline(true)
  await page.evaluate(() => Reflect.get(window, 'failSession')())
  await expect(page.locator('#startup.failed a')).toBeVisible()
  await page.context().setOffline(false)
  await expect(page.locator('main')).toBeVisible()
  expect(attempts).toBe(3)
  await expect(page).toHaveURL(/\/settings$/)
})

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

const previewMock = uiSupabaseModule
  .replace(
    'function from(table) {',
    `
    const inventory = Array.from({length:27}, (_, i) => ({
      product_id:'item'+i, model:'A12F'+(100+i), category:'12F', conversion_rate:1.44,
      total_boxes_level1: 35, total_boxes_level2:0, image_url:null,
      colors:[{color_code:'D1',stock_level:1,boxes:35}]
    }))
    function from(table) {
      if (table === 'v_products_with_colors') {
        const keys = []
        let size
        const read = {
          select: () => read,
          order: k => {keys.push(k);return read},
          limit: n => {size=n;return read},
          in: async (k,ids) => ({data:inventory.filter(p=>ids.includes(p[k]))}),
          abortSignal: async signal => {
            window.pageReads=(window.pageReads||0)+1
            if(keys.join()!=='model,product_id' || size!==24) throw Error('bad first page')
            if(window.holdPage) await new Promise(resolve=>window.releasePage=resolve)
            return {data:inventory.slice(0,size)}
          }
        }
        return read
      }`,
  )
  .replace(
    "if (name === 'catalog_compact')",
    `if (name === 'catalog_compact') {
      window.summaryReads = (window.summaryReads||0)+1
      const ok = await new Promise(resolve=>window.releaseSummary=resolve)
      if (!ok) return {error:{message:'offline'}}
      return {data:inventory.map(p=>[p.product_id,p.model,p.category,null,'',1.44,null,1,35,0,['D1']])}
    }
    if (name === 'catalog_compact')`,
  )
test.describe('finder first page', () => {
  test.beforeEach(async ({ page }) => {
    await page.route(client, (route) => route.fulfill({ contentType: 'application/javascript', body: previewMock }))
  })
  test('keeps typed searches through the full load without a partial count or false empty result', async ({ page }) => {
    await page.goto('/catalog?hub=find')
    await expect(page.locator('.finder .tile')).toHaveCount(24)
    await expect(page.locator('.phone-head .count')).not.toContainText('24')
    const q = page.locator('.finder input[type=search]')
    await q.fill('A12F126')
    await expect(page.locator('.finder .tile')).toHaveCount(0)
    await expect(page.locator('.finder')).not.toContainText('没有符合条件')
    await expect(page.locator('.finder')).toContainText('加载中')
    await page.evaluate(() => Reflect.get(window, 'releaseSummary')(true))
    await expect(page.locator('.finder .tile')).toHaveCount(1)
    await expect(q).toHaveValue('A12F126')
    await expect(page.locator('.finder .tile')).toContainText('A12F126')
    await q.fill('')
    await expect(page.locator('.phone-head .count')).toContainText('27')
    expect(await page.evaluate(() => [Reflect.get(window, 'summaryReads'), Reflect.get(window, 'pageReads')])).toEqual([
      1, 1,
    ])
  })
  test('opens real shades immediately and preserves the quantity when the summary arrives', async ({ page }) => {
    await page.goto('/catalog?hub=find')
    await page.locator('.finder .tile').first().click()
    await expect(page).toHaveURL(/product=item0/)
    const qty = page.locator('#catalog-quantity')
    await expect(qty).toHaveAttribute('max', '35')
    await qty.fill('4')
    await page.evaluate(() => Reflect.get(window, 'releaseSummary')(true))
    await expect(page.locator('.phone-head .count')).toContainText('27')
    await expect(qty).toHaveValue('4')
    await expect(page).toHaveURL(/product=item0/)
  })
  test('ignores a late preview and never replaces full results', async ({ page }) => {
    await page.addInitScript(() => Reflect.set(window, 'holdPage', true))
    await page.goto('/catalog?hub=find')
    await page.waitForFunction(() => !!Reflect.get(window, 'releasePage'))
    await page.evaluate(() => Reflect.get(window, 'releaseSummary')(true))
    await expect(page.locator('.phone-head .count')).toContainText('27')
    await page.evaluate(() => Reflect.get(window, 'releasePage')())
    await expect(page.getByRole('button', { name: '加载更多', exact: true })).toHaveCount(0)
    await page.locator('.finder .tile').nth(23).scrollIntoViewIfNeeded()
    await expect(page.locator('.finder .tile')).toHaveCount(27)
  })
  test('a failed summary keeps the first page and pull retry completes it', async ({ page }) => {
    await page.goto('/catalog?hub=find')
    await expect(page.locator('.finder .tile')).toHaveCount(24)
    await page.evaluate(() => Reflect.get(window, 'releaseSummary')(false))
    await expect(page.locator('.catalog [role=alert]')).toContainText('下拉刷新库存')
    await expect(page.locator('.finder .tile')).toHaveCount(24)
    const pull = pullPage(page)
    await page.waitForFunction(() => Reflect.get(window, 'summaryReads') === 2)
    await page.evaluate(() => Reflect.get(window, 'releaseSummary')(true))
    await pull
    await expect(page.locator('.phone-head .count')).toContainText('27')
    await expect(page.locator('.catalog [role=alert]')).toHaveCount(0)
  })
  test('does not fetch an unrelated preview on a prefiltered deep link', async ({ page }) => {
    await page.goto('/catalog?hub=find&q=A12F126')
    await page.waitForFunction(() => !!Reflect.get(window, 'releaseSummary'))
    await expect(page.locator('.catalog [aria-busy=true]')).toBeVisible()
    await page.evaluate(() => Reflect.get(window, 'releaseSummary')(true))
    await expect(page.locator('.finder .tile')).toContainText('A12F126')
    expect(await page.evaluate(() => Reflect.get(window, 'pageReads') || 0)).toBe(0)
  })
})
