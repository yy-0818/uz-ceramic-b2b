// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

let db: PGlite
let migrated: Record<string, any>[]
let oldSnapshot: any
const root = '10000000-0000-4000-8000-000000000001'
const sub = '10000000-0000-4000-8000-000000000002'
const erp = '20000000-0000-4000-8000-000000000001'
const erp2 = '20000000-0000-4000-8000-000000000002'
const caller = '30000000-0000-4000-8000-000000000001'
const product = '40000000-0000-4000-8000-000000000001'
const internal = '00000000-0000-0000-0000-000000000000'
const source = (patch = {}) => ({
  id: erp,
  category: 'Old category',
  customer_name: 'Fresh customer',
  tax_number: '123456',
  account_level: 2,
  is_active: true,
  ...patch,
})
const resolve = async (rows: unknown[]) =>
  (await db.query<{ result: any[] }>('select resolve_uzi_erp_accounts($1::jsonb) as result', [JSON.stringify(rows)]))
    .rows[0]!.result
const accounts = async () => (await db.query<Record<string, any>>('select * from accounts order by id')).rows
const account = async (id: string, name: string, parent: string | null = null, external: string | null = null) =>
  db.query(
    `insert into accounts (id,parent_id,account_name,company_name,account_type,inn,address,bank,bank_account,mfo,director,uzi_erp_customer_id,uzi_erp_category_key)
  values ($1,$2,$3::text,'-','1_public','-','-','-','-','-','-',$4,case when $2::uuid is null then $3::text else null end)`,
    [id, parent, name, external],
  )
const order = async (items = [{ product_id: product, boxes: 2, stock_level: 1 }], accountId = root, userId = caller) =>
  (
    await db.query<{ result: any }>(`select create_live_customer_order($1,$2,$3,$4::jsonb,null,$5::jsonb) as result`, [
      userId,
      accountId,
      sub,
      JSON.stringify(items),
      JSON.stringify({
        account: { account_name: 'Live category' },
        sub_account: { account_name: 'Fresh customer', uzi_erp_customer_id: erp },
      }),
    ])
  ).rows[0]!.result

