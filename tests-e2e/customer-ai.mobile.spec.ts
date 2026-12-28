import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

async function openChat(page: Page, baseURL: string | undefined, profile: string, multiple = false) {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body =
    uiSupabaseModule +
    `
    ${profile}
    const rooms = [
      {room:'s:parent-1',category:'support',title:admin.role==='admin'?'门店 A':'',aliases:[],
        latest:61,unread:0,waiting:true},
      {room:'s:sub-1',category:'support',title:'门店 B',aliases:[],latest:60,unread:2,waiting:false},
    ].slice(0, ${multiple ? 2 : 1})
    const rpc = supabase.rpc
    supabase.rpc = async (name,args) => {
      if(name==='im_inbox')return {data:rooms.filter(r=>!args.target || args.target===r.room),error:null}
      if(name==='im_page_versions'){
        const messages=Array.from({length:61},(_,i)=>({
          id:args.target+i,seq:i+1,sender:'other',author:'对方',images:[],reactions:{},staff:admin.role!=='admin',
          created_at:now,body:i===0?'上周的询价':'人工消息 '+(i+1)
        }))
        return {data:messages.filter(m=>(!args.older || m.seq<args.older) && (!args.newer || m.seq>args.newer)
          && m.body.includes(args.needle || '')).slice(-60),error:null}
      }
      return rpc(name,args)
    }
    const invoke = supabase.functions.invoke
    supabase.functions.invoke = async (name,options) => {
      if(name!=='tileport-ai-chat')return invoke(name,options)
      if(options.body.question==='限流')return {data:{mode:'limit'},error:null}
      // Deliberately include a stock card even for staff without inventory access.
      const cards=[{model:'A12P100',productId:'sku-1',rate:1.44,quantity:10,orderable:true,
        grade:1,shade:'D3',boxes:100,area:144}]
      const msg=[
        {type:'delta',delta:'浅灰砖适合客厅'},
        {type:'done',accessVerified:true,mode:'ai',complete:true,language:'zh',cards,choices:[]}
      ]
      return {data:new Response(msg.map(x=>'data: '+JSON.stringify(x)+'\\n\\n').join('')),error:null}
    }`
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/chat')

  const desk = page.locator('.chat-desk')
  const list = desk.locator('aside').first()
  const ai = list.locator('button[data-ai-room]')
  const human = list
    .locator('[data-human-room]')
    .filter({ has: page.locator('strong', { hasText: /门店 A|TilePort 客服团队/ }) })
  const title = desk.locator('header').getByText('AI 智能客服', { exact: true })
  const back = desk.getByRole('button', { name: '返回', exact: true })
  const input = desk.locator('form input')
  const mobile = page.viewportSize()!.width < 768
  await expect(human).toBeVisible()
  await expect(ai).toBeVisible()
  await expect(ai).toContainText('AI 智能客服')
  await expect(ai.or(human).first()).toHaveAttribute('data-ai-room')
  if (mobile) {
    await expect(title).toBeHidden()
    await ai.click()
    await expect(list).toBeHidden()
    await expect(back).toHaveAttribute('aria-label', '返回')
  }
  await expect(title).toBeVisible()
  await expect(input).toBeVisible()
  if (!mobile) {
    await expect(back).toBeHidden()
    await expect(desk.getByRole('button', { name: /^←/ })).toHaveCount(0)
    await expect(list).toBeVisible()
  }
  return { desk, list, ai, human, title, back, input, mobile }
}

