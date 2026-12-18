import { readFile } from 'node:fs/promises'
import { WebSocketServer, WebSocket } from 'ws'
import { once } from 'node:events'
import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { fixture, uid } from '../tests/imFixture'
import { uiSupabaseModule } from './support/ui-supabase.mock'

// Exercise the migration with real PostgreSQL notifications and loopback WebSockets.
// Auth and the hosted Realtime gateway are replaced by a role-scoped local adapter.
test('support team, supervised child, private approval and staff IM', async ({ browser, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  test.setTimeout(90000)
  const db = await fixture()
  await db.exec(`alter table accounts add uzi_erp_category_key text, add uzi_erp_customer_id uuid;
    create table account_directory_cache(source text,payload jsonb);`)
  await db.exec(await readFile('supabase/migrations/20261218000006_chat_voice_names.sql', 'utf8'))
  await db.exec(await readFile('supabase/migrations/20261218000007_chat_revisions.sql', 'utf8'))
  const pages = new Map<number, Page>()
  const sql = async (i: number, stmt: string, values: unknown[] = []) =>
    db.transaction(async (tx) => {
      await tx.exec(`set local im.actor='${uid(i)}';set local role authenticated`)
      return (await tx.query(stmt, values)).rows
    })
  const gateway = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await once(gateway, 'listening')
  const sockets = new Map<number, WebSocket>()
  gateway.on('connection', (socket, req) => {
    sockets.set(Number(req.url?.slice(1)), socket)
  })
  await db.exec(`
  create function notify_im_test() returns trigger language plpgsql as $$
  begin perform pg_notify('im_test',new.room);return new;end $$;
  create trigger notify_im_test after insert or update on im_events for each row execute function notify_im_test();
  `)
  const unsubscribe = await db.listen('im_test', (room) => {
    for (const [i, socket] of sockets) {
      if (socket.readyState !== WebSocket.OPEN) continue
      void sql(i, 'select room from im_events where room=$1', [room]).then((rows) => {
        if (rows.length && socket.readyState === WebSocket.OPEN) socket.send(room)
      })
    }
  })
  async function login(i: number) {
    const p = await browser.newPage()
    const address = gateway.address()
    if (!address || typeof address === 'string') throw Error('No WebSocket port')
    pages.set(i, p)
    const code = uiSupabaseModule
      .replace("id: 'parent-1'", `id: '${uid(i)}'`)
      .replace("id: 'admin-1'", `id: '${uid(i)}'`)
      .replace("role: 'admin'", `role: '${i >= 5 ? 'admin' : 'customer'}'`)
      .replace(
        'if (window.__testCustomer) records',
        i === 2
          ? `parent.parent_id='${uid(1)}';if(window.__testCustomer) records`
          : 'if (window.__testCustomer) records',
      )
      .replace(
        "if (topic === 'account-directory-revision')",
        `if(topic.startsWith('im:')){
          const ws=new WebSocket('ws://127.0.0.1:${address.port}/${i}')
          ws.onmessage=e=>callback({new:{room:e.data}})
          ws.onopen=()=>{window.socketReady=true}
        } if (topic === 'account-directory-revision')`,
      )
      .replace('subscribe: () => chain', "subscribe: cb => {if(topic.startsWith('im:'))cb('SUBSCRIBED');return chain}")
      .replace(
        "if (name === 'set_staff_role')",
        `if(name.startsWith('im_'))return await window.imRpc(name,JSON.parse(JSON.stringify(args)));if (name === 'set_staff_role')`,
      )
    const order = {
      id: uid(20),
      account_id: uid(1),
      sub_account_id: uid(2),
      order_no: 'PO101',
      status: 'pending',
      parent_review: 'pending',
      items: [],
      created_at: new Date().toISOString(),
    }
    await p.exposeFunction('imRpc', async (name: string, args: Record<string, unknown>) => {
      if (
        !/^im_(send|inbox|page|page_versions|change|ack)$/.test(name) ||
        Object.keys(args).some((k) => !/^\w+$/.test(k))
      )
        throw Error(name)
      const rows = await sql(
        i,
        `select * from ${name}(${Object.keys(args)
          .map((k, n) => k + '=> $' + (n + 1))
          .join(',')})`,
        Object.values(args),
      )
      return { data: name === 'im_page_versions' ? rows.map((row) => row.im_page_versions) : rows, error: null }
    })
    await p.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
    await p.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
      r.fulfill({
        contentType: 'application/javascript',
        body: code + `records.child_orders=records.orders=[${JSON.stringify(order)}];`,
      }),
    )
    await p.goto('/chat')
    await expect(p.getByPlaceholder('搜索联系人')).toBeVisible({ timeout: 16000 })
    await p.waitForFunction(() => Reflect.get(window, 'socketReady'))
    return p
  }
  const send = async (p: Page, body: string) => {
    await p.locator('[data-chat-composer]').fill(body)
    await p.locator('button[title="发送"]').click()
    await expect(p.locator('.chat-row').getByText(body, { exact: true })).toHaveCount(1)
  }
  const pick = (p: Page, name: string) => p.locator('main aside button').filter({ hasText: name }).first().click()
  try {
    const admin = await login(5),
      child = await login(2),
      parent = await login(1),
      colleague = await login(6)
    await pick(admin, 'Child')
    await send(admin, 'hello child')
    await expect(child.locator('main aside')).toContainText('hello child')
    await pick(parent, '子账户客服记录')
    await pick(parent, 'Child')
    await expect(parent.locator('.chat-row')).toContainText(['hello child'])
    await expect(child.locator('main aside')).toContainText('2')
    await pick(child, 'hello child')
    await expect(admin.locator('[title="已读"]').last()).toBeVisible()
    await send(child, 'customer question')
    await expect(colleague.locator('main aside')).toContainText('customer question')
    await pick(colleague, 'Child')
    await send(colleague, 'team response')
    await expect(child.locator('.chat-row').getByText('team response')).toBeVisible()
    const family = 'f:' + uid(1) + ':' + uid(2)
    await child.goto('/orders/' + uid(20))
    await child.getByRole('button', { name: '沟通订单审批' }).click()
    await expect(child.locator('main')).toContainText('PO101')
    await parent.goto('/chat')
    await pick(parent, '企业内部')
    await pick(parent, 'Child')
    await expect(parent).toHaveURL(new RegExp(encodeURIComponent(family).replaceAll('%3A', '(:|%3A)')))
    await send(child, 'approve this')
    await expect(parent.locator('.chat-row')).toContainText('PO101')
    await expect(child.locator('[title="已读"]').last()).toBeVisible()
    await send(parent, 'reviewing')
    await expect(child.locator('.chat-row').getByText('reviewing')).toBeVisible()
    await admin.goto('/chat')
    await colleague.goto('/chat')
    await pick(admin, '员工 IM')
    await pick(admin, 'Bob')
    await pick(colleague, '员工 IM')
    await pick(colleague, 'Alice')
    await send(admin, 'internal')
    await expect(colleague.locator('.chat-row')).toContainText('internal')
    await expect(admin.locator('[title="已读"]').last()).toBeVisible()
    await send(colleague, 'ok')
    await expect(admin.locator('.chat-row').getByText('ok', { exact: true })).toBeVisible()
    await expect(child.locator('main')).not.toContainText('internal')
  } finally {
    await Promise.all([...pages.values()].map((p) => p.close()))
    await unsubscribe()
    gateway.close()
    await db.close()
  }
})
