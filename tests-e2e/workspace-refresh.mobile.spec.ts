import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
import { dragWorkspace, pullWorkspace } from './support/workspacePull'
import { expectPullResult } from './support/pagePull'
import zh from '../src/locales/zh'

test('workspace pull waits for all panels, ignores duplicate gestures and recovers a failed exception count', async ({
  page,
  baseURL,
  browserName,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: 398, height: 896 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body = uiSupabaseModule
    .replace("full_name: 'Admin User'", "full_name: '袁凯'")
    .replace(
      'function from(table) {',
      `
      records.orders=[{id:'sample',order_no:'2026-12-20-001',status:'shipped',account_id:parent.id,account:{...parent,account_name:'贾汉'},created_at:'2026-12-20T12:00:00Z',items:[]}]
      function from(table) {
        if (table === 'orders') window.recentReads = (window.recentReads || 0) + 1
    `,
    )
    .replace(
      "if(name==='save_workspace')",
      `
      if (name === 'rpc_notifications_unread_count') return {data:0,error:null}
      if (name === 'workspace_queue') window.queueReads = (window.queueReads || 0) + 1
      if (name === 'workspace_exceptions') {
        window.exceptionReads = (window.exceptionReads || 0) + 1
        if (window.exceptionReads === 2) {
          await new Promise(resolve => { window.finishRead = resolve })
          return {error:{message:'offline'}}
        }
      }
      if(name==='save_workspace')`,
    )
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
  await page.goto('/workspace')
  const desk = page.locator('.desk')
  const tray = page.locator('main > .tile-pull')
  const exceptionCount = desk.locator('.exceptions strong')
  const reads = () =>
    page.evaluate(() => ['exceptionReads', 'queueReads', 'recentReads'].map((k) => Reflect.get(window, k)))
  await expect(exceptionCount).toHaveText('0')
  await expect(desk.locator('.queue strong')).toHaveText('0')
  await expect(desk.locator('.recent')).toContainText('2026-12-20-001')
  await expect(desk.locator('.message-list')).toBeVisible()
  await expect(desk.locator('.pins a')).toHaveCount(4)
  await expect(desk.locator('.tools a[href="/inventory"]')).toHaveCount(0)
  await expect(desk.getByRole('button', { name: /刷新/ })).toHaveCount(0)
  const before = await reads()
  await page.screenshot({ path: '/tmp/workspace-mobile.png', scale: 'css', animations: 'disabled' })
  await dragWorkspace(page, 45)
  expect(await reads()).toEqual(before)
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 147, y: 145 }] })
    for (const y of [167, 290])
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 147, y }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } else await dragWorkspace(page)
  await expect(tray).toHaveAttribute('data-state', 'refreshing')
  await dragWorkspace(page)
  await expect.poll(reads).toEqual(before.map((n) => n + 1))
  await expect(tray).toHaveCSS('height', '86px')
  const icon = tray.locator('[data-refresh-mark]')
  const activeBox = await icon.boundingBox()
  await expect(tray).toContainText(zh.desk.refreshSlow)
  expect(await icon.boundingBox()).toEqual(activeBox)
  expect(await reads()).toEqual(before.map((n) => n + 1))
  await page.screenshot({ path: '/tmp/workspace-pull.png', scale: 'css', animations: 'disabled' })
  await page.evaluate(() => Reflect.get(window, 'finishRead')())
  await expectPullResult(tray, 'failed', zh.desk.pullRefresh.failed)
  await expect(exceptionCount).toHaveText('—')
  await expect(desk.locator('.exceptions [role=alert]')).toBeVisible()
  await expect(tray).toHaveCSS('height', '0px')
  await pullWorkspace(page)
  await expect(exceptionCount).toHaveText('0')
  await expect(desk.locator('.exceptions [role=alert]')).toHaveCount(0)
  expect(await reads()).toEqual(before.map((n) => n + 2))
  await desk.getByRole('button', { name: /异常待办/ }).click()
  await expect(desk.getByRole('button', { name: /刷新/ })).toHaveCount(0)
  await desk.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(tray).toHaveCount(0)
})
