import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

for (const [role, paths] of Object.entries({
  admin: ['/admin/products', '/inventory', '/receipts', '/purchase', '/showroom', '/notifications'],
  customer: ['/catalog', '/sales', '/orders', '/settings'],
})) {
  test(`${role} can open the side chat on business pages except the chat desk`, async ({ page, baseURL }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    test.setTimeout(90000)
    await page.addInitScript(() => localStorage.setItem('tp:purchase-tour:v1:admin-1', 'seen'))
    const body = uiSupabaseModule + (role === 'customer' ? "\nadmin.role='customer';admin.is_super_admin=false" : '')
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body }),
    )
    const fab = page.locator('.chat-fab')
    for (const path of paths)
      await test.step(path, async () => {
        await page.goto(path)
        await expect(fab).toBeInViewport()
        expect(new URL(page.url()).pathname).toBe(path)
        const box = (await fab.boundingBox())!
        expect(page.viewportSize()!.width - box.x - box.width).toBeLessThan(24)
        await fab.click()
        await expect(page.locator('#global-chat-panel [data-ai-room]')).toBeVisible()
      })
    await page.goto('/chat')
    await expect(page.locator('[data-ai-room]')).toBeVisible()
    await expect(fab).toHaveCount(0)
  })
}

test('workspace keeps pinned chat in navigation and restores the order header button on return', async ({
  page,
  baseURL,
  isMobile,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: isMobile ? 320 : 1024, height: 720 })
  if (isMobile)
    await page.addInitScript(() =>
      localStorage.setItem('tileport:nav:admin-1', JSON.stringify(['/catalog', '/orders', '/chat'])),
    )
  const body = uiSupabaseModule + "\nadmin.role='customer';admin.is_super_admin=false"
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  const nav = page.locator(isMobile ? '.mobile-nav' : '.app-sidebar')
  const headerButton = page.locator('.app-header .chat-fab')
  await page.goto('/orders')
  await expect(headerButton).toBeVisible()
  await nav.locator('a[href="/workspace"]').click()
  await expect(page.locator('.desk')).toBeVisible()
  await expect(page.locator('.chat-fab')).toHaveCount(0)
  await expect(nav.locator('a[href="/chat"]')).toBeVisible()
  for (const view of ['tasks', 'progress']) {
    await page.locator(`.desk a[href*="view=${view}"]`).click()
    await expect(page.locator('.desk .queue-filters')).toBeVisible()
    await expect(page.locator('.chat-fab')).toHaveCount(0)
    await page.goBack()
  }
  await nav.locator('a[href="/orders"]').click()
  await headerButton.click()
  await expect(page.locator('#global-chat-panel [data-ai-room]')).toBeVisible()
})

test('guest can dismiss the announcement without gaining chat access', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body =
    uiSupabaseModule +
    `
    admin.role='guest'
    admin.is_super_admin=false
    const rpc=supabase.rpc
    supabase.rpc=async(name,args)=>{
      if(name==='rpc_notifications_list')return {data:[{id:'other',kind:'system'},{id:'launch',kind:'system',payload:{campaign:'tileport-ai-launch-v1'}}]}
      if(name==='rpc_notifications_mark_read'){window.marked=args.p_id;return {error:null}}
      return rpc(name,args)
    }`
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/guest/products')
  const notice = page.getByRole('status').filter({ hasText: 'AI 客服已上线' })
  await expect(notice).toBeInViewport()
  await expect(page.locator('.chat-fab')).toHaveCount(0)
  await notice.locator('button').click()
  await expect(notice).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'marked'))).toBe('launch')
})
