// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { it, expect } from 'vitest'

it('isolates child orders, enforces parent review, and rebinds login without losing history', async () => {
  const db = new PGlite()
  const [parent, child, owner, buyer, order, other, rejected, replacement] = Array.from({ length: 8 }, () =>
    crypto.randomUUID(),
  )
  const value = async (sql: string) => (await db.query<{ v: any }>('select ' + sql + ' as v')).rows[0]?.v
  try {
    await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth;
 create table auth.users(id uuid primary key,email text,banned_until timestamptz);
 create table auth.sessions(user_id uuid);
 create function auth.uid() returns uuid language sql as $$select current_setting('app.actor')::uuid$$;
 create function auth.role() returns text language sql as $$select 'service_role'::text$$;
 create table accounts(id uuid primary key,parent_id uuid,account_name text default 'A',company_name text,inn text,status text default 'active',uzi_erp_archived boolean default false,legacy_retired_at timestamptz,user_id uuid,login_email text);
 create table users(id uuid primary key,account_id uuid,role text default 'customer',staff_disabled boolean default false,is_main boolean,full_name text,updated_at timestamptz);
 create function current_user_role() returns text language sql as $$ select role from public.users where id=auth.uid() and not staff_disabled $$;
 create function current_account_id() returns uuid language sql as $$ select account_id from public.users where id=auth.uid() and not staff_disabled $$;
 create function is_admin() returns boolean language sql as $$select public.current_user_role()='admin'$$;
 create table customer_invites(id uuid primary key default gen_random_uuid(),account_id uuid,token text,status text default 'pending',created_by uuid,created_by_name text,expires_at timestamptz,used_at timestamptz,used_by uuid,auth_user_id uuid);
 create table customer_invite_auth_attempts(invite_id uuid primary key,creation_key uuid default gen_random_uuid(),login_email text);
 create table chat_message_metadata(payload jsonb);
 create table chat_conversations(subject_order_id uuid);
 create table order_attachments(order_id uuid);
 create table notifications(user_id uuid,kind text,title text,body text,link text,payload jsonb);
 create table orders(id uuid primary key,customer_snapshot jsonb,order_no text default '1',account_id uuid,sub_account_id uuid,created_by uuid,status text default 'pending',created_at timestamptz,remark text,accounted_at timestamptz,shipped_at timestamptz,currency text);
 create table order_items(order_id uuid,product_id uuid,unit_price numeric,line_total numeric,price_snapshot jsonb);
 create table products(id uuid,model text,category text,conversion_rate numeric);
 insert into accounts(id,parent_id) values('${parent}',null),('${child}','${parent}'),('${other}',null);
 insert into users(id,account_id) values('${owner}','${parent}');
 insert into auth.users(id,email) values('${owner}','owner@company.com'),('${buyer}','a@company.com'),('${replacement}','b@company.com');
 set app.actor='${owner}';
 `)
    for (const name of [
      '20261215000004_customer_access',
      '20261215000005_parent_review',
      '20261216000000_child_order_routing',
    ])
      await db.exec(await readFile(new URL('../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8'))
    await db.exec(`
      alter table accounts add column uzi_erp_category_key text;
      alter table products add column stock_group text;
      create table customer_group_mappings(account_id uuid,customer_group text,is_active boolean);
      create table ledger_stock_access(category text, product_id uuid, levels int);
      create view v_products_with_colors as select id product_id from products;
    `)
    await db.exec(await readFile('supabase/migrations/20261218000013_child_inventory.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261225000001_customer_inventory_scope.sql', 'utf8'))
    await db.exec('alter table orders add column ledger_progress jsonb')
    await db.exec(await readFile('supabase/migrations/20261218000012_daily_order_numbers.sql', 'utf8'))
    await db.exec(
      'create schema staff_access; create function staff_access.permits(text[]) returns boolean language sql as $$select true$$',
    )
    await db.exec(await readFile('supabase/migrations/20261222000001_parent_logins.sql', 'utf8'))
    const day = await value("to_char(statement_timestamp() at time zone 'Asia/Tashkent','YYYY-MM-DD')")
    expect(await value('fn_generate_order_no()')).toBe(day + '-001')
    await db.exec('begin;select fn_generate_order_no();rollback')
    expect(await value('fn_generate_order_no()')).toBe(day + '-002')
    await db.exec('update tileport_order_days set last_number=999')
    expect(await value('fn_generate_order_no()')).toBe(day + '-1000')
    expect(await value('customer_children()')).toMatchObject([
      { id: child, prices: false, balance: false, review: true },
    ])
    await expect(value(`manage_customer_access('${other}','invite')`)).rejects.toThrow()
    const invite = () => value(`manage_customer_access('${child}','invite')`)
    const old = await invite()
    await db.exec(`update users set full_name='Owner' where id='${owner}'`)
    await db.exec(
      await readFile(new URL('../supabase/migrations/20261217181000_invite_creator.sql', import.meta.url), 'utf8'),
    )
    expect(await value(`(select created_by_name from customer_invites where token='${old}')`)).toBe('Owner')
    async function bind(uid: string, email: string) {
      const code = await invite()
      expect(await value(`(select created_by_name from customer_invites where token='${code}')`)).toBe('Owner')
      const id = await value(`(select id from customer_invites where token='${code}')`)
      await value(`prepare_customer_invite('${id}','${email}')`)
      await value(`claim_customer_invite_user('${id}','${uid}','${email}')`)
      await value(`complete_customer_invite_binding('${id}','${uid}','${email}')`)
      expect(await value(`get_customer_invite_info('${code}')`)).toBeNull()
    }
    await bind(buyer, 'a@company.com')
    const change = (key: string, on: boolean, ids = [child]) =>
      value(`set_child_permissions(array['${ids.join("','")}']::uuid[],'${key}',${on})`)
    const access = () => value(`child_inventory_access('${buyer}')`)
    expect(await access()).toMatchObject({ inventory: true, reservations: false })
    await expect(change('reservations', true, [child, other])).rejects.toThrow()
    expect(await access()).toMatchObject({ reservations: false })
    await db.exec(`insert into products(id,stock_group) values(gen_random_uuid(),'G'),(gen_random_uuid(),'W');
      insert into customer_group_mappings values('${parent}','G',true);
      set app.actor='${buyer}'`)
    expect(await value('(select count(*)::int from child_orderable_inventory)')).toBe(1)
    const reportCount = () => value('(select count(*)::int from customer_report_inventory)')
    await db.exec(`update accounts set uzi_erp_category_key='贾汉' where id='${parent}';
      insert into products(id,stock_group) values(gen_random_uuid(),'private'),(gen_random_uuid(),'manual');
      insert into customer_group_mappings values('${parent}','manual',true);
      insert into ledger_stock_access select '贾汉',id,1 from products where stock_group in ('G','W');
      insert into ledger_stock_access select 'other',id,3 from products where stock_group='private';`)
    expect(await reportCount()).toBe(3)
    await db.exec(`set app.actor='${owner}'`)
    expect(await reportCount()).toBe(3)
    await db.exec(`update customer_group_mappings set is_active=false where account_id='${parent}'`)
    expect(await reportCount()).toBe(2)
    await db.exec(`update customer_group_mappings set is_active=true where account_id='${parent}'`)
    await change('inventory', false)
    await change('reservations', true)
    expect(await access()).toMatchObject({ inventory: false, reservations: true })
    await db.exec(`set app.actor='${buyer}'`)
    expect(await value('(select count(*)::int from child_orderable_inventory)')).toBe(0)
    expect(await reportCount()).toBe(0)
    await expect(change('inventory', true)).rejects.toThrow()
    await db.exec(`set app.actor='${owner}'`)
    await change('inventory', true)
    await change('reservations', false)
    await change('review', true)
    expect(await access()).toMatchObject({ inventory: true, reservations: false })
    expect(await value(`get_customer_invite_info('${old}')`)).toBeNull()
    await expect(invite()).rejects.toThrow()
    await expect(value(`manage_customer_access('${child}','reset')`)).rejects.toThrow()
    await db.exec(`set app.actor='${buyer}'; insert into orders(id,account_id,sub_account_id,created_by) values('${order}','${parent}','${child}','${buyer}'),('${rejected}','${parent}','${child}','${buyer}');
 insert into products(id) values('${other}');insert into order_items values('${order}','${other}',6,60,'{}');`)
    expect(await value(`(select count(*)::int from notifications where user_id='${owner}')`)).toBe(2)
    const price = () => value(`(select items#>>'{0,unit_price}' from child_orders where id='${order}')`)
    expect(await price()).toBeNull()
    await expect(value(`manage_customer_access('${child}','prices',true)`)).rejects.toThrow()
    await expect(value(`review_child_order('${order}',true)`)).rejects.toThrow()
    await expect(db.exec("update orders set status='accounted'")).rejects.toThrow()
    await db.exec(`set app.actor='${owner}'`)
    await value(`manage_customer_access('${child}','review',false)`)
    expect(await value('customer_children()')).toMatchObject([{ review: false }])
    await db.exec(`set app.actor='${buyer}'`)
    await expect(value(`manage_customer_access('${child}','review',false)`)).rejects.toThrow()
    const direct = crypto.randomUUID()
    await db.exec(
      `insert into orders(id,account_id,sub_account_id,created_by) values('${direct}','${parent}','${child}','${buyer}')`,
    )
    expect(await value(`(select parent_review from orders where id='${direct}')`)).toBe('not_required')
    expect(await value(`(select count(*)::int from notifications where user_id='${owner}')`)).toBe(2)
    await db.exec(`set app.actor='${owner}'`)
    await value(`manage_customer_access('${child}','review',true)`)
    await db.exec(`
      alter table orders enable row level security;
      create policy mock_staff on orders for select to authenticated using(true);
      grant select on orders, users to authenticated;
      grant usage on schema auth to authenticated;
      insert into users(id,role) values('${other}','admin');
      set app.actor='${other}'; set role authenticated;`)
    expect(await value('(select count(*)::int from orders)')).toBe(1)
    expect(await value(`(select count(*)::int from orders where id='${direct}')`)).toBe(1)
    await db.exec(`reset role; set app.actor='${owner}'`)
    await value(`review_child_order('${order}',true)`)
    await expect(value(`review_child_order('${order}',false)`)).rejects.toThrow()
    await value(`review_child_order('${rejected}',false)`)
    expect(await value(`(select status from orders where id='${rejected}')`)).toBe('cancelled')
    await db.exec(`set app.actor='${other}'; set role authenticated;`)
    expect(await value('(select count(*)::int from orders)')).toBe(2)
    expect(await value(`(select count(*)::int from orders where id='${rejected}')`)).toBe(0)
    await db.exec(`reset role; set app.actor='${owner}'`)
    await value(`manage_customer_access('${child}','prices',true)`)
    await db.exec("update users set role='admin' where id=auth.uid()")
    await value(`manage_customer_access('${child}','reset')`)
    await bind(replacement, 'b@company.com')
    await db.exec(`set app.actor='${buyer}'`)
    expect(await value('current_account_id()')).toBeNull()
    await db.exec(`set app.actor='${replacement}'`)
    expect(await price()).toBe('6')
    await expect(value(`invite_parent_logins('${parent}',2)`)).rejects.toThrow()
    await db.exec(`set app.actor='${owner}'`)
    await expect(value(`invite_parent_logins('${child}',2)`)).rejects.toThrow()
    const codes: string[] = await value(`invite_parent_logins('${parent}',2)`)
    expect(new Set(codes).size).toBe(2)
    const members = [crypto.randomUUID(), crypto.randomUUID()]
    for (const [i, uid] of members.entries()) {
      expect(await value(`get_customer_invite_info('${codes[i]}')`)).toMatchObject({ account_id: parent })
      const id = await value(`(select id from customer_invites where token='${codes[i]}')`)
      const email = 'member' + i + '@example.com'
      await db.exec(`insert into auth.users(id,email) values('${uid}','${email}')`)
      await value(`prepare_customer_invite('${id}','${email}')`)
      await value(`claim_customer_invite_user('${id}','${uid}','${email}')`)
      for (let retry = 0; retry < 2; retry++)
        expect(await value(`complete_customer_invite_binding('${id}','${uid}','${email}')`)).toMatchObject({
          account_id: parent,
          user_id: uid,
        })
      await expect(value(`prepare_customer_invite('${id}','other@example.com')`)).rejects.toThrow()
      await db.exec(`set app.actor='${uid}'`)
      expect(await value('current_account_id()')).toBe(parent)
      expect(await value('customer_children()')).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: child })]),
      )
      await db.exec(`set app.actor='${owner}'`)
    }
    expect(await value(`(select user_id from accounts where id='${parent}')`)).toBe(members[0])
    await db.exec(await readFile('supabase/migrations/20261215000002_order_requests.sql', 'utf8'))
    await db.exec(`
    create table push_jobs(device uuid,kind text);
    create table push_devices(id uuid,user_id uuid);
    create table order_changes(actor uuid,order_id uuid,request jsonb,outcome text);
    create function order_edit_history(uuid) returns jsonb language plpgsql as $$begin /* then a.account_name end */ return '[]';end$$;
    `)
    await db.exec(await readFile('supabase/migrations/20261222000002_collaboration.sql', 'utf8'))
    await db.exec(`set app.actor='${members[0]}'`)
    await value(`member_control('save',null,null,'{"name":"A","muted":["chat"]}')`)
    expect(await value("member_control('get')")).toMatchObject({ name: 'A' })
    await expect(value(`member_control('disable','${parent}','${members[1]}')`)).rejects.toThrow()

    const priceFlag = await value(`(select can_view_prices from accounts where id='${child}')`)
    await value(`checked_permissions(array['${child}'::uuid],'prices',${!priceFlag})`)
    await expect(value(`checked_permissions(array['${child}'::uuid],'prices',${!priceFlag})`)).rejects.toThrow(
      'PERMISSION_CHANGED',
    )
    await db.exec(`insert into push_devices values('${parent}','${members[0]}'),('${other}','${members[1]}');
    insert into push_jobs values('${parent}','chat'),('${other}','chat')`)
    expect(await value('(select count(*)::int from push_jobs)')).toBe(1)
    const priorOrder = crypto.randomUUID()
    const lines = '[{"product_id":"p","boxes":2}]'
    await db.exec(`insert into orders(id,account_id,sub_account_id,created_by,status) values('${priorOrder}','${parent}','${child}','${members[0]}','pending');
    insert into order_requests values('${members[0]}',gen_random_uuid(),'[null,null,${lines}]','${priorOrder}',now());
    set app.actor='${members[1]}'`)
    await expect(
      value(
        `submit_customer_order('${members[1]}','${parent}','${child}','${lines}',null,'{}','{"items":[{}]}',gen_random_uuid(),'','[{}]')`,
      ),
    ).rejects.toThrow('DUPLICATE_ORDER')
    await db.exec(`set app.actor='${owner}'`)
    await value(`member_control('disable','${parent}','${members[0]}')`)
    expect(await value(`(select user_id from accounts where id='${parent}')`)).toBe(members[1])
    await value(`member_control('enable','${parent}','${members[0]}')`)
    const pending = await value(`manage_customer_access('${parent}','invite')`)
    await value(`manage_customer_access('${parent}','reset')`)
    expect(await value(`get_customer_invite_info('${pending}')`)).toBeNull()
    expect(
      await value(
        `(select count(*)::int from users where account_id='${parent}' and role='customer' and not staff_disabled)`,
      ),
    ).toBe(0)
  } finally {
    await db.close()
  }
}, 20000)
