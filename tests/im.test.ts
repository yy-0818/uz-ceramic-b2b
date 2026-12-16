// @vitest-environment node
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
