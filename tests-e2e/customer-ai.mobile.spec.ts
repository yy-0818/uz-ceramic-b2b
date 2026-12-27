import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
test('customer assistant uses the regular cart and switches to human chat', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body =
    uiSupabaseModule.replace(
      'invoke: async (name, { body }) => {',
      `invoke: async (name, { body }) => {
 if (name==='tileport-ai-chat'){
 const msg=[{type:'delta',delta:'浅灰砖有货'},{type:'done',accessVerified:true,mode:'ai',complete:true,language:'zh',cards:[{model:'A12P100',productId:'sku-1',rate:1.44,quantity:10,orderable:true,grade:1,shade:'D3',boxes:100,area:144}],choices:[]}]
 return {data:new Response(msg.map(x=>'data: '+JSON.stringify(x)+'\\n\\n').join('')),error:null}
 }`,
    ) + " ;admin.role='customer';admin.is_super_admin=false"
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/chat')
  await page.getByText('AI 智能客服', { exact: true }).click()
  const input = page.locator('form input').last()
  await input.fill('我的账户余额')
  await input.press('Enter')
  await expect(page.getByText(/AI 客服无权/)).toBeVisible()
  await input.fill('客厅浅灰砖')
  await input.press('Enter')
  await page.getByText('加入购物车', { exact: true }).click()
  await expect(page.getByRole('link', { name: /购物车内 10/ })).toHaveAttribute('href', '/checkout')
  await expect(page.getByText('确认生成测试订单')).toHaveCount(0)
  await page.getByText('转人工', { exact: true }).click()
  await expect(page.getByText('智能选砖', { exact: false })).toHaveCount(0)
})
