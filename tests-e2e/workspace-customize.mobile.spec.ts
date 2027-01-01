import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const portrait = { width: 390, height: 844 }
const landscape = { width: 844, height: 390 }
const desktop = { width: 1440, height: 960 }

test.use({ serviceWorkers: 'block' })
test.beforeEach(async ({ page, baseURL }) => {
  const url = new URL(baseURL!)
  test.skip(!['localhost', '127.0.0.1'].includes(url.hostname), 'Local mocks only')
  await page.route(
    (request) => request.origin !== url.origin,
    (route) => route.abort(),
  )
})

const editText = { zh: '编辑', en: 'Edit', ru: 'Изменить', uz: 'Tahrirlash' }
async function openDesk(page: Page, role: 'customer' | 'admin' = 'customer', locale: keyof typeof editText = 'zh') {
  await page.addInitScript((lang) => localStorage.setItem('app:locale', lang), locale)
  const profile =
    role === 'customer'
      ? uiSupabaseModule.replace(
          "role: 'admin', is_super_admin: !window.__ordinaryAdmin",
          "role: 'customer', is_super_admin: false",
        )
      : uiSupabaseModule
  // Count attempted writes as well as successful ones. The mock persists its row across reloads.
  const body = profile.replace(
    "if(name==='save_workspace'){",
    `if(name==='save_workspace'){
      sessionStorage.setItem('workspace-writes', String(Number(sessionStorage.getItem('workspace-writes')) + 1))`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.setViewportSize(portrait)
  await page.goto('/workspace')
  const desk = page.locator('.desk')
  const edit = desk.getByRole('button', { name: editText[locale], exact: true })
  const tab = (key: string) => desk.locator(`[data-editor="${key}"]`)
  const done = desk.locator('.edit-bar').getByRole('button', { name: '完成', exact: true })
  const cancel = desk.locator('.edit-bar').getByRole('button', { name: '取消', exact: true })
  const prices = desk.locator('#desk-pins').getByRole('button', { name: '价格表', exact: true })
  const compact = desk.locator('#desk-blocks').getByRole('checkbox', { name: '紧凑模式' })
  const home = desk.locator('#desk-home').getByRole('button', { name: '我的工作台', exact: true })
  await expect(edit).toBeEnabled()
  if (role === 'customer') {
    await expect(desk.locator('section.tasks')).toBeVisible()
    await expect(desk.locator('.pins a').first()).toHaveAttribute('href', '/catalog')
    await expect(desk.locator('a[href^="/admin/"]')).toHaveCount(0)
  }
  return { desk, edit, done, cancel, tab, prices, compact, home }
}

const preferences = (page: Page) =>
  page.evaluate(() => ({
    writes: Number(sessionStorage.getItem('workspace-writes')),
    row: JSON.parse(sessionStorage.getItem('mock-layout') ?? 'null'),
    home: localStorage.getItem('tileport:home:admin-1'),
  }))
const untouched = { writes: 0, row: null, home: null }

test('customer edits survive rotation and save only the original device layout', async ({ page }) => {
  const { desk, edit, done, tab, prices, compact, home } = await openDesk(page)
  await edit.click()
  await prices.click()
  await tab('blocks').click()
  await compact.check()
  const count = desk.locator('[data-block-id=recent]').getByRole('combobox')
  await count.click()
  await page.getByRole('option', { name: '10 条' }).click()
  await tab('home').click()
  await home.click()
  for (const size of [landscape, portrait]) {
    await page.setViewportSize(size)
    await expect(home).toHaveAttribute('aria-pressed', 'true')
    await expect(done).toBeVisible()
    await expect(tab('nav')).toBeVisible()
    expect(await preferences(page)).toEqual(untouched)
  }
  await tab('pins').click()
  await expect(prices).toHaveAttribute('aria-pressed', 'true')
  await tab('blocks').click()
  await expect(compact).toBeChecked()
  await expect(count).toContainText('10 条')
  expect(await preferences(page)).toEqual(untouched)
  await page.setViewportSize(landscape)
  await expect(tab('nav')).toBeVisible()
  await done.click()
  await expect(edit).toBeEnabled()
  const saved = await preferences(page)
  expect(saved).toMatchObject({
    writes: 1,
    row: { pins: expect.arrayContaining(['/prices']), mobile_layout: { compact: true, count: 10 } },
    home: '/workspace',
  })
  expect(saved.row.desktop_layout).toBeUndefined()

  await page.setViewportSize(portrait)
  await page.reload()
  await expect(edit).toBeEnabled()
  await expect(desk).toHaveClass(/\bdense\b/)
  await page.setViewportSize(desktop)
  await expect(desk).not.toHaveClass(/\bdense\b/)
  await edit.click()
  await expect(prices).toHaveAttribute('aria-pressed', 'true')
  await expect(tab('nav')).toHaveCount(0)
  await tab('home').click()
  await expect(home).toHaveAttribute('aria-pressed', 'true')
  await tab('blocks').click()
  await expect(compact).not.toBeChecked()
  await desk.locator('#desk-blocks').getByRole('button', { name: '隐藏最近订单' }).click()
  await page.setViewportSize(portrait)
  await expect(tab('nav')).toHaveCount(0)
  await done.click()
  await expect(edit).toBeEnabled()
  await page.setViewportSize(desktop)
  await page.reload()
  await expect(edit).toBeEnabled()
  await expect(desk.locator('section.recent')).toHaveCount(0)
  await page.setViewportSize(portrait)
  await expect(desk).toHaveClass(/\bdense\b/)
  await expect(desk.locator('section.recent')).toBeVisible()
  expect(await preferences(page)).toMatchObject({
    writes: 2,
    row: { mobile_layout: { compact: true }, desktop_layout: { compact: false } },
  })
})

test('leaving from the sidebar keeps the draft until discard and skips confirmation when unchanged', async ({
  page,
}) => {
  const { edit, prices } = await openDesk(page)
  await page.setViewportSize(desktop)
  const catalog = page.locator('aside a[href="/catalog"]').first()
  await edit.click()
  await prices.click()
  await catalog.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  await expect(prices).toHaveAttribute('aria-pressed', 'true')
  await catalog.click()
  await dialog.getByRole('button', { name: '放弃修改' }).click()
  await expect(page).toHaveURL(/\/catalog$/)
  await page.goBack()
  await edit.click()
  await expect(prices).toHaveAttribute('aria-pressed', 'false')
  await catalog.click()
  await expect(page).toHaveURL(/\/catalog$/)
  expect(await preferences(page)).toEqual(untouched)
})

test('customer can resume an accidental cancel or discard all panels without saving', async ({ page }) => {
  const { edit, cancel, prices, tab, home } = await openDesk(page)
  await edit.click()
  await prices.click()
  await tab('home').click()
  await home.click()
  await cancel.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  await expect(home).toHaveAttribute('aria-pressed', 'true')
  await tab('pins').click()
  await expect(prices).toHaveAttribute('aria-pressed', 'true')
  expect(await preferences(page)).toEqual(untouched)
  await cancel.click()
  await dialog.getByRole('button', { name: '放弃修改' }).click()
  await edit.click()
  await expect(prices).toHaveAttribute('aria-pressed', 'false')
  await tab('home').click()
  await expect(home).toHaveAttribute('aria-pressed', 'false')
  expect(await preferences(page)).toEqual(untouched)
})

test('live staff permission and role changes clear the editor without saving a stale draft', async ({ page }) => {
  const { desk, edit, prices, tab, compact } = await openDesk(page, 'admin')
  await edit.click()
  await prices.click()
  await tab('blocks').click()
  await compact.check()
  await page.evaluate(() =>
    Reflect.get(window, '__accessChange')({ is_super_admin: false, staff_permissions: ['catalog', 'inventory'] }),
  )
  await expect(edit).toBeEnabled()
  await expect(desk.locator('.edit-bar, section.tasks, section.recent')).toHaveCount(0)
  await edit.click()
  await expect(prices).toHaveCount(0)
  await tab('blocks').click()
  await expect(compact).not.toBeChecked()
  await compact.check()
  await page.evaluate(() => Reflect.get(window, '__accessChange')({ role: 'guest', staff_permissions: ['catalog'] }))
  await expect(page).toHaveURL(/\/catalog$/)
  await expect(desk).toHaveCount(0)
  expect(await preferences(page)).toEqual(untouched)
})

async function capture(page: Page, view: string) {
  if (process.env.DESK_SHOTS)
    await page.screenshot({
      path: process.env.DESK_SHOTS + '/customize-' + view + '.png',
      scale: 'css',
      animations: 'disabled',
    })
}

for (const locale of ['zh', 'en', 'ru', 'uz'] as const) {
  test('all editor panels fit a 320px phone in ' + locale, async ({ page }) => {
    const { desk, edit, tab } = await openDesk(page, 'customer', locale)
    await page.setViewportSize({ width: 320, height: 740 })
    await edit.click()
    for (const key of ['pins', 'nav', 'blocks', 'home']) {
      await tab(key).click()
      const panel = desk.locator('#desk-' + key)
      await expect(panel).toBeVisible()
      if (key === 'pins') await panel.locator('[data-choice="/prices"]').click()
      if (key === 'blocks') {
        await panel.locator('[data-preset=orders]').click()
        await capture(page, 'narrow-' + locale)
      }
      const fits = () =>
        desk.evaluate((el) => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth)
      await expect.poll(fits, key).toBe(true)
      if (key === 'blocks') {
        await panel.locator('[data-preset=custom]').click()
        await expect.poll(fits, 'custom').toBe(true)
      }
    }
    expect(await preferences(page)).toEqual(untouched)
  })
}

test('a customer replaces the middle tab in place and promotes a fifth pin without losing a shortcut', async ({
  page,
}) => {
  const { desk, edit, done, tab, prices } = await openDesk(page)
  const bar = page.locator('.mobile-nav')
  const paths = () => bar.locator('a').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('href')))
  expect(await paths()).toEqual(['/catalog', '/inventory', '/finance/balances', '/workspace'])
  await edit.click()
  await expect(bar).toBeHidden()
  await expect(desk.locator('#desk-pins [data-choice="/chat"]')).toContainText('客服聊天')
  await prices.click()
  const overflow = desk.locator('[data-promote="/prices"]')
  await expect(overflow).toBeVisible()
  await capture(page, 'fifth')
  await overflow.click()
  await desk.locator('[data-slot="1"]').click()
  await expect(desk.locator('[data-slot="1"]')).toContainText('价格表')
  await expect(desk.locator('[data-promote="/orders"]')).toBeVisible()
  await tab('nav').click()
  const middle = desk.locator('#desk-nav [data-slot="1"]')
  const orders = desk.locator('#desk-nav [data-choice="/orders"]')
  await expect(orders).toBeEnabled()
  await middle.click()
  await orders.click()
  await expect(middle).toContainText('订单')
  await expect(desk.locator('#desk-nav [data-slot="2"]')).toContainText('财务')
  await capture(page, 'replaced')
  await tab('home').click()
  await expect(desk.locator('#desk-home button').first()).toContainText(/系统默认.*商品/s)
  await capture(page, 'start')
  await expect.poll(() => preferences(page)).toEqual(untouched)
  await done.click()
  await expect(edit).toBeEnabled()
  await page.reload()
  await expect(edit).toBeEnabled()
  expect(await paths()).toEqual(['/catalog', '/orders', '/finance/balances', '/workspace'])
  await expect(desk.locator('.pins a').nth(1)).toHaveAttribute('href', '/prices')
  await desk.getByRole('button', { name: /展开其余/ }).click()
  await expect(desk.locator('.pins a').last()).toHaveAttribute('href', '/orders')
})

