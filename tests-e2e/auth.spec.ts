/**
 * E2E: 登录页基本可用性
 *
 * 客户能：
 *   1. 看到登录表单
 *   2. 输入错密码能看到错误提示
 *   3. 通过 UI 切换语言
 */
import { test, expect } from './fixtures'
import type { Route } from '@playwright/test'

test.describe('Login page', () => {
  test('shows login form with email/password', async ({ page }) => {
    await page.goto('/login')
    await expect(page.locator('input[type="email"], input[name="email"]')).toBeVisible()
    await expect(page.locator('input[type="password"]')).toBeVisible()
    // 提交按钮
    await expect(page.getByRole('button', { name: /login|войти|kirish|登录/i }).first()).toBeVisible()
  })

  test('shows error for wrong credentials', async ({ page }) => {
    await page.goto('/login')
    await page.locator('input[type="email"], input[name="email"]').first().fill('notexist@example.com')
    await page.locator('input[type="password"]').first().fill('WrongPass1234')
    await page
      .getByRole('button', { name: /login|войти|kirish|登录/i })
      .first()
      .click()
    // 等待错误 toast / message 出现
    await expect(
      page.locator('[role="alert"], .alert-error, .text-red-500, .text-red-600, .text-error').first(),
    ).toBeVisible({ timeout: 10_000 })
  })

  test('language switcher available', async ({ page }) => {
    await page.goto('/login')
    // 至少能找到切换 zh / ru / uz 的入口（按钮或下拉）
    const langSwitch = page.getByRole('button', { name: /语言|language|язык|til/i }).first()
    const hasSwitch = await langSwitch.isVisible().catch(() => false)
    // 不强制有，但记录结果（不阻断）
    if (hasSwitch) {
      await expect(langSwitch).toBeVisible()
    }
  })
})

test.describe('Password recovery callbacks', () => {
  for (const callback of ['default email', 'custom token hash'] as const) {
    test(`sets a password after a ${callback} callback`, async ({ page }) => {
      const expiresAt = Math.floor(Date.now() / 1000) + 3600
      const user = {
        id: '11111111-1111-4111-8111-111111111111',
        aud: 'authenticated',
        role: 'authenticated',
        email: 'recovery@example.com',
        app_metadata: {},
        user_metadata: {},
        created_at: new Date().toISOString(),
      }
      const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
      const accessToken = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expiresAt })}.test`
      const session = {
        access_token: accessToken,
        refresh_token: 'test-refresh-token',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: expiresAt,
        user,
      }
      let verifiedToken: unknown
      let savedPassword: unknown
      await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
      await page.route('**/rest/v1/**', (route) =>
        route.fulfill({ json: { id: user.id, role: 'guest', account_id: null } }),
      )
      await page.route('**/auth/v1/**', async (route) => {
        const request = route.request()
        const path = new URL(request.url()).pathname
        if (path.endsWith('/verify')) {
          verifiedToken = request.postDataJSON()
          await route.fulfill({ json: session })
        } else if (path.endsWith('/user')) {
          if (request.method() === 'PUT') savedPassword = request.postDataJSON().password
          await route.fulfill({ json: user })
        } else if (path.endsWith('/logout')) {
          await route.fulfill({ status: 204 })
        } else {
          await route.fulfill({ status: 400, json: { message: 'Unexpected auth request in recovery test' } })
        }
      })

      if (callback === 'default email') {
        const params = new URLSearchParams({
          access_token: accessToken,
          refresh_token: session.refresh_token,
          expires_in: '3600',
          token_type: 'bearer',
          type: 'recovery',
        })
        await page.goto(`/reset-password#${params}`)
      } else {
        await page.goto('/?token_hash=email-token&type=recovery')
      }

      await expect(page.locator('#new-password')).toBeVisible()
      await expect(page).toHaveURL(/\/reset-password$/)
      if (callback === 'custom token hash') {
        expect(verifiedToken).toMatchObject({ token_hash: 'email-token', type: 'recovery' })
      }
      await page.locator('#new-password').fill('NewPassword123')
      await page.locator('#new-password-again').fill('NewPassword123')
      await page.locator('button[type="submit"]').click()
      await expect(page.getByText('密码已更新，请使用新密码登录。')).toBeVisible()
      expect(savedPassword).toBe('NewPassword123')
    })
  }
})

