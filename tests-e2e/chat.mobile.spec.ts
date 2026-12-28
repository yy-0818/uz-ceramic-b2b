import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

async function checkKeyboard(page: Page) {
  const input = page.locator('[data-chat-composer]')
  if (page.viewportSize()!.width < 768) {
    await input.focus()
    await expect(input).toHaveCSS('font-size', '16px')
    const before = await input.boundingBox()
    await page.evaluate(() => {
      const viewport = window.visualViewport!
      Object.defineProperties(viewport, {
        height: { value: 400, configurable: true },
        offsetTop: { value: 35, configurable: true },
      })
      viewport.dispatchEvent(new Event('resize'))
    })
    await expect(page.locator('[data-chat-keyboard]')).toHaveCSS('height', '400px')
    await expect.poll(() => input.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(435)
    await page.evaluate(() => {
      const viewport = window.visualViewport!
      Reflect.deleteProperty(viewport, 'height')
      Reflect.deleteProperty(viewport, 'offsetTop')
      viewport.dispatchEvent(new Event('resize'))
    })
    await expect.poll(() => input.boundingBox()).toEqual(before)
  }
}

for (const staff of [false, true]) {
  test(`chat shows the peer and merges push events for ${staff ? 'staff' : 'customer'}`, async ({ page, baseURL }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
    const body =
      uiSupabaseModule
        .replace(
          "if (topic === 'account-directory-revision')",
          `
 if (_filter.table==='im_events') window.addEventListener('mock-message', e=>callback({new:{room:'s:parent-1'}}))
 if (topic === 'account-directory-revision')`,
        )
        .replace(
          "if (name === 'set_staff_role')",
          `
 if(name==='im_inbox')return {data:[{room:'s:parent-1',category:'support',title:admin.role==='admin'?parent.account_name:'',aliases:['thread-1'],preview:records.chat_messages[0].body,latest:records.chat_messages.length,unread:0}],error:null}
 if(name==='im_page_versions' && location.pathname==='/chat' && !window.threadReady)await new Promise(resolve=>window.addEventListener('release-thread',()=>{window.threadReady=true; resolve()},{once:true}))
 if(name==='im_page_versions')return {data:records.chat_messages.map((m,i)=>({...m,seq:records.chat_messages.length-i,images:[],reactions:{},sender:m.sender_id,author:'person@example.org',staff:admin.role!=='admin',history:m.id==='initial'?[{body:'Original text',edited_at:now}]:[]})),error:null}
 if(name==='set_staff_role')`,
        ) +
      `
 ${staff ? '' : "admin.role='customer';admin.is_super_admin=false"}
 records.orders=[{id:'order-1',account_id:parent.id,order_no:'20261217000002',status:'pending',parent_review:'approved'}]
 records.chat_conversations=[{id:'thread-1',account_id:parent.id,status:'open',account_name:'Buyer A',account:{account_name:'Buyer A'},assigned:null,assigned_to:'operator'}]
 window.addEventListener('mock-message',e=>{if(!records.chat_messages.some(m=>m.id===e.detail.id))records.chat_messages.unshift(e.detail)})
 window.addEventListener('mock-missed',()=>records.chat_messages.unshift({...records.chat_messages[0],id:'missed',body:'Caught up',created_at:new Date().toISOString()}))
 records.chat_messages=[{id:'initial',order_id:'order-1',order_no:'20261217000002',conversation_id:'thread-1',sender_id:'other',message_type:'text',message_kind:'text',created_at:now,body:'First message'}]
 `
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({ contentType: 'application/javascript', body }),
    )
    if (staff) await page.addInitScript(() => localStorage.setItem('app:theme', 'dark'))
    await page.goto('/chat')
    if (staff) await expect(page.locator('html')).toHaveClass(/dark/)
    const name = staff ? 'Tashkent Ceramics' : 'TilePort 客服团队'
    const peer = page.getByText(name, { exact: true }).filter({ visible: true }).first()
    await expect(peer).toBeVisible()
    await peer.click()
    await expect(page.locator('[role=log] .loading-placeholder').first()).toBeVisible()
    await page.evaluate(() => window.dispatchEvent(new Event('release-thread')))
    await expect(page.getByText('First message', { exact: true }).last()).toBeVisible()
    await expect(page.locator('[data-chat-composer]')).toBeInViewport()
    if (await page.locator('.mobile-nav').isVisible()) {
      const nav = (await page.locator('.mobile-nav').boundingBox())!
      const input = (await page.locator('[data-chat-composer]').boundingBox())!
      expect(input.y + input.height).toBeLessThan(nav.y)
    }
    if (staff) {
      await expect(page.locator('.chat-row').first()).toContainText(name)
      await expect(page.locator('.chat-row').first()).not.toContainText('person@example.org')
    }
    const context = page.getByRole('complementary', { name: '客户资料' })
    if (staff && page.viewportSize()!.width >= 1280) {
      await expect(context).toContainText('123456789')
      await expect(context.getByRole('link').first()).toHaveAttribute('href', '/orders/order-1')
    } else await expect(context).toHaveCount(0)
    const row = page.locator('.chat-row').first()
    await expect(row.getByRole('link')).toHaveAttribute('href', '/orders/order-1')
    await expect(row.getByRole('link')).toContainText('20261217000002')
    const bounds = await row.boundingBox()
    await row.getByRole('button', { name: '更多' }).click()
    const actions = page.locator('[data-message-actions]')
    await expect(actions).toBeInViewport({ ratio: 0.99 })
    expect(await row.boundingBox()).toEqual(bounds)
    await page.keyboard.press('Escape')
    await expect(actions).toBeHidden()
    if (page.viewportSize()!.width < 768) {
      const portrait = page.viewportSize()!
      await page.setViewportSize({ width: 568, height: 320 })
      const trigger = row.getByRole('button', { name: '更多' })
      await expect(trigger).toHaveCSS('height', '44px')
      await trigger.tap()
      const reply = actions.getByRole('button', { name: '引用回复' })
      await expect(reply).toBeInViewport({ ratio: 0.99 })
      await expect(actions).toBeInViewport({ ratio: 0.99 })
      await reply.tap()
      await expect(actions).toBeHidden()
      const quote = page.locator('main span.truncate').filter({ hasText: 'First message', visible: true })
      await expect(quote).toBeVisible()
      await quote.locator('..').getByRole('button').tap()
      await expect(quote).toHaveCount(0)
      await page.setViewportSize(portrait)
    }
    await page.getByText(/^已编辑/).click()
    await expect(page.getByText('Original text')).toBeVisible()
    await page.getByText(/^隐藏编辑历史/).click()
    await expect(page.getByText('Original text')).toHaveCount(0)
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
    for (const minutes of [59, 61]) {
      const body = 'mine-' + minutes
      await page.evaluate(
        ({ minutes, body }) => {
          window.dispatchEvent(
            new CustomEvent('mock-message', {
              detail: {
                id: body,
                sender_id: 'admin-1',
                body,
                created_at: new Date(Date.now() - minutes * 60000).toISOString(),
              },
            }),
          )
        },
        { minutes, body },
      )
      await page.locator('.chat-row').filter({ hasText: body }).getByRole('button', { name: '更多' }).click()
      await expect(actions).toBeVisible()
      await expect(actions.getByRole('button', { name: '删除' })).toHaveCount(minutes === 59 ? 1 : 0)
      await page.keyboard.press('Escape')
      await expect(actions).toBeHidden()
    }
    await input.fill('草稿')
    await checkKeyboard(page)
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
    const fab = page.locator('.chat-fab')
    await expect(fab).toBeVisible()
    expect(await fab.evaluate((el) => window.innerWidth - el.getBoundingClientRect().right)).toBe(0)
    await fab.click()
    await expect(page.locator('#global-chat-panel')).toContainText(name)
    const panel = page.locator('#global-chat-panel')
    await expect(panel.locator('[data-ai-room], [data-human-room]').first()).toHaveAttribute('data-ai-room')
    await panel.locator('[data-human-room]').first().click()
    await expect(page.locator('#global-chat-panel [data-chat-composer]')).toBeInViewport()
    if (page.viewportSize()!.width < 768)
      await expect(page.locator('#global-chat-panel [data-chat-composer]')).toHaveValue('草稿')
    await expect(page.locator('#global-chat-panel')).not.toHaveClass(/chat-window-enter-active/)
    await checkKeyboard(page)
    await panel.locator(':scope > header > button').click()
    await expect(fab).toBeVisible()
    await fab.click()
    await expect(panel).toContainText(name)
  })
}