test('mobile presets show the leading modules, allow undo and respect hidden order settings', async ({ page }) => {
  const { desk, edit, tab, done } = await openDesk(page)
  await edit.click()
  await tab('blocks').click()
  const panel = desk.locator('#desk-blocks')
  const top = () => panel.locator('[data-block-id]').first()
  await panel.locator('[data-preset=buy]').click()
  await expect(panel.locator('[data-layout-preview]')).toContainText(/常用入口.*库存与价格.*采购进度/s)
  await capture(page, 'purchase')
  await tab('pins').click()
  await tab('blocks').click()
  await expect(panel.locator('[data-preset=buy]')).toHaveAttribute('aria-pressed', 'true')
  await panel.locator('[data-preset=orders]').click()
  await expect(top()).toHaveAttribute('data-block-id', 'tasks')
  await expect(top()).toContainText('待我审批')
  await panel.locator('[data-layout-undo]').click()
  await expect(top()).toHaveAttribute('data-block-id', 'pins')
  await panel.locator('[data-preset=custom]').click()
  await expect(panel.getByRole('button', { name: '上移最近订单' })).toBeVisible()
  await panel.getByRole('button', { name: '隐藏最近订单' }).click()
  await expect(panel.getByRole('combobox', { name: '最近订单' })).toHaveCount(0)
  await panel.locator('[data-preset=orders]').click()
  await expect(panel.getByRole('combobox', { name: '最近订单' })).toBeVisible()
  await done.click()
  await page.reload()
  await expect(desk.locator('.desk-column > section').first()).toHaveClass(/tasks/)
  await expect(desk.locator('.desk-column > section').nth(1)).toHaveClass(/progress/)
  await expect(desk.locator('.desk-column > section').nth(2)).toHaveClass(/recent/)
  await edit.click()
  await tab('blocks').click()
  await expect(panel.locator('[data-preset=orders]')).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.locator('[data-layout-undo]')).toHaveCount(0)
})

