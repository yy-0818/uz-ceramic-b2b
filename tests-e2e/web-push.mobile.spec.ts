import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
test('device push opts in, restores and unsubscribes', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.addInitScript(() => {
    localStorage.setItem('app:locale', 'zh')
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted', requestPermission: async () => 'granted' },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', { value: class {}, configurable: true })
    const sub = {
      endpoint: 'https://fcm.googleapis.com/test/device',
      toJSON: () => ({ keys: { auth: 'abc', p256dh: 'def' } }),
      unsubscribe: async () => true,
    }
    const reg = {
      pushManager: {
        getSubscription: async () => (localStorage.getItem('pushAction') === 'push_register' ? sub : null),
        subscribe: async () => sub,
      },
    }
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { register: async () => reg, getRegistration: async () => reg, ready: Promise.resolve(reg) },
      configurable: true,
    })
  })
  const body = uiSupabaseModule
    .replace(
      'invoke: async (name, { body }) => {',
      "invoke: async (name, { body }) => { if(name==='web-push')return {data:{key:'mock'}};",
    )
    .replace(
      "if (name === 'set_staff_role')",
      "if(name==='push_test')return {data:true,error:null};if(name.startsWith('push_')){localStorage.setItem('pushAction',name);return {error:null}} if (name === 'set_staff_role')",
    )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/notifications')
  const off = page.getByRole('button', { name: '开启本设备离线推送', exact: true })
  const on = page.getByRole('button', { name: '关闭本设备离线推送', exact: true })
  if (page.viewportSize()!.width < 768) await page.getByRole('button', { name: '通知设置' }).click()
  await off.click({ timeout: 6000 })
  await expect(on).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('pushAction'))).toBe('push_register')
  await page.getByRole('button', { name: '测试锁屏推送' }).click()
  await expect(page.getByText(/测试已排队/)).toBeVisible()
  await page.reload()
  if (page.viewportSize()!.width < 768) await page.getByRole('button', { name: '通知设置' }).click()
  await on.click({ timeout: 6000 })
  await expect(off).toBeEnabled()
  expect(await page.evaluate(() => localStorage.getItem('pushAction'))).toBe('push_unregister')
})

for (const mode of ['skip', 'install', 'enabled', 'standalone']) {
  test('first sign-in push guide: ' + mode, async ({ page, baseURL }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    await page.addInitScript((mode) => {
      localStorage.setItem('app:locale', 'zh')
      const ios = ['install', 'standalone'].includes(mode)
      Object.defineProperty(navigator, 'userAgent', { value: ios ? 'iPhone Safari' : 'Android Chrome' })
      Object.defineProperty(navigator, 'standalone', { value: mode === 'standalone' })
      if (mode === 'enabled') localStorage.setItem('zp.push.owner', 'admin-1')
      if (mode === 'install') return
      Object.defineProperty(window, 'Notification', {
        value: {
          permission: mode === 'enabled' ? 'granted' : 'default',
          requestPermission: async () => {
            localStorage.setItem('prompted', 'yes')
            return 'granted'
          },
        },
        configurable: true,
      })
      Object.defineProperty(window, 'PushManager', { value: class {}, configurable: true })
      const sub = {
        endpoint: 'https://fcm.googleapis.com/test/device',
        toJSON: () => ({ keys: { auth: 'abc', p256dh: 'def' } }),
      }
      const reg = {
        pushManager: { getSubscription: async () => (mode === 'enabled' ? sub : null), subscribe: async () => sub },
      }
      Object.defineProperty(navigator, 'serviceWorker', {
        value: { register: async () => reg, ready: Promise.resolve(reg) },
        configurable: true,
      })
    }, mode)
    const body = uiSupabaseModule
      .replace('auth: {', 'auth: {signInWithPassword:async()=>({data:{user:signedInUser},error:null}),')
      .replace(
        'invoke: async (name, { body }) => {',
        "invoke: async (name, { body }) => { if(name==='web-push')return {data:{key:'mock'}};",
      )
      .replace(
        "if (name === 'set_staff_role')",
        "if(name==='push_register'){localStorage.setItem('registered','1');return {error:null}} if(name==='set_staff_role')",
      )
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body }),
    )
    async function login() {
      await page.goto('/login?redirect=/notifications')
      await page.locator('#email').fill('user@example.org')
      await page.locator('#password').fill('mock-password')
      await page.locator('form button[type=submit]').click()
      await expect(page).toHaveURL(/\/notifications$/)
      await expect(page.locator('main h1').first()).toBeAttached()
    }
    await login()
    const dialog = page.getByRole('dialog')
    if (mode === 'enabled') {
      await expect.poll(() => page.evaluate(() => localStorage.getItem('registered'))).toBe('1')
      await expect(dialog).toHaveCount(0)
      return
    }
    await expect(dialog).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('prompted'))).toBeNull()
    if (mode === 'install') {
      await expect(dialog).toContainText('Safari')
      await dialog.getByText('知道了').click()
    } else if (mode === 'standalone') {
      await dialog.getByText('开启本设备离线推送').click()
      await expect.poll(() => page.evaluate(() => localStorage.getItem('registered'))).toBe('1')
    } else await dialog.getByText('暂不开启').click()
    await expect(dialog).toHaveCount(0)
    await login()
    await expect(dialog).toHaveCount(0)
  })
}