test('staff switches customer context and opens a product link without sending a message', async ({
  page,
  baseURL,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body =
    uiSupabaseModule.replace(
      "if (name === 'set_staff_role')",
      `
 if(name==='im_inbox')return {data:[parent,sub].map(a=>({room:'s:'+a.id,category:'support',title:a.account_name,aliases:[],latest:1,unread:0}))}
 if(name==='im_page_versions')return {data:[{id:'demo',seq:1,images:[],reactions:{},sender:'other',staff:false,body:'/catalog?model=A12F000&color=D57',created_at:now}]}
 if(name==='set_staff_role')`,
    ) +
    `
 parent.account_name='ERP category ba081903-9e00-45db-b654-1ff4a9008c8f'
 parent.uzi_erp_category_key='Tashkent Group'
 Object.assign(sub,{inn:'987654321',ledger_customer_id:535,contract_company:'Example LLC'})
 records.accounts.push({...sub,id:'cash',account_name:'Cash buyer',account_type:'2_cash',inn:'555555555',contract_company:'Hidden LLC',ledger_customer_id:536},
 {...sub,id:'other',parent_id:'elsewhere',account_name:'Unrelated buyer'})
 records.orders=[{id:'o1',order_no:'PARENT-ORDER',account_id:parent.id,sub_account_id:'cash',status:'pending',parent_review:'approved'}]`
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/chat?room=s:parent-1')
  const context = page.getByRole('complementary', { name: '客户资料' })
  await expect(context).toContainText('PARENT-ORDER')
  await expect(context).toContainText('Tashkent Group')
  await expect(context).toContainText('#535')
  await expect(context).toContainText('#536')
  await expect(context).toContainText('Example LLC')
  await expect(context).not.toContainText(/ERP category|parent-1|123456789|555555555|Hidden LLC|Unrelated buyer/)
  await expect(context.getByText('Cash buyer', { exact: true })).toHaveCount(2)
  await expect(page.getByRole('link', { name: /查看商品 A12F000/ })).toHaveAttribute(
    'href',
    '/catalog?model=A12F000&color=D57',
  )
  await page.getByRole('button', { name: /Main showroom/ }).click()
  await expect(context).toContainText('987654321')
  await expect(context).not.toContainText(/PARENT-ORDER|Cash buyer|#536/)
  await expect(context).not.toContainText('123456789')
})
