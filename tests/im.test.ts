// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { it, expect } from 'vitest'
import { fixture, uid } from './imFixture'
it('preserves legacy history, delivers without joining and isolates family, supervision and employee DM', async () => {
  const db = await fixture()
  const run = async (i: number, sql: string) =>
    db.transaction(async (tx) => {
      await tx.exec(`set local im.actor='${uid(i)}';set local role authenticated`)
      return (await tx.query(`select * from ${sql}`)).rows
    })
  const s = 's:' + uid(2),
    f = 'f:' + uid(1) + ':' + uid(2),
    d = 'd:' + uid(5) + ':' + uid(6)
  const page = (r: string) => `im_page('${r}')`
  const inbox = async (i: number, r = s) => (await run(i, `im_inbox('${r}')`))[0]
  const send = (r: string, n: number, order?: number) =>
    `im_send('${r}','${uid(n)}','hello',${order ? "'" + uid(order) + "'" : 'null'})`
  try {
    expect(await run(1, page('s:' + uid(1)))).toMatchObject([{ body: 'parent only' }])
    expect(await run(2, page(s))).toMatchObject([{ body: 'old order' }])
    await run(5, send(s, 21))
    await run(5, send(s, 21))
    expect(await inbox(2)).toMatchObject({ unread: 2, latest: 3 })
    await run(1, `im_ack('${s}',3,true)`)
    expect(await inbox(2)).toMatchObject({ unread: 2 })
    expect(await inbox(5)).toMatchObject({ seen: 0 })
    await run(2, `im_ack('${s}',3,true)`)
    await run(2, `im_ack('${s}',2,true)`)
    expect(await inbox(5)).toMatchObject({ seen: 3 })
    await run(2, send(s, 22))
    expect(await inbox(6)).toMatchObject({ waiting: true, unread: 1 })
    await run(6, send(s, 23))
    expect(await inbox(5)).toMatchObject({ waiting: false, unread: 1 })
    await expect(run(5, send(s, 32, 20))).rejects.toThrow()
    await expect(run(2, send(s, 33, 20))).rejects.toThrow()
    await run(2, send(f, 24, 20))
    expect(await run(1, page(f))).toMatchObject([{ order_no: 'PO101' }])
    expect(await inbox(1, f)).toMatchObject({ unread: 1 })
    await run(1, `im_ack('${f}',(select latest from im_inbox('${f}')),true)`)
    expect(await inbox(1, f)).toMatchObject({ unread: 0 })
    await run(1, send(f, 25))
    expect(await inbox(2, f)).toMatchObject({ unread: 1 })
    await run(1, send(s, 31))
    expect(await run(2, page(s))).toMatchObject([{ author: 'Parent' }, {}, {}, {}, {}])
    await expect(run(1, `im_change('${s}','${uid(22)}','remove','')`)).rejects.toThrow()
    await run(2, `im_change('${s}','${uid(22)}','react','👍')`)
    expect(await run(5, page(s))).toMatchObject([{}, {}, { reactions: { '👍': 1 } }, {}, {}])
    await run(5, send(d, 26))
    expect(await inbox(6, d)).toMatchObject({ unread: 1 })
    await run(6, `im_ack('${d}',(select latest from im_inbox('${d}')),true)`)
    expect(await inbox(6, d)).toMatchObject({ unread: 0 })
    await run(6, send(d, 27))
    expect(await inbox(5, d)).toMatchObject({ unread: 1 })
    expect(await run(5, `im_events where room='${f}'`)).toHaveLength(0)
    expect(await run(8, `im_events where room='${d}'`)).toHaveLength(0)
    expect(await run(3, `im_events where room='${s}'`)).toHaveLength(0)
    await expect(
      db.exec(
        `insert into chat_messages(id,conversation_id,sender_id,body) values('${uid(80)}','${uid(11)}','${uid(5)}','stale')`,
      ),
    ).rejects.toThrow(/Reload/)
    for (const [actor, room] of [
      [3, s],
      [2, 's:' + uid(1)],
      [4, s],
      [5, f],
      [6, f],
      [3, f],
      [1, d],
      [8, d],
      [7, s],
    ] as const) {
      for (const query of [page(room), send(room, 40), `im_ack('${room}',3,true)`])
        await expect(run(actor, query)).rejects.toThrow()
    }
    await expect(run(3, send('s:' + uid(3), 30, 20))).rejects.toThrow()
    await expect(run(2, 'im_messages')).rejects.toThrow()
    await db.exec(`update users set staff_disabled=true where id='${uid(5)}'`)
    await expect(run(5, page(s))).rejects.toThrow()
  } finally {
    await db.close()
  }
}, 30000)

