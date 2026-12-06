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
        account: { account_name: 'Old category' },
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
    create table auth.users(id uuid primary key, email text,raw_user_meta_data jsonb default '{}'::jsonb,raw_app_meta_data jsonb default '{}'::jsonb);
    create function auth.role() returns text language sql as $$ select current_setting('request.jwt.claim.role', true) $$;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function public.is_admin() returns boolean language sql as $$ select current_setting('test.is_admin', true) = 'true' $$;
    select set_config('request.jwt.claim.role','service_role',false);
    ${ddl}
    alter table accounts add column is_main boolean not null default false;
    alter table accounts add column login_email text;
    alter table accounts add column user_id uuid;
    alter table accounts add column uzi_erp_customer_id uuid unique;
    alter table accounts add column uzi_erp_archived boolean not null default false;
    alter table accounts add column uzi_erp_category_key text;
    create table users (id uuid primary key references auth.users(id), account_id uuid references accounts(id), role text, is_main boolean default false, full_name text, updated_at timestamptz default now());
    alter table users enable row level security;
    create policy fixture_users_access on users for all using(true) with check(true);
    create table customer_invites (
      id uuid primary key default gen_random_uuid(), account_id uuid not null references accounts(id), token text unique not null,
      expires_at timestamptz not null, used_at timestamptz, created_by uuid, created_at timestamptz default now(),
      status text not null default 'pending', used_by uuid references auth.users(id), created_by_name text,
      check ((status = 'pending' and used_at is null) or (status = 'used' and used_at is not null) or status in ('expired','revoked'))
    );
    alter table customer_invites enable row level security;
    create policy cust_invites_admin_all on customer_invites for all using(public.is_admin()) with check(public.is_admin());
    create policy cust_invites_select_token on customer_invites for select using(true);
    create table products (id uuid primary key, conversion_rate numeric not null, stock_group text);
    create table orders (id uuid primary key default gen_random_uuid(), order_no text unique, account_id uuid references accounts(id), sub_account_id uuid references accounts(id), created_by uuid, status text, remark text, customer_snapshot jsonb, uzi_erp_customer_id uuid);
    create table order_items (id uuid primary key default gen_random_uuid(), order_id uuid references orders(id), product_id uuid references products(id), boxes integer, m2_per_box numeric, stock_level integer, color_code text);
    create table account_products (account_id uuid, product_id uuid, is_visible boolean);
    create table customer_group_mappings (account_id uuid, customer_group text, is_active boolean default true);
    create function fn_generate_order_no() returns text language sql as $$ select gen_random_uuid()::text $$;
    grant usage on schema public,auth to authenticated,anon,service_role;
    grant select on customer_invites to anon;
    grant select,insert,update,delete on all tables in schema public to authenticated;`)
  await account(internal, '_internal')
  await account(root, 'Old category')
  await account(sub, 'Historical customer', root, erp)
  await db.query('insert into orders(account_id,sub_account_id) values ($1,$2)', [root, sub])
  await db.exec(
    await readFile(new URL('../supabase/migrations/20261206000000_live_erp_customers.sql', import.meta.url), 'utf8'),
  )
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/20261206000001_customer_identity_and_order_links.sql', import.meta.url),
      'utf8',
    ),
  )
  migrated = await accounts()
  oldSnapshot = (await db.query<{ customer_snapshot: any }>('select customer_snapshot from orders')).rows[0]!
    .customer_snapshot
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/20261206000002_retire_legacy_customer_accounts.sql', import.meta.url),
      'utf8',
    ),
  )
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/20261206000003_reset_b2b_development_data.sql', import.meta.url),
      'utf8',
    ),
  )
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/20261206000004_scope_development_reset_update.sql', import.meta.url),
      'utf8',
    ),
  )
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/20261206000005_verify_customer_maintenance_role.sql', import.meta.url),
      'utf8',
    ),
  )
}, 30_000)
afterAll(async () => {
  await db?.close()
})
beforeEach(async () => {
  await db.exec(
    `select set_config('request.jwt.claim.role','service_role',false); select set_config('test.is_admin','false',false); select set_config('request.jwt.claim.sub','${caller}',false); truncate development_data_reset_runs,legacy_customer_accounts_backup,legacy_customer_retirement_batches,accounts,users,auth.users,orders,order_items,products,account_products,customer_group_mappings cascade; update customer_identity_sync_state set snapshot_started_at='-infinity';`,
  )
  await account(internal, '_internal')
  await account(root, 'Old category')
  await account(sub, 'ERP customer placeholder', root, erp)
  await db.query('insert into auth.users(id,email) values ($1,$2) on conflict(id) do nothing', [
    caller,
    'buyer@example.com',
  ])
  await db.query("insert into users(id,account_id,role) values ($1,$2,'customer')", [caller, root])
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
  it('reconciles identities without login bindings, handles splits and moves, and stays idempotent', async () => {
    await db.query('delete from users where id=$1', [caller])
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
  it('rejects an empty snapshot without archiving identities or losing order links', async () => {
    await db.query('insert into orders(account_id,sub_account_id) values ($1,$2)', [root, sub])
    const before = await accounts()
    await expect(resolve([])).rejects.toThrow('空客户列表')
    expect(await accounts()).toEqual(before)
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
    expect((await db.query('select uzi_erp_customer_id from orders')).rows).toEqual([{ uzi_erp_customer_id: erp }])
  })
  it('binds invites atomically to the exact auth user and safely replays completion', async () => {
    const invited = '30000000-0000-4000-8000-000000000002'
    const invite = '50000000-0000-4000-8000-000000000001'
    await db.query("update accounts set login_email='new@example.com' where id=$1", [root])
    await db.query('insert into auth.users(id,email) values ($1,$2)', [invited, 'new@example.com'])
    await db.query(
      "insert into customer_invites(id,account_id,token,expires_at) values ($1,$2,'once',now()+interval '7 days')",
      [invite, root],
    )
    await db.exec("select set_config('request.jwt.claim.role','service_role',false)")
    const claim = await db.query('select claim_customer_invite_user($1,$2,$3) result', [
      invite,
      invited,
      'new@example.com',
    ])
    expect(claim.rows[0]?.result.status).toBe('claimed')
    await expect(
      db.query('select claim_customer_invite_user($1,$2,$3)', [invite, caller, 'new@example.com']),
    ).rejects.toThrow()
    const completed = await db.query('select complete_customer_invite_binding($1,$2,$3) result', [
      invite,
      invited,
      'new@example.com',
    ])
    expect(completed.rows[0]?.result.status).toBe('used')
    expect(
      (await db.query('select complete_customer_invite_binding($1,$2,$3) result', [invite, invited, 'new@example.com']))
        .rows[0]?.result.status,
    ).toBe('used')
    expect((await db.query('select user_id from accounts where id=$1', [root])).rows[0]?.user_id).toBe(invited)
    expect((await db.query('select account_id,role,is_main from users where id=$1', [invited])).rows[0]).toMatchObject({
      account_id: root,
      role: 'customer',
      is_main: true,
    })
    expect((await db.query('select status,used_by from customer_invites where id=$1', [invite])).rows[0]).toMatchObject(
      {
        status: 'used',
        used_by: invited,
      },
    )
  })
  it('reserves one Auth attempt and rolls back partial invitation binding before a safe retry', async () => {
    const invited = '30000000-0000-4000-8000-000000000002'
    const invite = '50000000-0000-4000-8000-000000000001'
    await db.query("update accounts set login_email='new@example.com' where id=$1", [root])
    await db.query(
      "insert into customer_invites(id,account_id,token,expires_at) values ($1,$2,'retry',now()+interval '1 day')",
      [invite, root],
    )
    const prepared = await db.query<{ result: any }>('select prepare_customer_invite($1,$2) result', [
      invite,
      ' NEW@example.com ',
    ])
    expect(prepared.rows[0]?.result.creation_key).toBeTruthy()
    expect(
      (await db.query('select prepare_customer_invite($1,$2) result', [invite, 'new@example.com'])).rows[0]?.result,
    ).toEqual(prepared.rows[0]?.result)
    await db.query('insert into auth.users(id,email) values($1,$2)', [invited, 'new@example.com'])
    await db.query('select claim_customer_invite_user($1,$2,$3)', [invite, invited, 'new@example.com'])
    await db.exec(`create function reject_invite_profile() returns trigger language plpgsql as $$ begin raise exception 'simulated profile failure'; end $$;
      create trigger reject_invite_profile before insert on users for each row execute function reject_invite_profile();`)
    try {
      await expect(
        db.query('select complete_customer_invite_binding($1,$2,$3)', [invite, invited, 'new@example.com']),
      ).rejects.toThrow('simulated profile failure')
      expect((await db.query('select user_id from accounts where id=$1', [root])).rows[0]?.user_id).toBeNull()
      expect(
        (await db.query('select status,auth_user_id,used_at from customer_invites where id=$1', [invite])).rows[0],
      ).toEqual({ status: 'pending', auth_user_id: invited, used_at: null })
    } finally {
      await db.exec('drop trigger reject_invite_profile on users; drop function reject_invite_profile()')
    }
    expect(
      (await db.query('select complete_customer_invite_binding($1,$2,$3) result', [invite, invited, 'new@example.com']))
        .rows[0]?.result.status,
    ).toBe('used')
  })
  it('rejects revoked, expired and mismatched invitations without changing bindings', async () => {
    const invited = '30000000-0000-4000-8000-000000000002'
    const invite = '50000000-0000-4000-8000-000000000001'
    await db.query("update accounts set login_email='new@example.com' where id=$1", [root])
    await db.query('insert into auth.users(id,email) values($1,$2)', [invited, 'new@example.com'])
    await db.query(
      "insert into customer_invites(id,account_id,token,expires_at) values ($1,$2,'rejected',now()+interval '1 day')",
      [invite, root],
    )
    await expect(
      db.query('select claim_customer_invite_user($1,$2,$3)', [invite, invited, 'other@example.com']),
    ).rejects.toThrow('邮箱')
    for (const state of ['revoked', 'expired']) {
      await db.query('update customer_invites set status=$1 where id=$2', [state, invite])
      await expect(db.query('select prepare_customer_invite($1,$2)', [invite, 'new@example.com'])).rejects.toThrow(
        '已过期',
      )
      await expect(
        db.query('select claim_customer_invite_user($1,$2,$3)', [invite, invited, 'new@example.com']),
      ).rejects.toThrow('已过期')
    }
    await db.query("update customer_invites set status='pending',expires_at=now()-interval '1 second' where id=$1", [
      invite,
    ])
    await expect(
      db.query('select claim_customer_invite_user($1,$2,$3)', [invite, invited, 'new@example.com']),
    ).rejects.toThrow('已过期')
    expect((await db.query('select user_id from accounts where id=$1', [root])).rows[0]?.user_id).toBeNull()
  })
  it('preserves login membership on splits, merges, missing customers and category-name collisions', async () => {
    await db.query("update accounts set login_email='buyer@example.com' where id=$1", [root])
    for (const rows of [[source(), source({ id: erp2 })], [source({ id: erp2, category: 'Other' })]]) {
      const before = await accounts()
      await expect(resolve(rows)).rejects.toThrow('登录客户组')
      expect(await accounts()).toEqual(before)
    }
    const otherParent = '10000000-0000-4000-8000-000000000003'
    const otherSub = '10000000-0000-4000-8000-000000000004'
    await account(otherParent, 'Other')
    await account(otherSub, 'Other customer', otherParent, erp2)
    const before = await accounts()
    await expect(resolve([source({ category: 'Other' }), source({ id: erp2, category: 'Other' })])).rejects.toThrow(
      '登录客户组',
    )
    expect(await accounts()).toEqual(before)
    await db.query('update accounts set parent_id=$1 where id=$2', [root, otherSub])
    const beforeSplit = await accounts()
    await expect(resolve([source(), source({ id: erp2, category: 'Split' })])).rejects.toThrow('登录客户组')
    expect(await accounts()).toEqual(beforeSplit)
  })
  it('does not silently archive a login-bound legacy group with no ERP-linked children', async () => {
    await db.query('update accounts set uzi_erp_customer_id=null where id=$1', [sub])
    const before = await accounts()
    await expect(resolve([source({ category: 'Other' })])).rejects.toThrow('登录客户组')
    expect(await accounts()).toEqual(before)
  })
  it('rejects stale sync batches and commits the sync marker only on success', async () => {
    const newer = new Date(Date.now() - 1000).toISOString()
    const older = new Date(Date.now() - 2000).toISOString()
    await db.query('select sync_uzi_erp_customer_identities($1::jsonb,$2)', [JSON.stringify([source()]), newer])
    const before = await accounts()
    await expect(
      db.query('select sync_uzi_erp_customer_identities($1::jsonb,$2)', [
        JSON.stringify([source({ category: 'Stale' })]),
        older,
      ]),
    ).rejects.toThrow('快照已过时')
    expect(await accounts()).toEqual(before)
    await expect(
      db.query('select sync_uzi_erp_customer_identities($1::jsonb,$2)', ['[]', new Date().toISOString()]),
    ).rejects.toThrow('空客户列表')
    expect(
      (await db.query('select snapshot_started_at from customer_identity_sync_state')).rows[0]?.snapshot_started_at,
    ).toEqual(new Date(newer))
  })
  it('limits anonymous invite lookup to the exact token and hides invitation credentials', async () => {
    const invite = '50000000-0000-4000-8000-000000000001'
    await db.query("update accounts set login_email='buyer@example.com' where id=$1", [root])
    await db.query(
      "insert into customer_invites(id,account_id,token,expires_at) values($1,$2,'unguessable',now()+interval '1 day')",
      [invite, root],
    )
    await db.exec('set role anon')
    try {
      const visible = (await db.query('select get_customer_invite_info($1) result', ['unguessable'])).rows[0]?.result
      expect(visible).toMatchObject({ account_id: root, login_email: 'buyer@example.com' })
      expect(visible).not.toHaveProperty('token')
      expect((await db.query('select get_customer_invite_info($1) result', ['wrong'])).rows[0]?.result).toBeNull()
      expect((await db.query('select token from customer_invites')).rows).toEqual([])
      await expect(db.query('select * from customer_invite_auth_attempts')).rejects.toThrow('permission denied')
    } finally {
      await db.exec('reset role')
    }
  })
  it('keeps the historical ERP identity and display snapshot stable after regrouping', async () => {
    await resolve([source()])
    await db.query("insert into customer_group_mappings values ($1,'stock-A',true)", [root])
    const created = await order()
    await db.query('delete from users where id=$1', [caller])
    await resolve([source({ category: 'Other', customer_name: 'Renamed' })])
    const after = (await db.query('select uzi_erp_customer_id,customer_snapshot from orders where id=$1', [created.id]))
      .rows[0]
    expect(after?.uzi_erp_customer_id).toBe(erp)
    expect(after?.customer_snapshot).toEqual(created.customer_snapshot)
    await expect(db.query('update orders set uzi_erp_customer_id=$1 where id=$2', [erp2, created.id])).rejects.toThrow(
      '历史订单',
    )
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
    await db.query('update accounts set uzi_erp_archived=true where id=$1', [sub])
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
  it('retires the old customer library with private backups while preserving staff and order history', async () => {
    const admin = '30000000-0000-4000-8000-000000000003'
    await db.query('insert into auth.users(id,email) values($1,$2)', [admin, 'staff@example.com'])
    await db.query("insert into users(id,account_id,role) values($1,$2,'admin')", [admin, internal])
    await db.query("update accounts set login_email='buyer@example.com' where id=$1", [root])
    await db.query("insert into customer_group_mappings values($1,'stock-A',true)", [root])
    await db.query('insert into account_products values($1,$2,true)', [root, product])
    await db.query(
      "insert into customer_invites(account_id,token,expires_at) values($1,'retire-me',now()+interval '1 day')",
      [root],
    )
    const before = await order()
    const result = (await db.query('select retire_legacy_b2b_customer_accounts() result')).rows[0]?.result
    expect(result).toMatchObject({ retired_accounts: 2, retired_customer_logins: 1, preserved_orders: 1 })
    const after = (await db.query('select * from orders where id=$1', [before.id])).rows[0]
    expect(after).toMatchObject({
      account_id: root,
      sub_account_id: sub,
      uzi_erp_customer_id: erp,
      customer_snapshot: before.customer_snapshot,
    })
    const retired = (await accounts()).filter((a) => a.id !== internal)
    expect(
      retired.every(
        (a) =>
          a.legacy_retired_at &&
          a.uzi_erp_archived &&
          a.status === 'inactive' &&
          !a.uzi_erp_customer_id &&
          !a.login_email &&
          !a.user_id,
      ),
    ).toBe(true)
    expect((await db.query('select count(*)::int n from legacy_customer_accounts_backup')).rows[0]?.n).toBe(2)
    expect(
      (
        await db.query(
          'select account_snapshot,user_snapshots,auth_identity_snapshots from legacy_customer_accounts_backup where account_id=$1',
          [root],
        )
      ).rows[0],
    ).toMatchObject({
      account_snapshot: { login_email: 'buyer@example.com' },
      user_snapshots: [{ id: caller }],
      auth_identity_snapshots: [{ id: caller, email: 'buyer@example.com' }],
    })
    expect((await db.query('select is_active from customer_group_mappings')).rows[0]?.is_active).toBe(false)
    expect((await db.query('select is_visible from account_products')).rows[0]?.is_visible).toBe(false)
    expect((await db.query('select status from customer_invites')).rows[0]?.status).toBe('revoked')
    expect((await db.query('select id,role,account_id from users where id=$1', [admin])).rows[0]).toEqual({
      id: admin,
      role: 'admin',
      account_id: internal,
    })
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [admin])
    expect((await db.query('select current_user_role() role,current_account_id() account_id')).rows[0]).toEqual({
      role: 'admin',
      account_id: internal,
    })
  })
  it('rebuilds clean ERP identities and never revives old UUID/category/login/stock associations', async () => {
    await db.query("update accounts set login_email='buyer@example.com' where id=$1", [root])
    await db.query('select retire_legacy_b2b_customer_accounts()')
    const rows = await resolve([source()])
    expect(rows).toHaveLength(2)
    expect(rows.every((a) => ![root, sub].includes(a.id))).toBe(true)
    const fresh = rows.find((a) => a.uzi_erp_customer_id === erp)
    expect(fresh?.parent_id).not.toBe(root)
    expect(rows.every((a) => !a.legacy_retired_at && !a.login_email && !a.user_id)).toBe(true)
    expect(
      (await db.query('select count(*)::int n from customer_group_mappings where account_id=$1', [fresh?.parent_id]))
        .rows[0]?.n,
    ).toBe(0)
    const again = (await db.query('select retire_legacy_b2b_customer_accounts() result')).rows[0]?.result
    expect(again?.already_completed).toBe(true)
    expect((await resolve([source()])).map((a) => a.id).sort()).toEqual(rows.map((a) => a.id).sort())
  })
  it('blocks old customer JWTs from reactivating their profile or retired identities', async () => {
    await db.query('select retire_legacy_b2b_customer_accounts()')
    expect((await db.query('select current_user_role() role,current_account_id() account_id')).rows[0]).toEqual({
      role: null,
      account_id: null,
    })
    await db.exec("select set_config('request.jwt.claim.role','authenticated',false); set role authenticated")
    try {
      expect(
        (await db.query("update users set account_id=$1,role='admin' where id=$2 returning id", [internal, caller]))
          .rows,
      ).toEqual([])
      await expect(db.query('update accounts set legacy_retired_at=null where id=$1', [root])).rejects.toThrow(
        '永久停用',
      )
      await expect(db.query('select * from legacy_customer_accounts_backup')).rejects.toThrow('permission denied')
      await expect(db.query('select retire_legacy_b2b_customer_accounts()')).rejects.toThrow('permission denied')
    } finally {
      await db.exec('reset role')
    }
    expect((await db.query('select role,account_id from users where id=$1', [caller])).rows[0]).toEqual({
      role: 'customer',
      account_id: root,
    })
  })
  it('refuses retirement if an internal employee is unexpectedly attached to a customer account', async () => {
    await db.query("update users set role='admin' where id=$1", [caller])
    const before = await accounts()
    await expect(db.query('select retire_legacy_b2b_customer_accounts()')).rejects.toThrow('保护员工账号')
    expect(await accounts()).toEqual(before)
    expect((await db.query('select count(*)::int n from legacy_customer_retirement_batches')).rows[0]?.n).toBe(0)
  })
  it('explicitly resets development business data, retaining only staff and pending Auth cleanup IDs', async () => {
    const admin = '30000000-0000-4000-8000-000000000003'
    await db.query('insert into auth.users(id,email) values($1,$2)', [admin, 'staff@example.com'])
    await db.query("insert into users(id,account_id,role) values($1,$2,'admin')", [admin, internal])
    const staffBefore = (await db.query('select * from users where id=$1', [admin])).rows[0]
    await db.query("insert into customer_group_mappings values($1,'stock-A',true)", [root])
    await db.query('insert into account_products values($1,$2,true)', [root, product])
    await order()
    await db.query('select retire_legacy_b2b_customer_accounts()')
    await db.query(
      "insert into legacy_customer_retirement_batches(id,stats) values('unrelated-batch','{\"keep\":true}'::jsonb)",
    )
    const result = (
      await db.query('select reset_b2b_development_data($1) result', ['RESET_B2B_DEVELOPMENT_DATA_20261206000003'])
    ).rows[0]?.result
    expect(result.auth_user_ids).toEqual([caller])
    expect(
      (await db.query("select stats from legacy_customer_retirement_batches where id='unrelated-batch'")).rows[0]
        ?.stats,
    ).toEqual({ keep: true })
    expect(result.preserved_staff_ids).toEqual([admin])
    expect(result.cleared_tables).toMatchObject({ orders: 1, products: 1, legacy_customer_accounts_backup: 2 })
    expect((await accounts()).map((a) => a.id)).toEqual([internal])
    for (const table of [
      'orders',
      'order_items',
      'products',
      'account_products',
      'customer_group_mappings',
      'customer_invites',
      'legacy_customer_accounts_backup',
    ]) {
      expect((await db.query(`select count(*)::int n from ${table}`)).rows[0]?.n).toBe(0)
    }
    expect((await db.query('select * from users')).rows).toEqual([staffBefore])
    expect((await db.query('select id from auth.users where id=$1', [caller])).rows).toHaveLength(1)
    // The provider phase can now hard-delete this customer without business FK conflicts.
    await db.query('delete from auth.users where id=$1', [caller])
    expect((await db.query('select id from auth.users')).rows).toEqual([{ id: admin }])
  })
  it('never wipes newly connected data when the one-time development reset is replayed', async () => {
    const admin = '30000000-0000-4000-8000-000000000003'
    await db.query('insert into auth.users(id,email) values($1,$2)', [admin, 'staff@example.com'])
    await db.query("insert into users(id,account_id,role) values($1,$2,'admin')", [admin, internal])
    const confirmation = 'RESET_B2B_DEVELOPMENT_DATA_20261206000003'
    await db.query('select reset_b2b_development_data($1)', [confirmation])
    const fresh = await resolve([source()])
    await db.query("insert into products values($1,1.44,'new-source')", [product])
    const replay = (await db.query('select reset_b2b_development_data($1) result', [confirmation])).rows[0]?.result
    expect(replay.already_reset).toBe(true)
    expect((await resolve([source()])).map((a) => a.id).sort()).toEqual(fresh.map((a) => a.id).sort())
    expect((await db.query('select count(*)::int n from products')).rows[0]?.n).toBe(1)
  })
  it('requires explicit development confirmation, a preserved admin and service-only execution', async () => {
    const before = await accounts()
    await expect(db.query('select reset_b2b_development_data($1)', ['yes'])).rejects.toThrow('明确确认')
    await expect(
      db.query('select reset_b2b_development_data($1)', ['RESET_B2B_DEVELOPMENT_DATA_20261206000003']),
    ).rejects.toThrow('管理员')
    expect(await accounts()).toEqual(before)
    expect((await db.query('select count(*)::int n from development_data_reset_runs')).rows[0]?.n).toBe(0)
    await db.exec('set role authenticated')
    try {
      await expect(
        db.query('select reset_b2b_development_data($1)', ['RESET_B2B_DEVELOPMENT_DATA_20261206000003']),
      ).rejects.toThrow('permission denied')
    } finally {
      await db.exec('reset role')
    }
  })
  it('authorizes maintenance only through the verified service database role', async () => {
    expect((await db.query('select authorize_customer_directory_maintenance() allowed')).rows[0]?.allowed).toBe(true)
    await db.exec("select set_config('request.jwt.claim.role','authenticated',false)")
    expect((await db.query('select authorize_customer_directory_maintenance() allowed')).rows[0]?.allowed).toBe(false)
    await db.exec('set role authenticated')
    try {
      await expect(db.query('select authorize_customer_directory_maintenance()')).rejects.toThrow('permission denied')
    } finally {
      await db.exec('reset role')
    }
  })
})
