// @vitest-environment node
import { it, expect } from 'vitest'
import { tradeDb, key } from './helpers/tradeDb'
import { line, parse, resolve, splitLoad, total } from '../src/views/trade/model'
it('separates tenants, children and staff, protects versions and publishes a limited revocable view', async () => {
  const { db, rpc } = await tradeDb()
  try {
    const book = (n: number, op = 'read', arg: object = {}, k = 'sell') => rpc(n, 'trade_book', { op, arg, k })
    const view = (t: string, code: string | null = null, reply: string | null = null) =>
      rpc(0, 'trade_view', { t, code, reply })
    const arg = { scope: key(11), rev: 0, body: { cost: 700, contacts: ['private'] } }
    expect(await book(1, 'save', arg)).toBe(1)
    await expect(book(1, 'save', arg)).rejects.toThrow('CONFLICT')
    expect((await book(2)).body).toBeUndefined()
    await expect(book(2, 'save', arg)).rejects.toThrow('DENIED')
    await expect(book(0)).rejects.toThrow()
    await expect(book(3)).rejects.toThrow('DENIED')
    await expect(book(4)).rejects.toThrow('DENIED')
    await expect(book(6, 'read', {}, 'buy')).rejects.toThrow('DENIED')
    expect((await book(4, 'read', {}, 'buy')).rev).toBe(0)
    await db.exec("update users set staff_permissions=array['orders'] where role='admin'")
    await expect(book(4, 'read', {}, 'buy')).rejects.toThrow('DENIED')
    await expect(book(2, 'grant', { scope: key(12), child: key(13), allow: true })).rejects.toThrow('DENIED')
    await book(1, 'grant', { scope: key(11), child: key(13), allow: true })
    expect((await book(3)).body).toBeUndefined()
    const publish = {
      ...arg,
      rev: 1,
      days: 7,
      doc: key(100),
      protect: true,
      snapshot: {
        title: 'test',
        cost: 500,
        customer: 'secret',
        lines: [{ name: 'tile', price: 8, cost: 6, stock: 500 }],
      },
    }
    const l = await book(1, 'publish', publish)
    expect(await view(l.token)).toEqual({ locked: true })
    const data = await view(l.token, l.pin, 'interest')
    expect(data.lines[0].price).toBe('8')
    expect(JSON.stringify(data)).not.toMatch(/secret|cost|stock|owner_id|contacts/)
    await expect(view(l.token, l.pin, 'change')).rejects.toThrow('RETRY')
    expect((await book(1)).links[0].response).toBe('interest')
    expect((await book(2)).links).toBeNull()
    const l2 = await book(1, 'publish', publish)
    expect(await view(l.token, l.pin)).toBeNull()
    await book(2, 'stop', { scope: key(12), token: l2.token })
    expect((await view(l2.token, l2.pin)).version).toBe(2)
    await book(1, 'stop', { scope: key(11), token: l2.token })
    expect(await view(l2.token, l2.pin)).toBeNull()
    await book(3, 'save', { ...arg, scope: key(13) + ':' + key(11) })
    const child = await book(3, 'publish', { ...publish, scope: key(13) + ':' + key(11) })
    await db.exec(`update accounts set parent_id='${key(12)}' where id='${key(13)}'`)
    await book(2, 'grant', { scope: key(12), child: key(13), allow: true })
    expect((await book(3)).body).toBeUndefined()
    expect(await view(child.token, child.pin)).toBeNull()
    await db.exec(`update accounts set parent_id='${key(11)}' where id='${key(13)}'`)
    await book(1, 'grant', { scope: key(11), child: key(13), allow: false })
    expect(await view(child.token, child.pin)).toBeNull()
    await db.exec('update accounts set legacy_retired_at=now()')
    await expect(book(1)).rejects.toThrow('DENIED')
  } finally {
    await db.close()
  }
}, 20000)
it('parses multilingual lists and keeps each grade and shade within remaining stock', () => {
  const lines = parse(
    'A60F101 一级 D8 180㎡\nA60F101 L1 D8 3箱\nA60F101 2 сорт 80 кор\nA60F101 12 quti\nA60F101\t1\tD8\t2 palet',
  )
  expect(lines.map((x) => [x.level, x.amount, x.unit])).toEqual([
    [1, 180, 'm2'],
    [1, 3, 'box'],
    [2, 80, 'box'],
    [1, 12, 'box'],
    [1, 2, 'pallet'],
  ])
  const p = {
    model: 'A60F101',
    product_id: 'a',
    conversion_rate: 1.44,
    colors: [{ stock_level: 1, color_code: 'D8', boxes: 136, boxes_per_pallet: 40 }],
  }
  const rows = resolve(
    lines,
    new Map([['A60F101', p as any]]),
    [{ product_id: 'a', stock_level: 1, color_code: 'D8', boxes: 2, conversion_rate: 1.44, model: 'A60F101' }],
    5,
  )
  expect(rows[0]?.boxes).toBe(132)
  expect(rows[1]?.available).toBe(2)
  expect(rows[1]?.ok).toBe(false)
  expect(rows[4]?.boxes).toBe(80)
  expect(() => splitLoad(rows, 800)).toThrow()
  const r = resolve([line('A60F101', 100)], new Map([['A60F101', p as any]]), [], 0, { A60F101: 30 })
  expect(splitLoad(r, 1200).map((x) => x[0]!.amount)).toEqual([40, 40, 20])
  expect(total([{ price: 85000, area: 190.08 }], 156800, 500000)).toBe(16500000)
})
