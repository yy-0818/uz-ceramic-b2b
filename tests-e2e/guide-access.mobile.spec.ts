import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

async function openGuide(
  page: Page,
  baseURL: string | undefined,
  profile: 'child' | 'reserved' | 'chat-only' | 'super',
) {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local mocked UI only')
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const child = profile === 'child' || profile === 'reserved'
  const body =
    uiSupabaseModule +
    `
    admin.is_super_admin = ${profile === 'super'}
    if (${child}) {
      admin.role = 'customer'
      admin.account_id = sub.id
      sub.can_view_prices = false
    } else admin.staff_permissions = ['chat']
    const rpc = supabase.rpc
    supabase.rpc = async (name, args) => {
      if (name === 'child_inventory_access') return {
        data: { child: sub.id, parent: parent.id, inventory: true, reservations: ${profile === 'reserved'} },
        error: null
      }
      if (name === 'trade_book' && args.op === 'access') return { data: false, error: null }
      return rpc(name, args)
    }
    const invoke = supabase.functions.invoke
    window.guideCalls = 0
    supabase.functions.invoke = async (name, options) => {
      if (name !== 'tileport-ai-chat') return invoke(name, options)
      window.guideCalls++
      return { data: null, error: new Error('Navigation should be local') }
    }`
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/chat?room=ai')
  const open = page.locator('[data-guide-open]')
  const topic = (name: string) => page.locator(`[data-guide-topic="${name}"]`)
  const turns = page.locator('.chat-desk [data-turn]')
  const ask = async (text: string) => {
    const input = page.locator('.chat-desk form input')
    await input.fill(text)
    await input.press('Enter')
    const reply = turns.filter({ hasText: text })
    await expect(reply.locator('small').first()).toBeVisible()
    return reply
  }
  await open.click()
  return { open, topic, turns, ask }
}

for (const reservations of [false, true]) {
  test(
    'child guide keeps inventory separate from reservations with access ' + reservations,
    async ({ page, baseURL }) => {
      const { open, topic, turns, ask } = await openGuide(page, baseURL, reservations ? 'reserved' : 'child')
      await expect(topic('inventory')).toBeVisible()
      await expect(topic('reservations')).toHaveCount(reservations ? 1 : 0)
      for (const hidden of ['prices', 'sales', 'children', 'accounts', 'permissions']) {
        await expect(topic(hidden)).toHaveCount(0)
      }
      if (process.env.GUIDE_SHOTS && page.viewportSize()!.width < 768) {
        await page.screenshot({
          path: process.env.GUIDE_SHOTS + (reservations ? '/child-granted.png' : '/child-default.png'),
          scale: 'css',
          animations: 'disabled',
        })
      }
      await topic('inventory').click()
      await expect(turns.first().locator('[data-guide-link]')).toHaveAttribute('href', '/inventory')
      if (reservations) {
        await open.click()
        await topic('reservations').click()
        await expect(turns.nth(1).locator('[data-guide-link]')).toHaveAttribute('href', '/inventory?tab=reserved')
      }
      const reply = await ask('预留库存在哪里看？')
      if (reservations) {
        await expect(reply.locator('[data-guide-link]')).toHaveAttribute('href', '/inventory?tab=reserved')
      } else {
        await expect(reply.locator('[data-guide-link]')).toHaveCount(0)
        await expect(reply.locator('[data-answer]')).toContainText('单独授权')
      }
      const ordinary = await ask('非预留库存在哪看？')
      await expect(ordinary.locator('[data-guide-link]')).toHaveAttribute('href', '/inventory')
      expect(await page.evaluate(() => Reflect.get(window, 'guideCalls'))).toBe(0)
    },
  )
}

test('chat-only administrator cannot reach restricted features through directory or question', async ({
  page,
  baseURL,
}) => {
  const { topic, ask } = await openGuide(page, baseURL, 'chat-only')
  await expect(topic('settings')).toBeVisible()
  for (const hidden of ['permissions', 'staff', 'testCustomers', 'accounts', 'inventory', 'reservations', 'catalog']) {
    await expect(topic(hidden)).toHaveCount(0)
  }
  await topic('settings').click()
  const reply = await ask('员工权限在哪里设置？')
  await expect(reply.locator('a[href="/settings/permissions"]')).toHaveCount(0)
  expect(await page.evaluate(() => Reflect.get(window, 'guideCalls'))).toBe(0)
})

test('super administrator can open staff permissions from the guide', async ({ page, baseURL }) => {
  const { topic, turns } = await openGuide(page, baseURL, 'super')
  await topic('permissions').click()
  const link = turns.first().locator('[data-guide-link]')
  await expect(link).toHaveAttribute('href', '/settings/permissions')
  expect(await page.evaluate(() => Reflect.get(window, 'guideCalls'))).toBe(0)
  await link.click()
  await expect(page).toHaveURL(/\/settings\/permissions$/)
})
