// @vitest-environment node
import { it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'
import { fixture, uid } from './imFixture'
import { runInNewContext } from 'node:vm'
it('routes messages and notifications to active sessions, suppresses reads and removes revoked devices', async () => {
  const db = await fixture()
  try {
    await db.exec(`
 create role service_role;
 alter table users add primary key(id);
 create table auth.sessions(id uuid,user_id uuid);
 insert into auth.sessions select id,id from users;
 create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('session_id',auth.uid())$$;
 alter table notifications add column id uuid default gen_random_uuid(),add column link text,add column title text,add column body text;
 alter table orders add column status text default 'pending',add column created_by uuid;
 `)
    await db.exec((await readFile('supabase/migrations/20261217180000_web_push.sql', 'utf8')).split('-- Scheduler')[0])
    await db.exec(
      `create trigger status after update of status on orders for each row execute function fn_order_status_notify();`,
    )
    for (const i of [1, 2, 4, 5, 6]) {
      await db.exec(
        `set im.actor='${uid(i)}';select push_register('https://fcm.googleapis.com/test/${i}',repeat('x',87),repeat('y',22),'ru')`,
      )
    }
    await db.exec(await readFile('supabase/migrations/20261217200000_device_push_test.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261218000008_notification_preferences.sql', 'utf8'))
    const schedule = async (i: number) =>
      (await db.query("select push_test('https://fcm.googleapis.com/test/" + i + "') ok")).rows
    expect(await schedule(1)).toEqual([{ ok: false }])
    expect(await schedule(6)).toEqual([{ ok: true }])
    expect(await schedule(6)).toEqual([{ ok: false }])
    expect((await db.query('select * from push_claim()')).rows).toEqual([])
    await db.exec("update push_jobs set due=now() where kind='device_test'")
    expect((await db.query('select kind,right(endpoint,1) device from push_claim()')).rows).toEqual([
      { kind: 'device_test', device: '6' },
    ])
    const room = 's:' + uid(2)
    await db.exec(
      `set im.actor='${uid(2)}';select im_send('${room}','${uid(44)}','hello');select im_send('${room}','${uid(44)}','hello')`,
    )
    const claim = async () =>
      (await db.query('select kind,right(endpoint,1) recipient from push_claim() order by 1,2')).rows
    expect(await claim()).toEqual([
      { kind: 'chat', recipient: '5' },
      { kind: 'chat', recipient: '6' },
    ])
    expect(await claim()).toEqual([])
    await db.exec(`set im.actor='${uid(5)}';select im_send('${room}','${uid(45)}','reply')`)
    expect(await claim()).toEqual([{ kind: 'chat', recipient: '2' }])
    await db.exec(
      `insert into notifications(user_id,kind,title,link) values ('${uid(4)}','stock_receipt','new','/receipts?day=2026-12-17');insert into orders(id,account_id,sub_account_id,created_by,order_no) values('${uid(25)}','${uid(1)}','${uid(2)}','${uid(2)}','PO25')`,
    )
    expect(await claim()).toEqual([
      { kind: 'review', recipient: '1' },
      { kind: 'stock_receipt', recipient: '4' },
    ])
    await db.exec(`update orders set parent_review='approved' where id='${uid(25)}'`)
    expect(await claim()).toEqual([
      { kind: 'approved', recipient: '2' },
      { kind: 'staff_review', recipient: '5' },
      { kind: 'staff_review', recipient: '6' },
    ])
    await db.exec(`update orders set status='shipped' where id='${uid(25)}'`)
    expect(await claim()).toEqual([
      { kind: 'order_status', recipient: '1' },
      { kind: 'order_status', recipient: '2' },
    ])
    await db.exec(`set im.actor='${uid(5)}';set role authenticated;
      select notification_preferences('chat_message',false);
      select notification_preferences('order_status',false);
      select notification_preferences('stock_receipt',false);`)
    await expect(db.query('select * from notification_mutes')).rejects.toThrow()
    expect((await db.query('select notification_preferences() muted')).rows).toEqual([
      { muted: ['chat_message', 'order_status', 'stock_receipt'] },
    ])
    await db.exec(`set im.actor='${uid(2)}';select im_send('${room}','${uid(46)}','another')`)
    expect((await db.query('select notification_preferences() muted')).rows).toEqual([{ muted: [] }])
    await db.exec(`reset role;
      insert into notifications(user_id,kind,title,link) values ('${uid(5)}','stock_receipt','muted','/receipts'),('${uid(5)}','system','visible',null);
      insert into orders(id,account_id,created_by,order_no,parent_review) values('${uid(26)}','${uid(1)}','${uid(1)}','PO26','not_required')`)
    expect(await claim()).toEqual([
      { kind: 'chat', recipient: '6' },
      { kind: 'staff_review', recipient: '6' },
    ])
    expect(
      (
        await db.query(
          "select title,read_at is null as unread from notifications where title in ('muted','visible') order by title",
        )
      ).rows,
    ).toEqual([
      { title: 'muted', unread: false },
      { title: 'visible', unread: true },
    ])
    await db.exec(`set im.actor='${uid(5)}';select notification_preferences('stock_receipt',true);
     insert into notifications(user_id,kind,title,link) values ('${uid(5)}','stock_receipt','enabled','/receipts')`)
    expect(await claim()).toEqual([{ kind: 'stock_receipt', recipient: '5' }])
    await db.exec(`update notifications set read_at=now();delete from auth.sessions;update push_jobs set due=now();`)
    expect(await claim()).toEqual([])
    await db.exec(`select push_unregister('https://fcm.googleapis.com/test/5')`)
    expect((await db.query('select count(*)::int n from push_devices')).rows).toEqual([{ n: 4 }])
    await expect(db.exec('set role authenticated;select * from push_claim()')).rejects.toThrow()
  } finally {
    await db.close()
  }
}, 20000)
it('displays offline pushes and only opens allowed local routes', async () => {
  const handlers: Record<string, (e: any) => void> = {}
  let note: any,
    url = ''
  const self = {
    location: { origin: 'https://app.test' },
    addEventListener: (k: string, cb: any) => (handlers[k] = cb),
    registration: { showNotification: (_: string, n: any) => (note = n) },
    clients: { matchAll: async () => [], openWindow: (u: string) => (url = u) },
  }
  runInNewContext(await readFile('public/sw.js', 'utf8'), { self, URL })
  for (const link of [
    '/chat?room=s:abc-12',
    '/orders/abc-12',
    '/receipts?day=2026-12-17&batch=1.0',
    'https://invalid.test',
  ]) {
    let pending
    const waitUntil = (p: any) => (pending = p)
    handlers.push({ waitUntil, data: { json: () => ({ body: 'Test', link, tag: '1' }) } })
    expect(note.body).toBe('Test')
    handlers.notificationclick({ waitUntil, notification: { ...note, close() {} } })
    await pending
    expect(url).toBe('https://app.test' + (link.startsWith('/') ? link : '/notifications'))
  }
})