beforeAll(async () => {
  db = new PGlite()
  const initial = await readFile(new URL('../supabase/migrations/0001_init.sql', import.meta.url), 'utf8')
  const ddl = initial.slice(
    initial.indexOf('create table if not exists public.accounts ('),
    initial.indexOf('create index if not exists idx_accounts_parent_id'),
  )
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.role() returns text language sql as $$ select current_setting('request.jwt.claim.role', true) $$;
    create function public.is_admin() returns boolean language sql as $$ select current_setting('test.is_admin', true) = 'true' $$;
    select set_config('request.jwt.claim.role','service_role',false);
    ${ddl}
    alter table accounts add column is_main boolean not null default false;
    alter table accounts add column login_email text;
    alter table accounts add column user_id uuid;
    alter table accounts add column uzi_erp_customer_id uuid unique;
    alter table accounts add column uzi_erp_archived boolean not null default false;
    alter table accounts add column uzi_erp_category_key text;
    create table users (id uuid primary key, account_id uuid references accounts(id), role text);
    create table products (id uuid primary key, conversion_rate numeric not null, stock_group text);
    create table orders (id uuid primary key default gen_random_uuid(), order_no text unique, account_id uuid references accounts(id), sub_account_id uuid references accounts(id), created_by uuid, status text, remark text);
    create table order_items (id uuid primary key default gen_random_uuid(), order_id uuid references orders(id), product_id uuid references products(id), boxes integer, m2_per_box numeric, stock_level integer, color_code text);
    create table account_products (account_id uuid, product_id uuid, is_visible boolean);
    create table customer_group_mappings (account_id uuid, customer_group text, is_active boolean default true);
    create function fn_generate_order_no() returns text language sql as $$ select gen_random_uuid()::text $$;
    grant usage on schema public,auth to authenticated;
    grant select,insert,update,delete on all tables in schema public to authenticated;`)
  await account(internal, '_internal')
  await account(root, 'Old category')
  await account(sub, 'Historical customer', root, erp)
  await db.query('insert into orders(account_id,sub_account_id) values ($1,$2)', [root, sub])
  await db.exec(
    await readFile(new URL('../supabase/migrations/20261206000000_live_erp_customers.sql', import.meta.url), 'utf8'),
  )
  migrated = await accounts()
  oldSnapshot = (await db.query<{ customer_snapshot: any }>('select customer_snapshot from orders')).rows[0]!
    .customer_snapshot
}, 30_000)
afterAll(async () => {
  await db?.close()
})
beforeEach(async () => {
  await db.exec(
    `select set_config('request.jwt.claim.role','service_role',false); truncate accounts,users,orders,order_items,products,account_products,customer_group_mappings cascade;`,
  )
  await account(internal, '_internal')
  await account(root, 'Old category')
  await account(sub, 'ERP customer placeholder', root, erp)
  await db.query("insert into users values ($1,$2,'customer')", [caller, root])
  await db.query("insert into products values ($1,1.44,'stock-A')", [product])
})

describe('external customer identities and atomic orders (PostgreSQL)', () => {
  it('retires old customer attribute copies after freezing historical order names', () => {
    expect(migrated.find((row) => row.id === sub)).toMatchObject({
      account_name: `ERP customer ${erp}`,
      company_name: '-',
      inn: '-',
      account_type: '1_public',
    })
    expect(migrated.find((row) => row.id === root)?.uzi_erp_category_key).toBe('Old category')
    expect(oldSnapshot.sub_account.account_name).toBe('Historical customer')
    expect(migrated.find((row) => row.id === internal)?.account_name).toBe('_internal')
  })
  it('reuses stable identities on category rename and never stores live name/tax/type', async () => {
    await db.query("update accounts set login_email='orders@example.com' where id=$1", [root])
    await resolve([source({ category: 'Renamed category' })])
    await resolve([source({ category: 'Renamed again', customer_name: 'Renamed customer' })])
    expect(await accounts()).toHaveLength(3)
    const rows = await accounts()
    expect(rows.find((row) => row.id === root)).toMatchObject({
      uzi_erp_category_key: 'Renamed again',
      login_email: 'orders@example.com',
    })
    expect(rows.find((row) => row.id === sub)).toMatchObject({
      parent_id: root,
      account_name: 'ERP customer placeholder',
      inn: '-',
      account_type: '1_public',
    })
  })
  it('creates new identities automatically, handles splits and moves, and stays idempotent', async () => {
    const rows = await resolve([source(), source({ id: erp2, category: 'Second category' })])
    const other = rows.find((row) => row.uzi_erp_customer_id === erp2)!
    expect(other.account_name).toBe(`ERP customer ${erp2}`)
    await resolve([source({ category: 'Second category' }), source({ id: erp2, category: 'Second category' })])
    const again = await resolve([
      source({ category: 'Second category' }),
      source({ id: erp2, category: 'Second category' }),
    ])
    expect(again).toHaveLength(4)
    expect(again.find((row) => row.id === sub)?.parent_id).toBe(other.parent_id)
    expect(again.find((row) => row.id === root)?.uzi_erp_archived).toBe(true)
  })
  it('archives a valid empty source and restores returning customers without deleting order links', async () => {
    await db.query('insert into orders(account_id,sub_account_id) values ($1,$2)', [root, sub])
    expect((await resolve([])).every((row) => row.uzi_erp_archived)).toBe(true)
    expect((await resolve([source()])).find((row) => row.id === sub)?.uzi_erp_archived).toBe(false)
    expect((await db.query('select count(*)::int as n from orders')).rows[0]).toEqual({ n: 1 })
  })
  it('rolls back invalid and duplicate source data', async () => {
    const before = await accounts()
    for (const rows of [
      [source({ id: 'bad' })],
      [source(), source()],
      [source({ category: '' })],
      [source({ is_active: 'yes' })],
    ]) {
      await expect(resolve(rows)).rejects.toThrow()
      expect(await accounts()).toEqual(before)
    }
  })
  it('accepts stock-group catalog permissions and captures snapshot/conversion atomically', async () => {
    await resolve([source()])
    await db.query("insert into customer_group_mappings values ($1,'stock-A',true)", [root])
    const created = await order()
    expect(created.customer_snapshot.sub_account.account_name).toBe('Fresh customer')
    expect((await db.query('select boxes,m2_per_box from order_items')).rows).toEqual([
      { boxes: 2, m2_per_box: '1.44' },
    ])
  })
  it('accepts explicit product assignment and rolls back the entire order on a later invalid line', async () => {
    await resolve([source()])
    await db.query('insert into account_products values ($1,$2,true)', [root, product])
    await expect(
      order([
        { product_id: product, boxes: 1, stock_level: 1 },
        { product_id: product, boxes: 0, stock_level: 1 },
      ]),
    ).rejects.toThrow()
    expect((await db.query('select count(*)::int as n from orders')).rows[0]).toEqual({ n: 0 })
    expect((await db.query('select count(*)::int as n from order_items')).rows[0]).toEqual({ n: 0 })
    expect((await order()).status).toBe('pending')
  })
  it('rejects unavailable membership, unauthorized products, other accounts and staff without ordering rights', async () => {
    await resolve([source()])
    await expect(order()).rejects.toThrow('商品未分配')
    await expect(order(undefined, internal)).rejects.toThrow('无权为其他客户')
    await db.query("update users set role='warehouse' where id=$1", [caller])
    await expect(order()).rejects.toThrow('无下单权限')
    await db.query("update users set role='customer' where id=$1", [caller])
    await resolve([])
    await expect(order()).rejects.toThrow('客户关联已变化')
  })
  it('allows login settings and atomic main-contact choice while guarding customer master data', async () => {
    await db.exec(
      "select set_config('request.jwt.claim.role','authenticated',false); select set_config('test.is_admin','true',false)",
    )
    await db.query("update accounts set login_email='valid@example.com' where id=$1", [root])
    await db.query('select set_customer_main_contact($1,$2)', [root, sub])
    expect((await accounts()).find((row) => row.id === sub)?.is_main).toBe(true)
    await expect(db.query("update accounts set account_name='Local override' where id=$1", [sub])).rejects.toThrow(
      'UziERP',
    )
    await expect(db.query('delete from accounts where id=$1', [sub])).rejects.toThrow('不可删除')
  })
  it('denies browser RPC execution and direct order insertion', async () => {
    await db.exec('set role authenticated')
    try {
      await expect(resolve([source()])).rejects.toThrow('permission denied')
      await expect(order()).rejects.toThrow('permission denied')
      await expect(db.query('insert into orders(account_id) values ($1)', [root])).rejects.toThrow('permission denied')
      await expect(db.query('insert into order_items(boxes) values (1)')).rejects.toThrow('permission denied')
    } finally {
      await db.exec('reset role')
    }
  })
})