test('desktop moves within the correct column on the first click and previews responsive widths', async ({ page }) => {
  const { desk, edit, tab, done } = await openDesk(page)
  await page.setViewportSize(desktop)
  await edit.click()
  await tab('blocks').click()
  const preview = desk.locator('[data-preview-split]')
  const split = (n: number) => desk.locator('[data-split="' + n + '"]')
  const first = preview.locator('[data-preview-column=main] [data-preview-block]').first()
  await expect(preview).toHaveAttribute('data-preview-split', '2')
  await expect(split(2)).toBeVisible()
  await capture(page, 'desktop')
  await desk.getByRole('button', { name: '上移采购进度', exact: true }).click()
  await expect(first).toHaveAttribute('data-preview-block', 'progress')
  await desk.locator('[data-block-id=recent] [data-move-to=side]').click()
  await expect(preview.locator('[data-preview-column=side] [data-preview-block=recent]')).toBeVisible()
  await preview.locator('[data-preview-block=recent] button').click()
  await expect(desk.getByRole('button', { name: '展开最近订单', exact: true })).toBeVisible()
  await split(1).click()
  await expect(preview).toHaveAttribute('data-preview-split', '1')
  await expect(desk.locator('[data-column=single]')).toBeVisible()
  await split(3).click()
  await expect(preview).toHaveAttribute('data-preview-split', '3')
  await split(2).click()
  await page.setViewportSize({ width: 1100, height: 800 })
  await expect(preview).toHaveAttribute('data-preview-split', '3')
  await capture(page, 'laptop')
  await page.setViewportSize({ width: 900, height: 800 })
  await expect(preview).toHaveAttribute('data-preview-split', '1')
  await expect(split(2)).toHaveAttribute('aria-pressed', 'true')
  await done.click()
  await expect(desk.locator('.desk-column')).toHaveCount(1)
  await page.setViewportSize(desktop)
  await expect(desk.locator('.desk-column')).toHaveCount(2)
  await expect(desk.locator('.desk-column').last().locator('.recent .heading')).toHaveAttribute(
    'aria-expanded',
    'false',
  )
})

test('desktop preview supports dragging between columns', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Desktop mouse drag')
  const { desk, edit, tab } = await openDesk(page)
  await page.setViewportSize(desktop)
  await edit.click()
  await tab('blocks').click()
  const card = desk.locator('[data-preview-block=recent]')
  const side = desk.locator('[data-preview-block=pins]')
  await card.dragTo(side)
  await expect(desk.locator('[data-column=side] [data-block-id=recent]')).toBeVisible()
  await expect(desk.locator('[data-preview-column=side] [data-preview-block]').first()).toHaveAttribute(
    'data-preview-block',
    'recent',
  )
  await desk.locator('[data-block-id=recent]').dragTo(desk.locator('[data-block-id=tasks]'))
  await expect(desk.locator('[data-preview-column=main] [data-preview-block]').first()).toHaveAttribute(
    'data-preview-block',
    'recent',
  )
})