test('notification preferences share the workspace with the inbox', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body = uiSupabaseModule.replace(
    'rpc: async (name, args) => {',
    `rpc: async (name,args)=>{if(name==='notification_preferences')return {data:[],error:null}
    if(name==='rpc_notifications_list')return {data:Array.from({length:args.p_limit},(_,i)=>({id:String(i),title:'Notice '+i,kind:'system',created_at:now,read_at:now})),error:null}`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/notifications')
  const panel = page.locator('main section').filter({ has: page.locator('#push-options') })
  for (const width of [1440, 1024, 768, 360, 320]) {
    await page.setViewportSize({ width, height: 720 })
    const push = await panel.boundingBox()
    const filters = await page
      .locator('main section')
      .filter({ has: page.getByRole('button', { name: '未读', exact: true }) })
      .boundingBox()
    const list = page.locator('main ul')
    await expect(list.locator('li').first()).toBeVisible()
    expect(
      await list.evaluate((el) => {
        el.scrollTop = el.scrollHeight
        return el.scrollTop
      }),
    ).toBeGreaterThan(0)
    await list.evaluate((el) => {
      el.scrollTop = 0
    })
    if (width >= 768) {
      expect(filters!.x + filters!.width).toBeLessThan(push!.x)
      const sidebar = await page.locator('.app-sidebar').boundingBox()
      const bottom = sidebar!.y + sidebar!.height
      const card = await list.locator('..').boundingBox()
      expect(Math.abs(card!.y + card!.height - bottom)).toBeLessThan(2)
      expect(Math.abs(push!.y + push!.height - bottom)).toBeLessThan(2)
      await expect(page.getByRole('button', { name: '加载更多' })).toBeInViewport()
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(720)
    } else {
      expect(filters!.y).toBeGreaterThan(push!.y)
      await expect(page.locator('#push-options')).toBeHidden()
      await expect(list.locator('li').first()).toBeInViewport()
      await page.screenshot({ path: '/tmp/tp-notices-' + width + '.png', scale: 'css' })
      await panel.getByRole('button', { name: '通知设置' }).click()
    }
    await expect(panel.getByRole('heading', { name: '锁屏与离线通知' })).toBeVisible()
    await expect(panel.getByRole('switch')).toHaveCount(4)
    if (width < 768) await panel.getByRole('button', { name: '通知设置' }).click()
    else if (width === 1440) await page.screenshot({ path: '/tmp/tp-notices-1440.png', scale: 'css' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
})

test('bell shows only unread notifications without replacing inbox history', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body = uiSupabaseModule.replace(
    'rpc: async (name, args) => {',
    `rpc: async (name,args)=>{
 const notices=[{id:'a',title:'Unread item',kind:'system',read_at:window.marked?now:null,created_at:now},{id:'b',title:'Past item',kind:'system',read_at:now,created_at:now}]
 if(name==='rpc_notifications_list'){if(args.p_only_unread)window.askedUnread=true;return {data:notices}}
 if(name==='rpc_notifications_unread_count')return {data:window.marked?0:1}
 if(name==='rpc_notifications_mark_all_read'){window.marked=true;return {data:1}}`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/notifications')
  await expect(page.locator('main')).toContainText('Past item')
  await page.locator('header button[title="通知"]').click()
  const panel = page.locator('.notification-panel')
  await expect(panel).toContainText('Unread item')
  await expect(panel).not.toContainText('Past item')
  expect(await page.evaluate(() => Reflect.get(window, 'askedUnread'))).toBe(true)
  await panel.getByRole('button', { name: '全部已读' }).click()
  await expect(panel).toContainText('暂无未读通知')
  await expect(panel.locator('a[href="/notifications"]')).toBeVisible()
  await expect(page.locator('main')).toContainText('Past item')
})
