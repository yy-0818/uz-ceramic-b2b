import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

for (const staff of [false, true]) {
  test(`chat shows the peer and merges push events for ${staff ? 'staff' : 'customer'}`, async ({ page, baseURL }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
    const body =
      uiSupabaseModule
        .replace(
          "if (topic === 'account-directory-revision')",
          `
 if (_filter.table==='chat_messages' && _filter.event==='INSERT') window.addEventListener('mock-message', e=>callback({new:e.detail}))
 if (topic === 'account-directory-revision')`,
        )
        .replace(
          "if (name === 'set_staff_role')",
          `
 if(name==='rpc_chat_peer_names')return {data:[{conversation_id:'thread-1',peer_name:'Operator A'}],error:null}
 if(name==='rpc_chat_admin_list_conversations')return {data:records.chat_conversations,error:null}
 if(name==='set_staff_role')`,
        ) +
      `
 ${staff ? '' : "admin.role='customer';admin.is_super_admin=false"}
 records.chat_conversations=[{id:'thread-1',account_id:parent.id,status:'open',account_name:'Buyer A',account:{account_name:'Buyer A'},assigned:null,assigned_to:'operator'}]
 window.addEventListener('mock-message',e=>{if(!records.chat_messages.some(m=>m.id===e.detail.id))records.chat_messages.unshift(e.detail)})
 window.addEventListener('mock-missed',()=>records.chat_messages.unshift({...records.chat_messages[0],id:'missed',body:'Caught up',created_at:new Date().toISOString()}))
 records.chat_messages=[{id:'initial',conversation_id:'thread-1',sender_id:'other',message_type:'text',message_kind:'text',created_at:now,body:'First message'}]
 `
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body }),
    )
    await page.goto('/chat')
    const name = staff ? 'Tashkent Ceramics' : 'Operator A'
    const peer = page.getByText(name, { exact: true }).first()
    await expect(peer).toBeVisible()
    await peer.click()
    await expect(page.getByText('First message', { exact: true }).last()).toBeVisible()
    await expect(page.locator('[data-chat-composer]')).toBeInViewport()
    await expect(page.locator('.chat-fab')).toHaveCount(0)
    const first = page.getByText('First message', { exact: true }).last()
    await first.evaluate((el) => el.setAttribute('data-original', 'yes'))
    await page.evaluate(() => {
      const detail = {
        id: 'next',
        conversation_id: 'thread-1',
        sender_id: 'other',
        message_type: 'text',
        message_kind: 'text',
        created_at: new Date().toISOString(),
        body: 'Second message',
      }
      for (let i = 0; i < 2; i++) window.dispatchEvent(new CustomEvent('mock-message', { detail }))
    })
    await expect(page.locator('[data-original=yes]')).toBeVisible()
    await expect(page.getByText('Second message', { exact: true }).filter({ visible: true })).toHaveCount(
      page.viewportSize()!.width < 768 ? 1 : 2,
    )
    await page.evaluate(() => {
      window.dispatchEvent(new Event('mock-missed'))
      window.dispatchEvent(new Event('online'))
    })
    await expect(page.getByText('Caught up', { exact: true }).last()).toBeVisible()
    await expect(page.locator('[data-original=yes]')).toBeVisible()
    const input = page.locator('[data-chat-composer]')
    await input.fill('草稿')
    await input.evaluate((el) =>
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })),
    )
    await expect(input).toHaveValue('草稿')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      page.viewportSize()!.width,
    )
    if (page.viewportSize()!.width < 768) {
      await page.getByRole('main').getByRole('button', { name: '返回', exact: true }).click()
      await expect(page.locator('[data-chat-composer]')).toHaveCount(0)
    }
    await page.goto('/settings')
    await page.locator('.chat-fab').click()
    await expect(page.locator('#global-chat-panel')).toContainText(name)
    await expect(page.locator('#global-chat-panel [data-chat-composer]')).toBeInViewport()
    if (page.viewportSize()!.width < 768)
      await expect(page.locator('#global-chat-panel [data-chat-composer]')).toHaveValue('草稿')
  })
}
