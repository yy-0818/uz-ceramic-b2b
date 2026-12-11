// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

let db: PGlite
async function order(status = 'pending', price: number | null = 5) {
  const { rows } = await db.query<{ id: string }>('insert into orders(status) values ($1) returning id', [status])
  const id = rows[0].id
  await db.query('insert into order_items(order_id,unit_price) values ($1,$2)', [id, price])
  return id
}
const transition = (id: string, status: string) => db.query('update orders set status=$1 where id=$2', [status, id])

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create table orders(id uuid primary key default gen_random_uuid(), status text not null check(status in ('pending','audited','accounted','shipped','cancelled')), currency text default 'USD', accounted_at timestamptz, shipped_at timestamptz, audited_at timestamptz);
    create table order_items(order_id uuid references orders(id), unit_price numeric);
    create table order_status_log(order_id uuid, from_status text, to_status text, changed_by uuid);
  `)
  const original = await readFile(new URL('../supabase/migrations/0002_orders.sql', import.meta.url), 'utf8')
  const log = original.slice(
    original.indexOf('create or replace function public.fn_order_status_log()'),
    original.indexOf('-- 3. 库存扣减'),
  )
  await db.exec(log)
  await db.exec(
    await readFile(new URL('../supabase/migrations/20261211000000_remove_order_review.sql', import.meta.url), 'utf8'),
  )
  await db.exec(`
    create trigger trg_order_status_guard before update on orders for each row when (old.status is distinct from new.status) execute function fn_order_status_guard();
    create trigger guard_priced_order before update on orders for each row execute function guard_priced_order();
  `)
}, 30_000)

afterAll(async () => {
  await db?.close()
})

describe('orders without a review step', () => {
  it('moves pending → accounted → shipped, preserving timestamps and status logs', async () => {
    const id = await order()
    await transition(id, 'accounted')
    await transition(id, 'shipped')
    const row = (await db.query<any>('select * from orders where id=$1', [id])).rows[0]
    expect(row.accounted_at).toBeTruthy()
    expect(row.shipped_at).toBeTruthy()
    expect(row.audited_at).toBeNull()
    expect(
      (
        await db.query(
          'select from_status,to_status from order_status_log where order_id=$1 order by from_status desc',
          [id],
        )
      ).rows,
    ).toEqual([
      { from_status: 'pending', to_status: 'accounted' },
      { from_status: 'accounted', to_status: 'shipped' },
    ])
  })

  it('keeps historical audited orders eligible for accounting without rewriting them', async () => {
    const id = await order('audited')
    await transition(id, 'accounted')
    expect((await db.query<any>('select status from orders where id=$1', [id])).rows[0].status).toBe('accounted')
  })

  it('rejects a new review step, skipped accounting, and changes to terminal orders', async () => {
    const id = await order()
    await expect(transition(id, 'audited')).rejects.toThrow('非法状态转移')
    await expect(transition(id, 'shipped')).rejects.toThrow('非法状态转移')
    await transition(id, 'cancelled')
    await expect(transition(id, 'accounted')).rejects.toThrow('非法状态转移')
    const shipped = await order('shipped')
    await expect(transition(shipped, 'pending')).rejects.toThrow('非法状态转移')
  })

  it('blocks missing or nonpositive prices and currency changes, while allowing cancellation', async () => {
    for (const price of [null, 0, -1]) {
      const id = await order('pending', price)
      await expect(transition(id, 'accounted')).rejects.toThrow('待报价')
      await transition(id, 'cancelled')
    }
    const id = await order()
    await expect(db.query("update orders set currency='UZS' where id=$1", [id])).rejects.toThrow('币种不可修改')
    const legacy = await order('audited', null)
    await expect(transition(legacy, 'accounted')).rejects.toThrow('待报价')
    const accounted = await order('accounted', null)
    await expect(transition(accounted, 'shipped')).rejects.toThrow('待报价')
  })
})
