// @vitest-environment node
import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { resolveLedgerPrice, type LedgerPricingData } from '../supabase/functions/_shared/ledger-pricing'

const root = '10000000-0000-4000-8000-000000000001'
const sub = '10000000-0000-4000-8000-000000000002'
const caller = '30000000-0000-4000-8000-000000000001'
const product = '40000000-0000-4000-8000-000000000001'
const erp = '20000000-0000-4000-8000-000000000001'
let db: PGlite
const items = [{ product_id: product, boxes: 100, stock_level: 1, color_code: 'A' }]
const snapshot = { account: { account_name: '组' }, sub_account: { uzi_erp_customer_id: erp } }
const priceData: LedgerPricingData = {
  customers: [{ id: 1, name: '客户', account: '现金美金', check_mode: '核价' }],
  codes: [{ code: '12F' }],
  assignments: [{ id: 1, customer_id: 1, grade: '1级', country: '', table_id: 1, valid_from: '2026-01-01' }],
  tables: [{ id: 1, no: 'N01' }],
  prices: [{ table_id: 1, product: '12F', kind: '标准', value: 6.2537 }],
}
async function context(user = caller, parent = root) {
  return (
    await db.query<{ v: any }>('select ledger_price_order_context($1,$2,$3,$4::jsonb) v', [
      user,
      parent,
      sub,
      JSON.stringify(items),
    ])
  ).rows[0]!.v
}
async function quote(user = caller) {
  const c = await context(user)
  return {
    currency: 'USD',
    price_basis: 'm2',
    items: c.items.map((i: any) => {
      const price = resolveLedgerPrice(priceData, 1, i.category, i.stock_level)
      price.erp_customer_id = erp
      return { ...i, unit_price: price.unit_price, line_total: null, price_snapshot: price }
    }),
  }
}
async function create(q?: any) {
  return (
    await db.query<{ v: any }>('select create_live_customer_order($1,$2,$3,$4::jsonb,null,$5::jsonb,$6::jsonb) v', [
      caller,
      root,
      sub,
      JSON.stringify(items),
      JSON.stringify(snapshot),
      JSON.stringify(q ?? (await quote())),
    ])
  ).rows[0]!.v
}
beforeAll(async () => {
  db = new PGlite()
  const original = await readFile(
    new URL('../supabase/migrations/20261206000006_sync_ledger_inventory.sql', import.meta.url),
    'utf8',
  )
  const oldCreate = original.slice(original.indexOf('create or replace function public.create_live_customer_order('))
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select current_setting('test.actor',true)::uuid $$;
    select set_config('test.actor','${caller}',false);
    create function auth.role() returns text language sql as $$ select current_setting('request.jwt.claim.role',true) $$;
    select set_config('request.jwt.claim.role','service_role',false);
    create table accounts(id uuid primary key,parent_id uuid,uzi_erp_customer_id uuid,status text default 'active',uzi_erp_archived boolean default false,uzi_erp_category_key text);
    create table users(id uuid primary key,account_id uuid,role text,staff_disabled boolean default false);
    create table products(id uuid primary key,model text,category text,conversion_rate numeric,conversion_rate_level2 numeric,stock_group text);
    create table orders(id uuid primary key default gen_random_uuid(),order_no text,account_id uuid,sub_account_id uuid,created_by uuid,status text,remark text,customer_snapshot jsonb);
    create table order_items(id uuid primary key default gen_random_uuid(),order_id uuid,product_id uuid,boxes integer,m2_per_box numeric(10,3),stock_level integer,color_code text,unit_price numeric(18,2),m2_total numeric generated always as (boxes*m2_per_box) stored,line_total numeric(18,2) generated always as(boxes*coalesce(unit_price,0)) stored);
    create table account_products(account_id uuid,product_id uuid,is_visible boolean);
    create table customer_group_mappings(account_id uuid,customer_group text,is_active boolean);
    create table finance_ledger(id uuid primary key default gen_random_uuid(),order_id uuid,currency text default 'UZS',amount numeric);
    create function fn_generate_order_no() returns text language sql as $$ select gen_random_uuid()::text $$;
    insert into accounts values ('${root}',null,null,'active',false,'组'),('${sub}','${root}','${erp}','active',false,null);
    insert into users values('${caller}','${root}','customer',false);
    insert into products values('${product}','A1201','12F',1.44,1.08,'G');
    insert into account_products values('${root}','${product}',true);
    insert into orders(id,status) values('90000000-0000-4000-8000-000000000001','pending');
    insert into order_items(order_id,product_id,boxes,m2_per_box,stock_level,unit_price) values('90000000-0000-4000-8000-000000000001','${product}',100,1.44,1,6.25);
    ${oldCreate}
  `)
  await db.exec(
    await readFile(new URL('../supabase/migrations/20261208000004_ledger_order_pricing.sql', import.meta.url), 'utf8'),
  )
  await db.exec(
    await readFile(new URL('../supabase/migrations/20261208000005_price_by_category.sql', import.meta.url), 'utf8'),
  )
  await db.exec(`
    create table stock_colors(product_id uuid, stock_level smallint);
    create policy ap_customer_select on account_products for select using(true);
    create view v_customer_product_visibility as select * from account_products;
    alter table stock_colors enable row level security;
    create policy stock_colors_read on stock_colors for select using(true);
    grant select on stock_colors to authenticated;
    insert into stock_colors values('${product}',1),('${product}',2);
    create function catalog_customer_account() returns uuid language sql as $$select '${root}'::uuid$$;
    create function is_catalog_guest() returns boolean language sql as $$select false$$;
    create function is_admin() returns boolean language sql as $$select false$$;
    create function sync_ledger_inventory(timestamptz,jsonb) returns jsonb language sql as $$select '{}'::jsonb$$;
  `)
  await db.exec(
    await readFile(new URL('../supabase/migrations/20261214000000_stock_share.sql', import.meta.url), 'utf8'),
  )
  await db.exec(
    await readFile(new URL('../supabase/migrations/20261214000001_refresh_stock_share.sql', import.meta.url), 'utf8'),
  )
}, 30_000)
afterAll(async () => {
  await db?.close()
})

describe('真实 PostgreSQL 价格迁移与下单事务', () => {
  it('旧单保留 UZS/箱及原金额', async () => {
    const row = (
      await db.query<any>(
        'select o.currency,i.price_basis,i.line_total from orders o join order_items i on i.order_id=o.id',
      )
    ).rows[0]
    expect(row).toEqual({ currency: 'UZS', price_basis: 'box', line_total: '625.00' })
  })
  it('类别没有价格仍能创建空价订单，金额是 NULL', async () => {
    const q = await quote()
    q.items.forEach((i: any) => {
      i.unit_price = null
      i.price_snapshot.unit_price = null
      i.price_snapshot.reason = 'price_missing'
    })
    const o = await create(q)
    const row = (
      await db.query<any>('select unit_price,line_total,price_snapshot from order_items where order_id=$1', [o.id])
    ).rows[0]!
    expect(row.unit_price).toBeNull()
    expect(row.line_total).toBeNull()
    expect(row.price_snapshot.reason).toBe('price_missing')
    await expect(db.query("update orders set status='audited' where id=$1", [o.id])).rejects.toThrow('待报价')
  })
  it('无需任何价格绑定，直接按类别与面积计价，四位单价和快照原子入库', async () => {
    const o = await create()
    const row = (
      await db.query<any>(
        'select unit_price,line_total,price_basis,price_snapshot from order_items where order_id=$1',
        [o.id],
      )
    ).rows[0]!
    expect(row.unit_price).toBe('6.2537')
    expect(row.line_total).toBe('900.53')
    expect(row.price_basis).toBe('m2')
    expect(row.price_snapshot.table_no).toBe('N01')
    await expect(db.query("update order_items set price_snapshot='{}' where order_id=$1", [o.id])).rejects.toThrow(
      '不可修改',
    )
    await expect(db.query("update order_items set price_basis='box' where order_id=$1", [o.id])).rejects.toThrow(
      '不可修改',
    )
    await db.query('update order_items set unit_price=7.1234 where order_id=$1', [o.id])
    expect(
      (await db.query<any>('select price_snapshot from order_items where order_id=$1', [o.id])).rows[0]!.price_snapshot
        .unit_price,
    ).toBe(6.2537)
    await expect(
      db.query("insert into finance_ledger(order_id,currency,amount) values($1,'UZS',100)", [o.id]),
    ).rejects.toThrow('币种')
    await db.query("insert into finance_ledger(order_id,currency,amount) values($1,'USD',100)", [o.id])
  })
  it('查价后类别或面积变化，整单回滚；不依赖产品绑定', async () => {
    const q = await quote()
    await db.exec("update products set category='12J'")
    const before = (await db.query<any>('select count(*) n from orders')).rows[0]!.n
    await expect(create(q)).rejects.toThrow('已变化')
    expect((await db.query<any>('select count(*) n from orders')).rows[0]!.n).toBe(before)
    await db.exec("update products set category='12F'")
    const stale = await quote()
    await db.exec('update products set conversion_rate=1.5')
    await expect(create(stale)).rejects.toThrow('已变化')
    await db.exec('update products set conversion_rate=1.44')
  })
  it('禁止跨账户查价、隐藏商品、禁用员工和过期报价', async () => {
    await expect(context(caller, sub)).rejects.toThrow('无权')
    await db.exec('update account_products set is_visible=false')
    await expect(context()).rejects.toThrow('未分配')
    await db.exec('update account_products set is_visible=true; update users set staff_disabled=true')
    await expect(context()).rejects.toThrow('无查价权限')
    await db.exec('update users set staff_disabled=false')
    const q = await quote()
    q.items[0].price_snapshot.captured_at = '2000-01-01T00:00:00Z'
    await expect(create(q)).rejects.toThrow('已变化')
  })
  it('二级使用专门面积、匿名不能访问服务函数及旧绕行入口', async () => {
    const c = (
      await db.query<any>('select ledger_price_order_context($1,$2,$3,$4::jsonb) v', [
        caller,
        root,
        sub,
        JSON.stringify([{ ...items[0], stock_level: 2 }]),
      ])
    ).rows[0]!.v
    expect(c.items[0].m2_per_box).toBe(1.08)
    expect(
      (
        await db.query<any>(
          "select has_function_privilege('authenticated','create_unpriced_customer_order_internal(uuid,uuid,uuid,jsonb,text,jsonb)','EXECUTE') allowed",
        )
      ).rows[0]!.allowed,
    ).toBe(false)
    await db.exec("select set_config('request.jwt.claim.role','authenticated',false)")
    await expect(context()).rejects.toThrow('仅允许服务端')
    await db.exec("select set_config('request.jwt.claim.role','service_role',false)")
  })
  it('shares grade permissions across RLS, receipts, quote and order; restores custom grants after refresh', async () => {
    const sync = (sheets: unknown) =>
      db.query("select sync_inventory_and_shares(now(),'[]',$1::jsonb)", [JSON.stringify(sheets)])
    const sheet = { parents: ['组'], models: { A1201: 2 } }
    await sync([sheet])
    await db.exec('set role authenticated')
    expect((await db.query('select stock_level from stock_colors')).rows).toEqual([{ stock_level: 2 }])
    await expect(db.query('select * from ledger_stock_access')).rejects.toThrow()
    await db.exec('reset role')
    expect((await db.query("select stock_share_scope($1,array['A1201']) scope", [caller])).rows[0]).toMatchObject({
      scope: { category: '组', levels: { A1201: 2 }, manual: {} },
    })
    await expect(context()).rejects.toThrow('未分配')
    await expect(
      db.query('select create_unpriced_customer_order_internal($1,$2,$3,$4,null,$5)', [
        caller,
        root,
        sub,
        JSON.stringify(items),
        JSON.stringify(snapshot),
      ]),
    ).rejects.toThrow('未分配')
    await db.exec('update account_products set is_visible=false')
    await sync([sheet, { ...sheet, models: { A1201: 1 } }])
    expect((await create()).id).toBeTruthy()
    await sync([{ ...sheet, parents: ['其他'] }])
    await expect(context()).rejects.toThrow('未分配')
    await db.exec('update account_products set is_visible=true')
    expect((await context()).items).toHaveLength(1)
  })
})

it('delivers once per eligible customer and movement, including child logins', async () => {
  const notifications = await readFile(
    new URL('../supabase/migrations/0023_notifications.sql', import.meta.url),
    'utf8',
  )
  await db.exec(notifications.slice(0, notifications.indexOf('alter table public.notifications')))
  await db.exec(
    'alter table accounts add column legacy_retired_at timestamptz; create table ledger_inventory_sync_state(fetched_at timestamptz); insert into ledger_inventory_sync_state values (current_date);',
  )
  await db.exec(
    await readFile(new URL('../supabase/migrations/20261214000002_receipt_notifications.sql', import.meta.url), 'utf8'),
  )
  await db.query(
    "insert into users values(gen_random_uuid(),$1,'fin_customer',false),(gen_random_uuid(),$1,'customer',true),(gen_random_uuid(),$1,'admin',false)",
    [sub],
  )
  await db.query("select sync_inventory_and_shares(now(),'[]',$1::jsonb)", [
    JSON.stringify([{ parents: ['组'], models: { A1201: 2 } }]),
  ])
  const scopes = await db.query<any>("select receipt_scopes(array['A1201']) s")
  expect(scopes.rows[0].s[root].levels.A1201).toBe(2)
  const send = async (level: number, category: string, ...ids: string[]) =>
    (
      await db.query<any>('select notify_receipts(current_date,current_date,$1) n', [
        JSON.stringify([
          { parent: root, category, items: ids.map((movement) => ({ movement, model: 'A1201', level })) },
        ]),
      ])
    ).rows[0].n
  expect(await send(1, '组', '1')).toBe(0)
  expect(await send(2, 'other', '1')).toBe(0)
  expect(await send(2, '组', '1', '2')).toBe(2)
  expect(await send(2, '组', '1', '2')).toBe(0)
  expect(await send(2, '组', '3')).toBe(2)
  expect((await db.query('select * from notifications')).rows).toHaveLength(4)
})

it('reproduces legacy shipping then checks replay, accounting, quota and shared dispatch after migration', async () => {
  const original = await readFile(new URL('../supabase/migrations/0002_orders.sql', import.meta.url), 'utf8')
  await db.exec(
    original.slice(
      original.indexOf('create or replace function public.fn_ship_deduct_stock'),
      original.indexOf('execute function public.fn_ship_deduct_stock();') +
        'execute function public.fn_ship_deduct_stock();'.length,
    ),
  )
  await db.exec(`
    alter table products add column remark text, add column image_url text, add column image_urls text[], add column display_order integer;
    alter table account_products add column stock_level_1 integer, add column stock_level_2 integer;
    delete from account_products;
    insert into ledger_stock_access(category,product_id,levels) values ('组','${product}',1)
      on conflict(category,product_id) do update set levels=1;
    alter table stock_colors add column boxes integer default 100, add column color_code text default 'A';
  `)
  {
    const id = (await create()).id
    await db.query("update orders set status='accounted' where id=$1", [id])
    const ship = () => db.query("update orders set status='shipped' where id=$1", [id])
    await expect(ship()).rejects.toThrow('白名单')
  }
  for (const file of [
    '20261215000001_shared_shipping',
    '20261215000002_order_requests',
    '20261217220000_admin_order_scope',
  ]) {
    await db.exec(await readFile(new URL('../supabase/migrations/' + file + '.sql', import.meta.url), 'utf8'))
  }
  await verifyAdminScope()
  const q = await quote()
  const expected = q.items.map((line: Record<string, unknown>) => {
    const copy = { ...line }
    delete copy.price_snapshot
    return copy
  })
  const submit = async (remark = '', confirmed = expected, current = q) =>
    (
      await db.query<{ v: { id: string } }>('select submit_customer_order($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) v', [
        caller,
        root,
        sub,
        JSON.stringify(items),
        remark,
        JSON.stringify(snapshot),
        JSON.stringify(current),
        erp,
        '',
        JSON.stringify(confirmed),
      ])
    ).rows[0].v.id
  await expect(submit('', [])).rejects.toThrow('QUOTE_CHANGED')
  const rateChanged = structuredClone(q)
  rateChanged.items[0].price_snapshot.sales_rate = { per_usd: 12500, eff_date: '2026-12-10' }
  await expect(submit('', expected, rateChanged)).rejects.toThrow('QUOTE_CHANGED')
  const pendingQuote = structuredClone(q)
  pendingQuote.items[0].unit_price = null
  pendingQuote.items[0].price_snapshot.unit_price = null
  pendingQuote.items[0].price_snapshot.reason = 'pricing_unavailable'
  await db.exec('begin')
  const pendingId = await submit(
    '',
    expected.map((i: any) => ({ ...i, unit_price: null })),
    pendingQuote,
  )
  expect(
    (
      await db.query(
        'select o.status,i.unit_price,h.boxes from orders o join order_items i on i.order_id=o.id join order_stock_holds h on h.item_id=i.id where o.id=$1',
        [pendingId],
      )
    ).rows,
  ).toEqual([{ status: 'pending', unit_price: null, boxes: 100 }])
  await db.exec('savepoint before_booking')
  await expect(db.query("update orders set status='accounted' where id=$1", [pendingId])).rejects.toThrow('待报价')
  await db.exec('rollback to before_booking')
  expect((await db.query('select * from finance_ledger where order_id=$1', [pendingId])).rows).toHaveLength(0)
  await db.exec('rollback')
  const id = await submit()
  const lookup = () => db.query('select order_request_result($1) result', [erp])
  expect((await lookup()).rows).toEqual([{ result: id }])
  await db.query("select set_config('test.actor',$1,false)", [sub])
  expect((await lookup()).rows).toEqual([{ result: null }])
  await db.query("select set_config('test.actor',$1,false)", [caller])
  expect(await submit('', expected, { ...q, items: [] })).toBe(id)
  await expect(submit('changed')).rejects.toThrow('ORDER_REQUEST_CONFLICT')
  await db.exec(
    'alter table finance_ledger add column account_id uuid, add column direction varchar(8), add column memo varchar(255),add column recorded_by uuid',
  )
  await db.exec(
    await readFile(new URL('../supabase/migrations/20261215000003_finance_replay.sql', import.meta.url), 'utf8'),
  )
  const post = (amount: number, account = root) =>
    db.query("select record_order_entry($1,$2,$3,'credit',$4,'USD',null)", [erp, id, account, amount])
  await post(12.12)
  await post(12.12)
  await expect(post(13)).rejects.toThrow('ENTRY_CONFLICT')
  await expect(post(12, sub)).rejects.toThrow('ORDER_MISMATCH')
  await expect(post(12.123)).rejects.toThrow('INVALID_ENTRY')
  expect((await db.query('select * from finance_ledger where id=$1', [erp])).rows).toHaveLength(1)
  const ship = (order: string) => db.query("update orders set status='shipped' where id=$1", [order])
  await db.query("update orders set status='accounted' where id=$1", [id])

  await db.query("update orders set status='accounted' where id=$1", [id])
  expect(
    (
      await db.query(
        `select f.currency,f.amount=sum(i.line_total) exact from finance_ledger f
    join order_items i on i.order_id=f.order_id where f.order_id=$1 and direction='debit' group by f.id`,
        [id],
      )
    ).rows,
  ).toEqual([{ currency: 'USD', exact: true }])
  await expect(create()).rejects.toThrow('STOCK_SHORTAGE')
  await db.exec('update stock_colors set boxes=99 where stock_level=1')
  // Later snapshots may already include the backend invoice. Never charge stock twice.
  await ship(id)
  await ship(id)
  expect((await db.query('select * from order_stock_holds')).rows).toHaveLength(1)
  await db.exec(`
    update stock_colors set boxes=200 where stock_level=1;
    insert into accounts(id) values('${erp}');
    insert into account_products values('${erp}','${product}',true,200,100);
  `)
  const pending = async (account: string) =>
    (
      await db.query<{ id: string }>("insert into orders(account_id,status) values($1,'pending') returning id", [
        account,
      ])
    ).rows[0]!.id
  const line = (order: string, boxes: number, level = 1) =>
    db.query(
      "insert into order_items(order_id,product_id,stock_level,boxes,color_code,m2_per_box,unit_price) values($1,$2,$3,$4,'A',1.44,5)",
      [order, product, level, boxes],
    )
  const first = await pending(root)
  const second = await pending(erp)
  await expect(
    db.query(
      `insert into order_items(order_id,product_id,stock_level,boxes,color_code,m2_per_box,unit_price)
    values($1,$2,1,80,'A',1.44,5),($1,$2,1,21,'A',1.44,5)`,
      [first, product],
    ),
  ).rejects.toThrow('STOCK_SHORTAGE')
  expect((await db.query('select * from order_stock_holds where order_id=$1', [first])).rows).toHaveLength(0)
  await line(first, 80)
  await expect(line(second, 70)).rejects.toThrow('STOCK_SHORTAGE')
  await line(second, 1, 2)
  await expect(line(second, 101, 2)).rejects.toThrow('STOCK_SHORTAGE')
  await line(second, 20)
  await expect(db.query('update order_items set boxes=1 where order_id=$1', [first])).rejects.toThrow(
    'RESERVED_LINE_IMMUTABLE',
  )
  expect((await db.query('select stock_level from b2b_held_stock()')).rows).toEqual([{ stock_level: 1 }])
  await db.exec('create or replace function is_admin() returns boolean language sql as $$select true$$')
  const totals = async () =>
    (await db.query('select total_boxes_level1,total_boxes_level2 from v_products_with_colors')).rows
  expect(await totals()).toEqual([{ total_boxes_level1: 0, total_boxes_level2: 99 }])
  await db.query("update orders set status='cancelled' where id=$1", [first])
  expect(await totals()).toEqual([{ total_boxes_level1: 80, total_boxes_level2: 99 }])
  await line(second, 80)
  await expect(line(second, 1)).rejects.toThrow('STOCK_SHORTAGE')
})

// Run after reservation triggers are installed, with an independent rollback.
async function verifyAdminScope() {
  const admin = '30000000-0000-4000-8000-000000000090'
  await db.exec('begin')
  try {
    await db.exec(`
      insert into users values ('${admin}',null,'admin',false);
      update ledger_stock_access set levels=2 where category='组' and product_id='${product}';
      update stock_colors set boxes=100 where product_id='${product}' and stock_level=1;
    `)
    const priced = await quote(admin)
    expect(priced.items[0].unit_price).toBe(6.2537)
    const submitAs = (actor: string) =>
      db.query(
        `
      select submit_customer_order($1,$2,$3,$4::jsonb,null,$5::jsonb,$6::jsonb,gen_random_uuid(),'',
      (select jsonb_agg(i-'price_snapshot') from jsonb_array_elements($6::jsonb->'items') i))`,
        [actor, root, sub, JSON.stringify(items), JSON.stringify(snapshot), JSON.stringify(priced)],
      )
    await db.exec('savepoint customer_check')
    await expect(submitAs(caller)).rejects.toThrow('未分配')
    await db.exec('rollback to customer_check')
    await submitAs(admin)
    expect(
      (
        await db.query(
          `select o.sub_account_id,i.unit_price,h.boxes from orders o
      join order_items i on i.order_id=o.id join order_stock_holds h on h.item_id=i.id
      where o.created_by=$1`,
          [admin],
        )
      ).rows,
    ).toEqual([{ sub_account_id: sub, unit_price: '6.2537', boxes: 100 }])
    await db.exec('savepoint reserved')
    await expect(submitAs(admin)).rejects.toThrow('STOCK_SHORTAGE')
    await db.exec('rollback to reserved')
    await db.query('update users set staff_disabled=true where id=$1', [admin])
    await expect(context(admin)).rejects.toThrow('无查价权限')
    await db.exec('rollback to reserved')
    await expect(context()).rejects.toThrow('未分配')
  } finally {
    await db.exec('rollback')
  }
}