it('shows directory names to staff and binds voice files to their sender and room', async () => {
  const db = await fixture()
  try {
    await db.exec(`alter table accounts add uzi_erp_category_key text, add uzi_erp_customer_id uuid;
 create table account_directory_cache(source text,payload jsonb);
 update accounts set account_name='ERP category x',uzi_erp_category_key='Atlas' where id='${uid(1)}';
 update accounts set account_name='ERP customer y',uzi_erp_customer_id=id where id='${uid(2)}';
 insert into account_directory_cache values('erp','[{"id":"${uid(2)}","category":"Atlas","customer_name":"Ali"}]');`)
    await db.exec(await readFile('supabase/migrations/20261218000006_chat_voice_names.sql', 'utf8'))
    const room = 's:' + uid(2),
      path = uid(2) + '/' + uid(90) + '.voice'
    await db.exec(
      `set im.actor='${uid(2)}';set role authenticated;select im_send('${room}','${uid(90)}','',null,'${path}')`,
    )
    await db.exec(`set im.actor='${uid(5)}'`)
    expect((await db.query(`select * from im_inbox('${room}')`)).rows[0]).toMatchObject({
      title: 'Ali',
      company: 'Atlas',
      preview: '🎙️',
    })
    expect((await db.query(`select title from im_inbox('s:${uid(1)}')`)).rows[0]).toMatchObject({ title: 'Atlas' })
    await expect(db.exec(`select im_send('${room}','${uid(90)}','',null,'${path}')`)).rejects.toThrow()
  } finally {
    await db.close()
  }
})

it('locks edits to the original 30 minutes and redacts versions on removal', async () => {
  const db = await fixture()
  try {
    await db.exec(await readFile('supabase/migrations/20261218000007_chat_revisions.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261227000001_im_removal_window.sql', 'utf8'))
    const room = 's:' + uid(2),
      msg = uid(91)
    const edit = (v: string) => db.exec(`select im_change('${room}','${msg}','edit','${v}')`)
    const history = async () =>
      (await db.query(`select v->'history' h from im_page_versions('${room}') v where v->>'id'='${msg}'`)).rows[0]
    await db.exec(`set im.actor='${uid(2)}';set role authenticated;select im_send('${room}','${msg}','one')`)
    await edit('two')
    await edit('two')
    await edit('three')
    await db.exec(`set im.actor='${uid(5)}'`)
    await expect(edit('four')).rejects.toThrow()
    expect(await history()).toMatchObject({ h: [{ body: 'one' }, { body: 'two' }] })
    await db.exec(
      `reset role;update im_messages set created_at=now()-interval '30 minutes' where id='${msg}';set im.actor='${uid(2)}';set role authenticated`,
    )
    await expect(edit('four')).rejects.toThrow('EDIT_EXPIRED')
    const remove = () => db.exec(`select im_change('${room}','${msg}','remove','')`)
    const age = (minutes: number) =>
      db.exec(
        `reset role;update im_messages set created_at=now()-interval '${minutes} minutes' where id='${msg}';set role authenticated`,
      )
    await age(60)
    await expect(remove()).rejects.toThrow('REMOVE_EXPIRED')
    expect(await history()).toMatchObject({ h: [{ body: 'one' }, { body: 'two' }] })
    await age(59)
    await remove()
    expect(await history()).toEqual({ h: [] })
  } finally {
    await db.close()
  }
})
