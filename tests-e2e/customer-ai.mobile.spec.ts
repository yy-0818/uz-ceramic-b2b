import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
import type { Page } from '@playwright/test'
async function openChat(page: Page, baseURL: string | undefined, profile: string) {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body =
    uiSupabaseModule.replace(
      'invoke: async (name, { body }) => {',
      `invoke: async (name, { body }) => {
 if (name==='tileport-ai-chat'){
 if(body.question==='限流')return {data:{mode:'limit'},error:null}
 const msg=[{type:'delta',delta:'浅灰砖有货'},{type:'done',accessVerified:true,mode:'ai',complete:true,language:'zh',cards:[{model:'A12P100',productId:'sku-1',rate:1.44,quantity:10,orderable:true,grade:1,shade:'D3',boxes:100,area:144}],choices:[]}]
 return {data:new Response(msg.map(x=>'data: '+JSON.stringify(x)+'\\n\\n').join('')),error:null}
 }`,
    ) +
    ' ;' +
    profile
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/chat')
}
test('customer assistant uses the regular cart and switches to human chat', async ({ page, baseURL }) => {
  await openChat(page, baseURL, "admin.role='customer';admin.is_super_admin=false")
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

for (const [name, profile, allowed] of [
  ['super administrator', 'admin.staff_permissions=[]', true],
  ['inventory administrator', "admin.is_super_admin=false;admin.staff_permissions=['chat','inventory']", true],
  ['catalog administrator', "admin.is_super_admin=false;admin.staff_permissions=['chat','catalog','checkout']", true],
  ['chat-only administrator', "admin.is_super_admin=false;admin.staff_permissions=['chat']", false],
  ['clerk', "admin.is_super_admin=false;admin.is_clerk=true;admin.staff_permissions=['chat','catalog']", false],
] as const) {
  test(name + ' assistant permissions', async ({ page, baseURL }) => {
    await openChat(page, baseURL, profile)
    const ai = page.getByText('AI 智能客服', { exact: true })
    if (!allowed) {
      await expect(page.locator('.chat-desk')).toBeVisible()
      await expect(ai).toHaveCount(0)
      return
    }
    await ai.click()
    const input = page.locator('form input').last()
    await input.fill('客厅浅灰砖')
    await input.press('Enter')
    await expect(page.locator('[data-turn] article')).toContainText('A12P100')
    await expect(page.locator('[data-turn] article input')).toHaveCount(0)
    await expect(page.getByText(/加入购物车|确认生成测试订单|核对并下单|加入清单|转人工/)).toHaveCount(0)
    await input.fill('我的账户余额')
    await input.press('Enter')
    await expect(page.getByText(/AI 客服无权/)).toBeVisible()
    await input.fill('能帮我确认客户A能买到B36E1907吗？')
    await input.press('Enter')
    await expect(page.getByText(/我只能查询当前管理员可见的库存/)).toBeVisible()
    await expect(page.locator('[data-turn]').last().locator('article')).toHaveCount(0)
    await input.fill('限流')
    await input.press('Enter')
    await expect(page.getByText(/每分钟最多 12 次.*24 小时最多 150 次/)).toBeVisible()
    await page.getByRole('button', { name: /^←/ }).click()
    await expect(page.locator('.chat-desk')).toBeVisible()
  })
}
