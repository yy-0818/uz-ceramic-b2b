import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
for (const allowed of [true, false]) {
  test('isolated assistant access ' + allowed, async ({ page, baseURL }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    await page.addInitScript(() => {
      localStorage.setItem('app:locale', 'zh')
      Reflect.set(window, '__testCustomer', true)
    })
    const mock = uiSupabaseModule
      .replace(
        "if (name === 'test_stock_catalog')",
        `if(name==='tp_ai_access')return {data:{allowed:${allowed},waiting:args.action_==='handoff'},error:null}
 if (name === 'test_stock_catalog')`,
      )
      .replace(
        'invoke: async (name, { body }) => {',
        `invoke: async (name, { body }) => {
          if(name==='tileport-ai-chat'){
            if(!body.stream) throw Error('missing stream')
            return {data:new Response(new ReadableStream({start(c){
             function emit(event){c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(event)+'\\n\\n'))}
             emit({type:'delta',delta:'我帮你查一下'})
             const finish=()=>{emit({type:'delta',delta:'这款砖的库存。'});emit({type:'done',mode:'ai',filter:{intent:'stock'}});c.close()}
             if(body.question.includes('600×1200'))window.addEventListener('finish-answer',finish,{once:true})
             else finish()
            }}),{headers:{'Content-Type':'text/event-stream'}}),error:null}
          }`,
      )
    await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body: mock }),
    )
    await page.goto('/catalog')
    await expect(page.locator('.catalog-tools')).toBeVisible({ timeout: 12000 })
    const button = page.locator('.chat-fab')
    if (!allowed) {
      await expect(button).toHaveCount(0)
      return
    }
    await button.click()
    const panel = page.locator('#global-chat-panel')
    await panel.locator('input').fill('600×1200 一等品 20㎡')
    await panel.getByText('发送', { exact: true }).click()
    const input = panel.locator('input')
    await expect(input).toHaveValue('')
    await expect(input).toBeEnabled()
    await expect(panel.locator('[data-turn]').first()).toContainText('我帮你查一下')
    await input.fill('demo 0601呢')
    await input.press('Enter')
    await expect(panel.locator('[data-turn]')).toHaveCount(2)
    await expect(input).toHaveValue('')
    await input.fill('下一条草稿')
    await page.evaluate(() => window.dispatchEvent(new Event('finish-answer')))
    await expect(panel.getByText(/需要 14 箱/).first()).toBeVisible()
    await expect(panel.locator('[data-turn]').last()).toContainText('还剩 32 箱')
    await expect(input).toHaveValue('下一条草稿')
    await expect(panel.getByText(/GPT-6 Luna/).first()).toBeVisible()
    for (const [q, text] of [
      ['20平够吗', '铺 20㎡ 要拿 14 箱'],
      ['你知道什么', '我能查你看得到的砖'],
    ]) {
      await panel.locator('input').fill(q)
      await panel.getByText('发送', { exact: true }).click()
      await expect(panel.locator('[data-turn]').last()).toContainText(text)
    }
    await panel.getByText('价格', { exact: true }).click()
    await expect(panel.getByText('测试账号未开放真实报价。')).toBeVisible()
    await panel.getByText('转人工').click()
    await expect(panel.getByText(/自动回复已暂停/)).toBeVisible()
  })
}
