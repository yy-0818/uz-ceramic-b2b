import { startPull } from './support/pagePull'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
for (const [lang, width] of [
  ['zh', 1440],
  ['zh', 400],
  ['ru', 320],
  ['uz', 360],
  ['en', 390],
] as const) {
  test('account usage ' + lang + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 })
    await page.addInitScript(
      (l) => localStorage.setItem('app:theme', l === 'ru' || l === 'en' ? 'dark' : 'light'),
      lang,
    )
    await page.addInitScript((l) => localStorage.setItem('app:locale', l), lang)
    const body = uiSupabaseModule.replace(
      'rpc: async (name, args) => {',
      `rpc: async(name,args)=>{
 if(name==='usage_analysis'){
 const rows=Array.from({length:args.after_key?2:args.section==='overview'?5:args.section==='interest'?6:args.take+1},(_,i)=>({
 k:'e'+(args.after_key?100+i:i),uid:'user',at:new Date(Date.now()-i*60000).toISOString(),kind:args.section==='devices'?'history':args.section==='business'?'submitted':['view','view','inventory','catalog','orders','finance'][i%6],visit:'v',subject:args.section==='interest'||i%6<2?'A60F10'+i:'',category:'600×600',device:'iPhone · Safari',views:24-i,lookups:7,favorites:1,carts:2,ordered:i%2
 }))
 const days=Object.fromEntries([4,18,15,32,27,49,12].map((v,i)=>[new Date(Date.parse(args.until_day)-(6-i)*86400000).toISOString().slice(0,10),v]))
 return {data:{rows,conversion:{viewed:32,converted:3},stats:{days,modules:{catalog:68,inventory:42,finance:24,orders:15,prices:8},ordered:3,sessions:12,models:32},sensitive:true}}
 }
 if(name==='account_usage' && args.mode==='history')window.historyReads=(window.historyReads||0)+1
 if(name==='account_usage')return {data:args.mode==='history'?[{uid:'user',started:now,device:'iPhone'}]:[{id:'user',account_id:parent.id,email:'long-address-for-mobile-check@example.org',devices:1,seen:new Date().toISOString(),orders:3,logins:12,days:{0:12,1:49,2:27,3:32,4:15,5:18,6:4},device:'iPhone',page:'inventory',recent:['inventory','catalog','orders'].map((page,i)=>({at:new Date(Date.now()-i*60000).toISOString(),page}))},{id:'child',account_id:sub.id,email:'child@example.org',days:{}}]}
 `,
    )
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body }),
    )
    await page.goto('/admin/accounts')
    const tabs = page.locator('.accounts-main > nav').first().locator('button')
    await tabs.nth(1).click()
    const group = page.locator('.groupRow').first()
    await expect(group).toContainText('50%')
    const toggle = page.locator('.usage-filter')
    const filters = page.locator('.filters [role=combobox]')
    if (width < 768) {
      await expect(filters.first()).toBeHidden()
      await toggle.click()
    }
    await expect(filters).toHaveCount(3)
    for (const trigger of await filters.all()) {
      await trigger.click()
      const menu = page.getByRole('listbox')
      await expect(menu).toBeVisible()
      await expect(menu).toBeInViewport({ ratio: 0.98 })
      await page.keyboard.press('Escape')
      await expect(menu).toBeHidden()
    }
    if (width < 768) {
      await toggle.click()
      await expect(filters.first()).toBeHidden()
    }
    await group.click()
    await expect(page.getByText('child@example.org')).toBeVisible()
    await page.locator('.preview').first().click()
    await expect(page.getByRole('dialog')).toContainText('iPhone')
    await expect(page.locator('body')).not.toContainText('__MISSING.')
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll('.usage,.dialog-body,html')].every((e) => e.scrollWidth <= e.clientWidth + 1),
      ),
    ).toBeTruthy()
    if (process.env.ACCOUNT_SHOTS)
      await page.screenshot({
        path: process.env.ACCOUNT_SHOTS + '/analysis-preview-' + width + '.png',
        scale: 'css',
        animations: 'disabled',
      })
    await page.keyboard.press('Escape')
    await page.getByText('long-address-for-mobile-check@example.org').click()
    const panel = page.locator('.analysis')
    const shot = async (name: string) => {
      await expect(panel.locator('.entry').last()).toBeVisible()
      await expect(panel).not.toContainText('__MISSING.')
      expect(
        await panel.evaluate(
          (e) => e.scrollWidth <= e.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy()
      if (process.env.ACCOUNT_SHOTS)
        await page.screenshot({
          scale: 'css',
          path: process.env.ACCOUNT_SHOTS + '/analysis-' + name + '-' + width + '.png',
          animations: 'disabled',
        })
    }
    await shot('overview')
    await panel.locator('input[type=checkbox]').first().check()
    await expect(panel.locator('.entry').last()).toBeVisible()
    await panel.locator('input[type=checkbox]').first().uncheck()
    await expect(panel.locator('.entry').last()).toBeVisible()
    await panel.locator('.bar').last().click()
    await expect(panel.locator('.entry button[aria-expanded]').first()).toBeVisible()
    await panel.locator('.entry button[aria-expanded]').first().click()
    await shot('activity')
    if (width < 768) {
      await panel.locator('button[aria-pressed]').last().click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await panel.locator('footer button').first().scrollIntoViewIfNeeded()
      await expect(panel.locator('footer button')).toHaveCount(1)
      await panel.locator('footer button').last().click()
    }
    if (width === 1440) {
      const download = page.waitForEvent('download')
      await panel.locator('button[title]').first().click()
      expect((await download).suggestedFilename()).toContain('.xlsx')
    }
    if (width > 768) {
      await panel.locator('footer button').last().click()
      await expect(panel.locator('footer')).toContainText('2')
    }
    for (const [i, name] of ['interest', 'devices', 'business'].entries()) {
      await panel
        .locator('nav button')
        .nth(i + 2)
        .click()
      await shot(name)
    }
    await panel.locator('[role=combobox]').first().click()
    await page.getByRole('option').last().click()
    await expect(page).toHaveURL(/activity=child/)
    await panel.locator('header button').first().click()
    await expect(page.getByText('child@example.org')).toBeVisible()
    await tabs.nth(2).click()
    const log = page.locator('button.log-line').first()
    await expect(log).toContainText('iPhone')
    if (width === 400) {
      const reads = () => page.evaluate(() => Reflect.get(window, 'historyReads'))
      const first = await reads()
      const tray = await startPull(page, log)
      await expect(tray).toHaveAttribute('data-state', 'done')
      expect(await reads()).toBe(first + 1)
      await expect(log).toContainText('iPhone')
    }
    await log.click()
    await expect(panel).toContainText('iPhone')
    await panel.locator('header button').first().click()
    await expect(log).toBeVisible()
  })
}

