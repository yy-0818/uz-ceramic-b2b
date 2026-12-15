import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
test('price picker searches long names and reuses prices until explicit refresh', async ({
  page,
  baseURL,
  isMobile,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'Local only')
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  if (isMobile) await page.setViewportSize({ width: 320, height: 740 })
  const mock = uiSupabaseModule.replace(
    'window.__directoryCalls =',
    `
 if(body.action==='prices'){
 window.priceReads=(window.priceReads||0)+1
 await new Promise(resolve=>setTimeout(resolve,400))
 return {error:null,data:{
 date:new Date(Date.now()+18000000).toISOString().slice(0,10),
 accounts:Array.from({length:90},(_,i)=>({id:String(i),category:'W客户',name:'W客户 门店 '+i+' 账务中心',level:2,sheets:[{id:1,no:'N'+i,grade:1,country:'UZ',from:'2026-01-01'}]})),
 prices:[{table:1,code:'12J',kind:'标准',value:14}]
 }}
 }
 window.__directoryCalls =`,
  )
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/prices')
  const input = page.getByRole('combobox', { name: '客户账户' })
  await expect(input).toBeVisible()
  await expect(input).toHaveValue(/门店 0/)
  await input.click()
  await expect(page.getByRole('listbox')).toBeVisible()
  const bounds = await page.getByRole('listbox').boundingBox()
  expect(bounds!.height).toBeGreaterThan(100)
  expect(bounds!.height).toBeLessThanOrEqual(325)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await input.fill('门店 87')
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('option').first().click()
  await expect(page.getByRole('combobox', { name: '价格表' })).toContainText('N87')
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await expect(input).toHaveValue(/门店 87/)
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'priceReads'))).toBe(2)
  await expect(page.getByRole('button', { name: '刷新', exact: true })).toBeEnabled()
  await page.evaluate(() => {
    history.pushState({}, '', '/notifications')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(input).toHaveCount(0)
  await page.goBack()
  await expect(input).toBeVisible()
  expect(await page.evaluate(() => Reflect.get(window, 'priceReads'))).toBe(2)
})
