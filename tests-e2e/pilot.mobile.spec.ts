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
            if(!body.stream||!body.answer) throw Error('missing stream')
            return {data:new Response(new ReadableStream({start(c){
             function emit(event){c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(event)+'\\n\\n'))}
             const first=body.question.includes('600×1200')
             const text=first?'同一色号够用，':'这款还剩 32 箱。'
             emit({type:'delta',delta:text})
             const finish=()=>{
               emit({type:'delta',delta:first?'20 平需要 14 箱。':'你打算铺多大面积？'})
               emit({type:'done',complete:true,mode:'ai',language:'zh',cards:[],choices:[],context:{model:'A12P000'}})
               c.close()
             }
             if(body.question==='断流测试'){c.close();return}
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
    await expect(panel.getByText('找同色号', { exact: true })).toBeVisible()
    await panel.getByText('按面积算箱数', { exact: true }).click()
    const input = panel.locator('input')
    await expect(input).toHaveValue('')
    await expect(input).toBeEnabled()
    await expect(panel.locator('[data-turn]').first()).toContainText('同一色号够用，')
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
    await expect(panel.locator('[data-answer]').first()).toHaveText('同一色号够用，20 平需要 14 箱。')
    await input.fill('断流测试')
    await input.press('Enter')
    await expect(panel.locator('[data-turn]').last()).toContainText('本地匹配')
    await expect(panel.locator('[data-turn]').last()).not.toContainText('这款还剩 32 箱')
    await panel.getByText('转人工').click()
    await expect(panel.getByText(/自动回复已暂停/)).toBeVisible()
  })
}
