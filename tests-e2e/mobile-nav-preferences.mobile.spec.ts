import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const defaults = ['/catalog', '/inventory', '/finance/balances', '/workspace']
const names = ['商品', '库存查询', '财务', '我的工作台']
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' })
test.beforeEach(async ({ page, baseURL }) => {
  const { origin, hostname } = new URL(baseURL!)
  test.skip(!['localhost', '127.0.0.1'].includes(hostname), 'Local mocks only')
  await page.route(
    (url) => url.origin !== origin,
    (route) => route.abort(),
  )
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
})

async function workspace(page: Page, role: 'customer' | 'fin_customer' | 'child' = 'customer') {
  const body =
    uiSupabaseModule +
    `\nadmin.is_super_admin=false;admin.role='${role === 'child' ? 'customer' : role}'` +
    (role === 'child'
      ? `;admin.account_id=sub.id;sub.can_view_balance=false
         const rpc=supabase.rpc
         supabase.rpc=(name,args)=>name==='child_inventory_access'
           ? Promise.resolve({data:{child:sub.id,parent:parent.id,inventory:false,reservations:false}})
           : rpc(name,args)`
      : '')
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/workspace')
  const links = page.locator('.mobile-nav a')
  const paths = () => links.evaluateAll((items) => items.map((a) => a.getAttribute('href')))
  const desk = page.locator('.desk')
  const edit = async () => {
    await desk.getByRole('button', { name: '编辑', exact: true }).tap()
    await desk.getByRole('button', { name: '底部导航', exact: true }).tap()
  }
  const panel = desk.locator('#desk-nav')
  const done = desk.getByRole('button', { name: '完成', exact: true })
  const labels = panel.getByRole('switch', { name: '显示图标文字' })
  return { links, paths, edit, panel, done, labels }
}

for (const role of ['customer', 'fin_customer'] as const) {
  test(role + ' has four icon-only tabs with accessible names', async ({ page }) => {
    const { links, paths } = await workspace(page, role)
    await expect.poll(paths).toEqual(defaults)
    await expect(links).toHaveText(['', '', '', ''])
    for (const [i, name] of names.entries()) {
      await expect(links.nth(i)).toHaveAccessibleName(name)
      await expect(links.nth(i).locator('svg')).toBeVisible()
    }
    await expect(links.last()).toHaveAttribute('aria-current', 'page')
  })
}

test('a restricted child cannot pin stock or finance, even from a saved list', async ({ page }) => {
  await page.addInitScript((paths) => localStorage.setItem('tileport:nav:admin-1', JSON.stringify(paths)), defaults)
  const { paths, edit, panel } = await workspace(page, 'child')
  await expect.poll(paths).toEqual(['/catalog', '/workspace'])
  await edit()
  await expect(panel.locator('[data-choice="/catalog"]')).toBeVisible()
  await expect(panel.locator('[data-choice="/inventory"], [data-choice="/finance/balances"]')).toHaveCount(0)
})

test('labels are drafted separately from legacy tab order, saved locally and reset to icon defaults', async ({
  page,
}) => {
  const legacy = ['/orders', '/catalog', '/chat']
  await page.addInitScript((tabs) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('tileport:nav:admin-1', JSON.stringify(tabs))
      sessionStorage.setItem('seeded', '1')
    }
  }, legacy)
  const { links, paths, edit, panel, done, labels } = await workspace(page)
  await expect.poll(paths).toEqual([...legacy, '/workspace'])
  await edit()
  await expect(labels).not.toBeChecked()
  await labels.tap()
  await page.locator('.edit-bar').getByRole('button', { name: '取消' }).tap()
  await page.getByRole('dialog').getByRole('button', { name: '放弃修改' }).tap()
  await expect(links).toHaveText(['', '', '', ''])
  await edit()
  await expect(labels).not.toBeChecked()
  await labels.tap()
  await done.tap()
  await page.reload()
  await expect.poll(paths).toEqual([...legacy, '/workspace'])
  await expect(links).toHaveText(['订单', '商品', '客服聊天', '我的工作台'])
  await edit()
  await expect(labels).toBeChecked()
  await panel.getByRole('button', { name: '系统默认' }).tap()
  await expect(labels).not.toBeChecked()
  await done.tap()
  await page.reload()
  await expect.poll(paths).toEqual(defaults)
  await expect(links).toHaveText(['', '', '', ''])
  expect(await page.evaluate(() => sessionStorage.getItem('mock-layout'))).toBeNull()
})

test('four editable slots plus the fixed workspace fit narrow phones', async ({ page }) => {
  const { links, edit, panel, labels, done, paths } = await workspace(page)
  await edit()
  await expect(panel.locator('[data-slot]')).toHaveCount(4)
  await expect(panel.locator('[data-choice="/workspace"]')).toHaveCount(0)
  await panel.locator('[data-choice="/orders"]').tap()
  await expect(panel.locator('[data-slot="3"]')).toContainText('订单')
  await panel.locator('[data-choice="/chat"]').tap()
  await panel.locator('[data-slot="3"]').tap()
  await labels.tap()
  await done.tap()
  await page.reload()
  await expect.poll(paths).toEqual([...defaults.slice(0, 3), '/chat', '/workspace'])
  await expect(links).toHaveText([...names.slice(0, 3), '客服聊天', '我的工作台'])
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 740 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    for (const link of await links.all()) {
      await expect(link).toBeInViewport({ ratio: 1 })
      const box = (await link.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    }
  }
})
