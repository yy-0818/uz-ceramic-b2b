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
  await off.click({ timeout: 6000 })
  await expect(on).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('pushAction'))).toBe('push_register')
  await page.getByRole('button', { name: '测试锁屏推送' }).click()
  await expect(page.getByText(/测试已排队/)).toBeVisible()
  await page.reload()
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