test('floating AI works with an empty inbox and keeps the stream and draft when expanded', async ({
  page,
  baseURL,
}) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body =
    uiSupabaseModule +
    `
    const rpc = supabase.rpc
    supabase.rpc = async (name,args) => {
      if(name==='im_inbox')return {data:[],error:null}
      if(name==='tp_ai_access')return {data:{pilots:[{id:'test',name:'测试客户',enabled:true}]},error:null}
      if(name.startsWith('im_')) window.unexpectedIm = name
      return rpc(name,args)
    }
    const invoke = supabase.functions.invoke
    supabase.functions.invoke = async (name, options) => {
      if(name!=='tileport-ai-chat')return invoke(name,options)
      window.calls = (window.calls || 0) + 1
      const stream = new ReadableStream({ start(c) {
        const emit = x => c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(x)+'\\n\\n'))
        emit({type:'delta',delta:'已核对'})
        window.addEventListener('finish-ai', () => {
          emit({type:'delta',delta:'库存'})
          emit({type:'done',complete:true,accessVerified:true,mode:'ai',language:'zh',cards:[],choices:[]})
          c.close()
        },{once:true})
      }})
      return {data:new Response(stream),error:null}
    }`
  await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body }),
  )
  await page.goto('/settings')
  await page.locator('.chat-fab').click()
  const panel = page.locator('#global-chat-panel')
  await expect(panel.locator('[data-ai-room]')).toBeInViewport()
  await expect(panel.locator('summary')).toHaveText('AI 客服管理')
  await panel.locator('[data-ai-room]').click()
  const prompt = panel.locator('form input')
  await prompt.fill('库存情况')
  await prompt.press('Enter')
  await expect(panel.locator('[data-answer]')).toContainText('已核对')
  await prompt.fill('下一条草稿')
  await panel.locator('header a[href*="/chat?room=ai"]').click()
  await expect(page).toHaveURL(/\/chat\?room=ai$/)
  const desk = page.locator('main .chat-desk')
  await expect(desk.locator('form input')).toHaveValue('下一条草稿')
  await page.evaluate(() => window.dispatchEvent(new Event('finish-ai')))
  await expect(desk.locator('[data-answer]')).toHaveText('已核对库存')
  expect(await page.evaluate(() => Reflect.get(window, 'calls'))).toBe(1)
  expect(await page.evaluate(() => Reflect.get(window, 'unexpectedIm'))).toBeUndefined()
})

test('customer assistant uses the regular cart and hands off to the only support room', async ({ page, baseURL }) => {
  const { desk, title, input } = await openChat(page, baseURL, "admin.role='customer';admin.is_super_admin=false")
  await input.fill('我的账户余额')
  await input.press('Enter')
  await expect(desk.getByText(/AI 客服无权/)).toBeVisible()
  await input.fill('客厅浅灰砖')
  await input.press('Enter')
  await desk.getByRole('button', { name: '加入购物车', exact: true }).click()
  await expect(desk.getByRole('link', { name: /购物车内 10/ })).toHaveAttribute('href', '/checkout')
  await expect(desk.getByText('确认生成测试订单')).toHaveCount(0)
  await desk.getByRole('button', { name: '转人工', exact: true }).click()
  await expect(title).toBeHidden()
  await expect(desk.locator('header:visible')).toContainText('TilePort 客服团队')
  await expect(desk.locator('[data-chat-composer]')).toBeVisible()
})

test('finance customer handoff allows choosing between multiple support rooms', async ({ page, baseURL }) => {
  const { desk, list, human, title } = await openChat(
    page,
    baseURL,
    "admin.role='fin_customer';admin.is_super_admin=false",
    true,
  )
  await desk.getByRole('button', { name: '转人工', exact: true }).click()
  await expect(title).toBeHidden()
  await expect(human).toBeVisible()
  await expect(desk.locator('[data-chat-composer]')).toBeHidden()
  await list.getByRole('button', { name: /门店 B/ }).click()
  await expect(desk.locator('header:visible')).toContainText('门店 B')
})

