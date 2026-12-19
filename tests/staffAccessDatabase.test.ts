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
      create table orders (id uuid,status text);
      create table notifications(kind text);
      create table push_jobs(device uuid,kind text);
      create table push_devices(id uuid,user_id uuid);
      create function push_category(text) returns text language sql as $$select $1$$;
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
    await db.exec(
      'create schema storage;create table storage.objects(bucket_id text);alter table storage.objects enable row level security',
    )
    await db.exec(
      await readFile(new URL('../supabase/migrations/20261219140000_staff_permissions.sql', import.meta.url), 'utf8'),
    )
    await db.exec('create publication supabase_realtime')
    await db.exec(
      await readFile(new URL('../supabase/migrations/20261219160000_live_staff_access.sql', import.meta.url), 'utf8'),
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
    await db.exec(
      `reset role; insert into push_devices values ('${admin}','${admin}');insert into push_jobs values ('${admin}','order_status')`,
    )
    await actAs(superAdmin)
    await db.query("update users set staff_permissions='{products}' where id=$1", [admin])
    await db.exec(`reset role; insert into push_jobs values ('${admin}','order_status')`)
    expect((await db.query('select * from push_jobs')).rows).toHaveLength(0)
    await actAs(admin)
    expect((await db.query('select user_id,revision::int from staff_access_revision')).rows).toEqual([
      { user_id: admin, revision: 1 },
    ])
    await expect(db.query('update staff_access_revision set revision=100')).rejects.toThrow()
    await expect(db.query('update users set staff_permissions=null where id=$1', [admin])).rejects.toThrow(
      'Super administrator',
    )
    expect(
      (await db.query("select staff_access.permits('{images}') as edit, staff_access.permits('{products}') as view"))
        .rows,
    ).toEqual([{ edit: false, view: true }])
    expect((await db.query("update products set stock_group='B' returning id")).rows).toHaveLength(0)
    await actAs(superAdmin)
    await db.query("select set_staff_role($1, 'guest')", [legacy])
    await expect(db.query("update users set staff_permissions='{checkout}' where id=$1", [legacy])).rejects.toThrow()
    await db.query("update users set staff_permissions='{inventory}' where id=$1", [legacy])
    await actAs(legacy)
    expect((await db.query('select user_id,revision::int from staff_access_revision')).rows).toEqual([
      { user_id: legacy, revision: 2 },
    ])
    expect((await db.query('select id from products')).rows).toHaveLength(0)
    await actAs(superAdmin)
    await db.query('update users set staff_permissions=null where id=$1', [legacy])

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
    await db.exec(`
      reset role;
      alter table auth.users add phone text;
      create table auth.sessions(user_id uuid);
      insert into auth.sessions values ('${testCustomer}');
      alter table users add created_at timestamptz default now();
      alter table products add model text, add category text,add conversion_rate numeric,add conversion_rate_level2 numeric,
        add image_url text, add image_urls text[], add display_order int;
      alter table stock_colors add stock_level smallint, add boxes int, add color_code text, add boxes_per_pallet int;
      create table ledger_stock_access(product_id uuid,category text,levels int);
      create table order_stock_holds(product_id uuid,stock_level smallint,color_code text,boxes int,cancelled_at timestamptz,backend_reference text);
      insert into ledger_stock_access values ('${admin}','Retail',1);
      insert into stock_colors values ('${admin}',1,12,'A',5),('${admin}',2,20,'B',5);
      insert into order_stock_holds values ('${admin}',1,'A',2,null,null);
    `)
    await db.exec(
      await readFile(new URL('../supabase/migrations/20261217190000_managed_accounts.sql', import.meta.url), 'utf8'),
    )
    await actAs(admin)
    for (const sql of [
      'select managed_accounts(false)',
      "select set_test_scope($1,'Retail')",
      'select remove_managed_account($1)',
    ]) {
      await expect(db.query(sql, sql.includes('$1') ? [testCustomer] : [])).rejects.toThrow()
    }
    await actAs(testCustomer)
    expect((await db.query('select test_stock_catalog() demo')).rows).toEqual([{ demo: { demo: true } }])
    await actAs(superAdmin)
    expect((await db.query("select managed_accounts(true)->'members'->0->>'email' login")).rows).toEqual([
      { login: 'simulation@example.com' },
    ])
    await expect(db.query('select remove_managed_account($1)', [superAdmin])).rejects.toThrow()
    await expect(db.query("select set_test_scope($1,'Unknown')", [testCustomer])).rejects.toThrow()
    await db.query("select set_test_scope($1,'Retail')", [testCustomer])
    await actAs(testCustomer)
    expect((await db.query('select test_stock_catalog() catalog')).rows).toMatchObject([
      {
        catalog: {
          models: [{ total_boxes_level1: 10, total_boxes_level2: 0, colors: [{ color_code: 'A', boxes: 10 }] }],
        },
      },
    ])
    await actAs(superAdmin)
    await db.exec(`reset role; insert into ledger_stock_access values ('${admin}','Export',3)`)
    await db.exec(
      await readFile(
        new URL('../supabase/migrations/20261217210000_multiple_test_scopes.sql', import.meta.url),
        'utf8',
      ),
    )
    await actAs(admin)
    await expect(db.query("select set_test_scopes($1,array['Retail'])", [testCustomer])).rejects.toThrow()
    await actAs(superAdmin)
    expect((await db.query("select managed_accounts(true)->'members'->0->'scopes' scopes")).rows).toEqual([
      { scopes: ['Retail'] },
    ])
    await db.query("select set_test_scopes($1,array['Retail','Export'])", [testCustomer])
    await expect(db.query("select set_test_scopes($1,array['Unknown'])", [testCustomer])).rejects.toThrow()
    await actAs(testCustomer)
    expect((await db.query('select test_stock_catalog() catalog')).rows).toMatchObject([
      { catalog: { models: [{ total_boxes_level1: 10, total_boxes_level2: 20 }] } },
    ])
    await actAs(superAdmin)
    await db.query('select set_test_scopes($1,array[]::text[])', [testCustomer])
    await actAs(testCustomer)
    expect((await db.query('select test_stock_catalog() demo')).rows).toEqual([{ demo: { demo: true } }])
    await actAs(superAdmin)
    await db.query('select remove_managed_account($1)', [testCustomer])
    await db.query('select remove_managed_account($1)', [legacy])
    await actAs(testCustomer)
    await expect(db.query('select test_stock_catalog()')).rejects.toThrow()
    await db.exec('reset role')
    expect((await db.query('select * from auth.sessions')).rows).toHaveLength(0)
    expect(
      (await db.query('select id from auth.users where id=$1 and banned_until>now()', [testCustomer])).rows,
    ).toHaveLength(1)
  } finally {
    await db.close()
  }
})