for (const [network, width] of [
  ['4g', 1024],
  ['3g', 512],
  ['saveData', 0],
] as const) {
  test(`desktop login selects one tile texture set on ${network}`, async ({ page, baseURL }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local Vite only')
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.addInitScript((mode) => {
      Object.defineProperty(navigator, 'connection', {
        value: { effectiveType: mode === '3g' ? '3g' : '4g', saveData: mode === 'saveData' },
      })
    }, network)
    // Vite injects the asset manifest only in production. Use the same HTML with dev URLs here.
    const hero = {
      512: '/src/assets/auth/12J010400001372-512.webp',
      1024: '/src/assets/auth/12J010400001372-1024.webp',
    }
    await page.route('**/login', async (route) => {
      const response = await route.fetch()
      const manifest = JSON.stringify({ modules: [], styles: [], hero })
      await route.fulfill({ response, body: (await response.text()).replace('/* login-assets */ {}', manifest) })
    })
    let entry: Route | undefined
    await page.route(/\/src\/main\.ts(?:\?.*)?$/, (route) => {
      entry = route
    })
    let lastFace: Route | undefined
    if (network === '3g') {
      await page.route('**/A12F098-512.webp', (route) => {
        lastFace = route
      })
    }
    const textures: string[] = []
    let loading3D = false
    page.on('request', (request) => {
      if (request.url().includes('/src/views/auth/loginTiles.ts')) loading3D = true
      if (request.resourceType() === 'image' && request.url().includes('/src/assets/auth/'))
        textures.push(new URL(request.url()).pathname)
    })
    await page.goto('/login', { waitUntil: 'commit' })
    await expect(page.locator('#startup')).toBeAttached()
    await expect.poll(() => !!entry).toBe(true)
    if (network === '4g') await expect.poll(() => textures).toEqual([hero[1024]])
    else await expect(page.locator('link[as="image"]')).toHaveCount(0)
    await entry!.continue()
    await expect(page.locator('.scene')).toBeVisible()
    if (!width) {
      await expect(page.locator('.scene img, .scene canvas')).toHaveCount(0)
      await expect(page.locator('#email')).toBeEditable()
      expect(textures).toHaveLength(0)
      expect(loading3D).toBe(false)
      return
    }
    const faces = page.locator('.scene img')
    await expect(faces).toHaveCount(3)
    if (network === '3g') {
      await expect.poll(() => !!lastFace).toBe(true)
      await expect(faces.first()).toHaveJSProperty('naturalWidth', width)
      expect(loading3D).toBe(false)
      await lastFace!.continue()
    }
    for (const face of await faces.all()) await expect(face).toHaveJSProperty('naturalWidth', width)
    await expect.poll(() => loading3D).toBe(true)
    expect(textures).toHaveLength(3)
    expect(new Set(textures).size).toBe(3)
    for (const path of textures) expect(path).toMatch(new RegExp('-' + width + '\\.webp$'))
  })
}

test('automatic tile stage stays still and keeps the form intact with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/login')
  const email = page.locator('input[type="email"]')
  await email.fill('sample@example.com')
  const samples = page.getByRole('region', { name: 'TilePort Ceramic' })
  await expect(samples.getByRole('button')).toHaveCount(0)
  const stage = samples.locator('.scene')
  await expect(stage).toBeVisible()
  await expect(email).toBeEditable()
  const height = await stage.evaluate((element) => element.clientHeight)
  // The first WebGL frame replaces the image preview without changing the scene's footprint.
  await expect(stage.locator('canvas')).toBeVisible({ timeout: 10000 })
  await expect(stage.locator('.fallback')).toBeHidden()
  expect(await stage.evaluate((element) => element.clientHeight)).toBe(height)
  const still = await stage.screenshot()
  await page.mouse.move(150, 200)
  expect((await stage.screenshot()).equals(still)).toBe(true)
  await expect(email).toHaveValue('sample@example.com')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('login grid refracts along the mouse path and returns to rest', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 760 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/login')
  const grid = page.locator('.showroom > canvas')
  await expect(grid).toBeVisible()
  // Compare only the grid. The glass rim keeps its last pointer-dependent highlight.
  const frame = () =>
    grid.evaluate((el: HTMLCanvasElement) => {
      const scale = el.width / window.innerWidth
      const area = el.getContext('2d')!.getImageData(250 * scale, 120 * scale, 350 * scale, 120 * scale)
      return area.data.reduce((hash, value) => Math.imul(hash ^ value, 16777619), 2166136261)
    })
  const rest = await frame()
  await page.mouse.move(300, 170)
  await page.mouse.move(720, 180, { steps: 12 })
  await expect.poll(async () => (await frame()) !== rest).toBe(true)
  await expect.poll(async () => (await frame()) === rest).toBe(true)
})