test('switching between AI and human chat preserves AI history and normal search, filters and paging', async ({
  page,
  baseURL,
}) => {
  const { desk, list, ai, human, title, back, input, mobile } = await openChat(
    page,
    baseURL,
    'admin.staff_permissions=[]',
    true,
  )
  await input.fill('客厅浅灰砖')
  await input.press('Enter')
  const card = desk.locator('[data-turn] article')
  await expect(card).toContainText('A12P100')
  if (mobile) await back.click()
  await expect(list).toBeVisible()

  const other = list.getByRole('button', { name: /门店 B/ })
  const search = list.getByPlaceholder('搜索联系人')
  await search.fill('门店 B')
  await expect(other).toBeVisible()
  await expect(human).toBeHidden()
  await expect(ai).toBeHidden()
  await search.fill('AI')
  await expect(ai).toBeVisible()
  await expect(other).toBeHidden()
  await search.clear()
  await list.getByRole('button', { name: /^待回复/ }).click()
  await expect(human).toBeVisible()
  await expect(other).toBeHidden()
  await expect(ai).toBeHidden()
  await list.getByRole('button', { name: '未读', exact: true }).click()
  await expect(other).toBeVisible()
  await expect(human).toBeHidden()
  await expect(ai).toBeHidden()
  await list.getByRole('button', { name: '全部', exact: true }).click()
  await expect(ai).toBeVisible()

  await human.click()
  await expect(title).toBeHidden()
  await expect(card).toBeHidden()
  const log = desk.getByRole('log')
  const rows = log.locator('.chat-row')
  await expect(rows).toHaveCount(60)
  await log.getByRole('button', { name: '更早的消息' }).click()
  await expect(rows).toHaveCount(61)
  await expect(rows.first()).toContainText('上周的询价')
  await desk.getByTitle('搜索消息…').click()
  await desk.getByPlaceholder('搜索消息…').fill('询价')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('上周的询价')

  if (mobile) await back.click()
  await ai.click()
  await expect(title).toBeVisible()
  await expect(card).toBeVisible()
  await expect(desk.locator('[data-turn]')).toHaveCount(1)
  await expect(desk.locator('[data-answer]')).toHaveText('浅灰砖适合客厅')
})

for (const [name, profile, stockAllowed] of [
  ['super administrator', 'admin.staff_permissions=[]', true],
  ['inventory administrator', "admin.is_super_admin=false;admin.staff_permissions=['chat','inventory']", true],
  ['catalog administrator', "admin.is_super_admin=false;admin.staff_permissions=['chat','catalog','checkout']", true],
  ['chat-only administrator', "admin.is_super_admin=false;admin.staff_permissions=['chat']", false],
  ['clerk', "admin.is_super_admin=false;admin.is_clerk=true;admin.staff_permissions=['chat','catalog']", false],
] as const) {
  test(name + ' assistant permissions', async ({ page, baseURL }) => {
    const { desk, input } = await openChat(page, baseURL, profile)
    await expect(desk.getByRole('button', { name: '库存', exact: true })).toHaveCount(stockAllowed ? 1 : 0)
    await input.fill('客厅浅灰砖')
    await input.press('Enter')
    await expect(desk.locator('[data-answer]')).toHaveText('浅灰砖适合客厅')
    await expect(desk.locator('[data-turn] article input')).toHaveCount(0)
    await expect(desk.getByText(/加入购物车|确认生成测试订单|核对并下单|加入清单|转人工/)).toHaveCount(0)
    if (!stockAllowed) {
      await expect(desk.locator('[data-turn] article')).toHaveCount(0)
      await expect(desk.getByText(/A12P100/)).toHaveCount(0)
      return
    }
    await expect(desk.locator('[data-turn] article')).toContainText('A12P100')
    await input.fill('我的账户余额')
    await input.press('Enter')
    await expect(desk.getByText(/AI 客服无权/)).toBeVisible()
    await input.fill('能帮我确认客户A能买到B36E1907吗？')
    await input.press('Enter')
    await expect(desk.getByText(/我只能查询当前管理员可见的库存/)).toBeVisible()
    await expect(desk.locator('[data-turn]').last().locator('article')).toHaveCount(0)
    await input.fill('限流')
    await input.press('Enter')
    await expect(desk.getByText(/每分钟最多 12 次.*24 小时最多 150 次/)).toBeVisible()
  })
}