test('account directory fits the viewport and distinguishes checked, expanded and filtered groups', async ({
  page,
  isMobile,
  baseURL,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  const width = isMobile ? 390 : 1440
  await page.setViewportSize({ width, height: isMobile ? 844 : 800 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts.*/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body:
        uiSupabaseModule +
        `for(let i=1;i<30;i++){
 const id='extra-'+i
 records.accounts.push({...parent,id,account_name:'门店 '+String(i).padStart(2,'0')})
 for(let j=0;j<i%5+1;j++)records.accounts.push({...sub,id:id+'-'+j,parent_id:id,account_name:'展厅 '+j})
 }`,
    }),
  )
  await page.goto('/admin/accounts')
  const root = page.locator('.accounts-admin-page')
  const list = root.locator('.accounts-list')
  const row = list.locator('.account-row').first()
  await expect(row).toBeVisible()
  const shot = async (name: string) => {
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.documentElement.scrollHeight <= innerHeight + 1,
        ),
      )
      .toBeTruthy()
    if (process.env.ACCOUNT_SHOTS)
      await page.screenshot({
        path: process.env.ACCOUNT_SHOTS + '/' + name + '-' + width + '.png',
        animations: 'disabled',
        scale: 'css',
      })
  }
  await shot('directory')
  await row.getByRole('checkbox').check()
  await row.locator('.account-toggle').click()
  await expect(row).toHaveClass(/row-open/)
  await expect(row).toHaveClass(/row-selected/)
  await expect(list.locator('.account-children')).toBeVisible()
  await shot('expanded')
  await row.getByRole('checkbox').uncheck()
  if (!isMobile) {
    await list.evaluate((el) => (el.scrollTop = el.scrollHeight))
    await root.locator('.page-number').nth(1).click()
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(0)
  }
  const category = root.locator('button.category-item').nth(2)
  await category.click()
  await expect(category).toHaveAttribute('aria-current', 'page')
  await expect(list.locator('.account-row')).toHaveCount(1)
  await shot('filtered')
})
