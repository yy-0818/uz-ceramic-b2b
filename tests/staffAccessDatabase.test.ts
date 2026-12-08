// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

const superAdmin = 'b508fe0a-0000-0000-0000-000000000001'
const admin = '10000000-0000-0000-0000-000000000002'
const legacy = '10000000-0000-0000-0000-000000000003'
const orderClerk = '10000000-0000-0000-0000-000000000005'
const testAccount = '10000000-0000-0000-0000-000000000004'

it('isolates staff management, disables test logins, and reassigns legacy staff without granting guests writes', async () => {
  const db = new PGlite()
  const migration = await readFile(
    new URL('../supabase/migrations/20261208000001_staff_access.sql', import.meta.url),
    'utf8',
  )
  async function actAs(id: string) {
    await db.exec('reset role; set role authenticated')
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  }

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to authenticated;
      create table auth.users (id uuid primary key, email text, banned_until timestamptz,
        raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}');
      create table accounts (id uuid primary key, legacy_retired_at timestamptz);
      create table users (id uuid primary key references auth.users, account_id uuid references accounts,
        role varchar check (role in ('admin', 'checker', 'finance', 'warehouse', 'customer')), full_name text,
        is_main boolean, phone text);
      create table orders (id uuid);
      create table products (id uuid primary key, stock_group text);
      create table stock_colors (product_id uuid);
      create table chat_conversations (id uuid);
      create table chat_messages (id uuid);
      create table chat_message_recipients (id uuid);
      create table chat_conversation_members (conversation_id uuid, user_id uuid, left_at timestamptz);
      create table account_products (account_id uuid, product_id uuid, is_visible boolean,
        stock_level_1 integer, stock_level_2 integer);
      create table customer_group_mappings (account_id uuid, customer_group text);
      create view v_customer_product_visibility as
      select ap.account_id, ap.product_id, ap.is_visible, ap.stock_level_1, ap.stock_level_2, cgm.customer_group
      from account_products ap left join customer_group_mappings cgm on cgm.account_id = ap.account_id;
      create function customer_can_view_product(uuid, text) returns boolean language sql as $$select false$$;
      create function current_user_role() returns varchar language sql stable security definer as
      $$select role from public.users where id = auth.uid()$$;
      create function is_admin() returns boolean language sql stable as $$select public.current_user_role() = 'admin'$$;
      alter table users enable row level security;
      create policy users_admin_all on users using (is_admin()) with check (is_admin());
      create policy users_self_select on users for select using (id = auth.uid());
      create policy users_self_update on users for update using (id = auth.uid()) with check (id = auth.uid());
      create policy users_require_live_identity on users as restrictive to authenticated using (true);
      alter table products enable row level security;
      create policy products_read on products for select using (false);
      create policy products_admin_write on products using (is_admin()) with check (is_admin());
      alter table chat_conversation_members enable row level security;
      create policy prior_membership on chat_conversation_members using (user_id = auth.uid());
      grant insert on orders to authenticated;
      grant select, update, insert on users, products, chat_conversation_members to authenticated;
      insert into auth.users (id, email, banned_until) values
        ('${superAdmin}', 'owner@example.com', null),
        ('${admin}', 'admin@example.com', null),
        ('${legacy}', 'legacy@example.com', null),
        ('${testAccount}', 'admin@vip.com', null),
        ('${orderClerk}', 'clerk@example.com', null);
      insert into accounts values ('00000000-0000-0000-0000-000000000000', null);
      insert into users values
        ('${superAdmin}', '00000000-0000-0000-0000-000000000000', 'admin', '袁凯', false, null),
        ('${admin}', '00000000-0000-0000-0000-000000000000', 'admin', 'Admin', false, null),
        ('${legacy}', '00000000-0000-0000-0000-000000000000', 'checker', 'Former clerk', false, null),
        ('${testAccount}', '00000000-0000-0000-0000-000000000000', 'admin', 'Test', false, null),
        ('${orderClerk}', '00000000-0000-0000-0000-000000000000', 'checker', '马益', false, '+998 50 734 99 22');
      insert into products values ('${admin}', 'A');
      insert into chat_conversation_members values ('${admin}', '${legacy}', null);
    `)
    await db.exec(migration)
    const metadataMigration = await readFile(
      new URL('../supabase/migrations/20261208000002_staff_auth_metadata.sql', import.meta.url),
      'utf8',
    )
    await db.exec(metadataMigration)
    await db.exec(
      await readFile(
        new URL('../supabase/migrations/20261208000003_test_customer_accounts.sql', import.meta.url),
        'utf8',
      ),
    )
    const testCustomer = '10000000-0000-0000-0000-000000000008'
    const invitedStaff = '10000000-0000-0000-0000-000000000006'
    const customerInvite = '10000000-0000-0000-0000-000000000007'
    await db.exec(`
      insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
        ('${invitedStaff}', 'guest@example.com', '{}', '{"full_name":"Invited","phone":"123"}'),
        ('${customerInvite}', 'customer@example.com', '{}', '{"role":"admin"}');
      update auth.users set raw_app_meta_data = '{"staff_role":"guest"}' where id = '${invitedStaff}';
      insert into auth.users (id, email, raw_app_meta_data)
        values ('${testCustomer}', 'simulation@example.com', '{"staff_role":"test_customer"}');
    `)
    expect((await db.query('select role, phone from users where id = $1', [invitedStaff])).rows).toEqual([
      { role: 'guest', phone: '123' },
    ])
    expect((await db.query('select id from users where id = $1', [customerInvite])).rows).toHaveLength(0)

    await actAs(admin)
    expect((await db.query('select id from users')).rows).toEqual([{ id: admin }])
    await expect(db.query("select set_staff_role($1, 'guest')", [legacy])).rejects.toThrow('Super administrator')
    await expect(db.query('update users set is_super_admin = true where id = $1', [admin])).rejects.toThrow(
      'Cannot change profile access fields',
    )
    expect((await db.query('select id from products')).rows).toHaveLength(1)

    await actAs(orderClerk)
    expect((await db.query('select role, is_super_admin from users')).rows).toEqual([
      { role: 'admin', is_super_admin: false },
    ])

    await actAs(superAdmin)
    expect((await db.query('select id from users where staff_disabled')).rows).toEqual([{ id: testAccount }])
    await db.query("select set_staff_role($1, 'guest')", [legacy])

    await actAs(legacy)
    expect((await db.query('select role from users')).rows).toEqual([{ role: 'guest' }])
    expect((await db.query('select id from products')).rows).toHaveLength(1)
    expect((await db.query('select * from chat_conversation_members')).rows).toHaveLength(0)
    await expect(db.query("insert into products values ($1, 'B')", [legacy])).rejects.toThrow('row-level security')

    await actAs(testCustomer)
    expect((await db.query('select role from users')).rows).toEqual([{ role: 'test_customer' }])
    expect((await db.query('select id from products')).rows).toHaveLength(0)
    expect((await db.query('select current_user_role() as role')).rows).toEqual([{ role: null }])
    await expect(db.query('insert into orders (id) values ($1)', [testCustomer])).rejects.toThrow(
      'Test customers cannot create orders',
    )

    await actAs(testAccount)
    expect((await db.query('select id from products')).rows).toHaveLength(0)
    expect((await db.query('select id from users')).rows).toHaveLength(0)
  } finally {
    await db.close()
  }
})
