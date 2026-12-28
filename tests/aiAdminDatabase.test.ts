import { PGlite } from '@electric-sql/pglite'
import { readFile, readdir } from 'node:fs/promises'
import { it } from 'vitest'
it('allows eligible staff only, preserves management rights and enforces rolling per-user limits', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
 create function auth.uid() returns uuid language sql as $$select current_setting('request.jwt.claim.sub')::uuid$$;
 create table accounts(id uuid primary key default gen_random_uuid(), legacy_retired_at timestamptz, status text default 'active');
 create table users(id uuid primary key default gen_random_uuid(),role text,staff_disabled boolean default false,is_super_admin boolean default false,
 account_id uuid,is_clerk boolean default false,staff_permissions text[],full_name text);
 create function public.is_test_customer() returns boolean language sql as $$select exists(select from public.users where id=auth.uid() and role='test_customer' and not staff_disabled)$$;
 create function public.tp_customer_ai_enabled(who uuid) returns boolean language sql as $$select exists(select from public.users where id=who and role='customer' and not staff_disabled)$$;
 create table products(id uuid);
 create table tp_tile_visual(product_id uuid,photo text,gallery text[],tags jsonb,overrides jsonb);
 alter table tp_tile_visual enable row level security;
 insert into accounts default values;
 insert into users(role,account_id)select unnest(array['customer','admin','test_customer','guest']),id from accounts;`)
    await db.exec(await readFile('supabase/migrations/20261227221600_ai_pilot.sql', 'utf8'))
    const dir = 'supabase/migrations/'
    const files = await readdir(dir)
    for (const suffix of ['_admin_ai_limits.sql', '_general_ai_chat.sql']) {
      const migration = files.find((x) => x.endsWith(suffix))
      if (!migration) throw Error('missing migration ' + suffix)
      await db.exec(await readFile(dir + migration, 'utf8'))
    }
    await db.exec(`do $$
 declare a uuid:=(select id from users where role='admin');c uuid:=(select id from users where role='customer');t uuid:=(select id from users where role='test_customer');
 begin
 if has_function_privilege('authenticated','tp_ai_actor(uuid)','execute') or has_function_privilege('anon','tp_admin_ai_catalog()','execute') or has_function_privilege('authenticated','tp_ai_charge(uuid,uuid,integer,integer)','execute') then raise exception 'unsafe permissions';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 if public.tp_ai_session() is distinct from 'admin' then raise exception 'staff access';end if;
 begin perform public.tp_ai_access('enable','',t);raise exception 'management privilege';exception when insufficient_privilege then null;end;
 update users set staff_permissions=array['chat'] where id=a;
 if public.tp_ai_session() is distinct from 'general' then raise exception 'chat only';end if;
 begin perform public.tp_admin_ai_catalog();raise exception 'chat-only stock access';exception when insufficient_privilege then null;end;
 begin perform public.tp_ai_access('enable','',t);raise exception 'chat-only management access';exception when insufficient_privilege then null;end;
 if public.tp_ai_charge(a,gen_random_uuid()) is distinct from 'reserved' then raise exception 'chat-only quota';end if;
 update accounts set status='disabled';
 if public.tp_ai_session() is not null then raise exception 'inactive account';end if;
 update accounts set status='active',legacy_retired_at=now();
 if public.tp_ai_charge(a,gen_random_uuid()) is distinct from 'denied' then raise exception 'retired account';end if;
 update accounts set legacy_retired_at=null;
 update users set staff_disabled=true where id=a;
 if public.tp_ai_session() is not null then raise exception 'disabled chat only';end if;
 update users set staff_disabled=false where id=a;
 update users set staff_permissions=array['chat'] where role='guest';
 if public.tp_ai_actor((select id from users where role='guest')) is not null then raise exception 'guest';end if;
 update users set staff_permissions=array['inventory'] where id=a;
 if public.tp_ai_session() is not null then raise exception 'inventory only';end if;
 update users set staff_permissions=array['chat','inventory'] where id=a;
 if public.tp_ai_session() is distinct from 'admin' then raise exception 'inventory and chat';end if;
 update users set is_clerk=true where id=a;
 if public.tp_ai_session() is distinct from 'general' then raise exception 'clerk with inventory';end if;
 begin perform public.tp_admin_ai_catalog();raise exception 'clerk stock access';exception when insufficient_privilege then null;end;
 update users set staff_permissions=array['chat'] where id=a;
 if public.tp_ai_session() is distinct from 'general' then raise exception 'clerk with chat only';end if;
 update users set staff_permissions=array['catalog','inventory'] where id=a;
 if public.tp_ai_charge(a,gen_random_uuid()) is distinct from 'denied' then raise exception 'clerk without chat';end if;
 update users set staff_permissions=null where id=a;
 if public.tp_ai_session() is not null then raise exception 'clerk without explicit grant';end if;
 update users set is_clerk=false,is_super_admin=true,staff_disabled=true where id=a;
 if public.tp_ai_session() is not null then raise exception 'disabled';end if;
 update users set staff_disabled=false where id=a;
 if not(public.tp_ai_access() ? 'pilots') then raise exception 'dashboard';end if;
 if public.tp_ai_actor(c) is distinct from 'customer' then raise exception 'customer access';end if;
 insert into tp_ai_pilot(user_id)values(t);
 if public.tp_ai_actor(t) is distinct from 'test' then raise exception 'test access';end if;
 update tp_ai_pilot set waiting_since=now() where user_id=t;
 if public.tp_ai_actor(t) is not null then raise exception 'handoff';end if;
 for i in 1..12 loop
  if public.tp_ai_charge(c,gen_random_uuid())<>'reserved' then raise exception 'minute early'; end if;
 end loop;
 if public.tp_ai_charge(c,gen_random_uuid())<>'limit' then raise exception 'minute cap';end if;
 if public.tp_ai_charge(a,gen_random_uuid())<>'reserved' then raise exception 'account isolation';end if;
 update tp_ai_meter set at_time=now()-interval '2 minutes' where uid=c;
 insert into tp_ai_meter(request_id,uid,at_time)select gen_random_uuid(),c,now()-interval '2 hours' from generate_series(1,137);
 if public.tp_ai_charge(c,gen_random_uuid())<>'reserved' then raise exception 'day early';end if;
 if public.tp_ai_charge(c,gen_random_uuid())<>'limit' then raise exception 'day cap';end if;
 update tp_ai_meter set at_time=now()-interval '25 hours' where uid=c;
 if public.tp_ai_charge(c,gen_random_uuid())<>'reserved' then raise exception 'day reset';end if;
 update tp_ai_meter set units=950000000 where uid=a;
 if public.tp_ai_charge(c,gen_random_uuid())<>'budget' then raise exception 'shared cap';end if;
 end$$;`)
  } finally {
    await db.close()
  }
}, 30000)
