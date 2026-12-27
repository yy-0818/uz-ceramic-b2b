import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { it, expect } from 'vitest'
it('gates test users, pauses on handoff and reserves charges before dispatch', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create role anon; create role authenticated;create role service_role; create schema auth;
 create function auth.uid() returns uuid language sql as $$ select current_setting('request.jwt.claim.sub')::uuid $$;
 create table users(id uuid primary key default gen_random_uuid(),role text,staff_disabled boolean default false,is_super_admin boolean default false);
 create function public.is_test_customer() returns boolean language sql as $$select exists(select from public.users where id=auth.uid() and role='test_customer' and not staff_disabled)$$;
 insert into users(role) values ('test_customer'),('customer');`)
    await db.exec(await readFile('supabase/migrations/20261227221600_ai_pilot.sql', 'utf8'))
    await db.exec("insert into tp_ai_pilot(user_id) select id from public.users where role='test_customer'")
    await db.exec(`begin;
do $$
declare a uuid:=(select user_id from public.tp_ai_pilot limit 1); r uuid:=gen_random_uuid(); other uuid;
begin
if has_function_privilege('authenticated','public.tp_ai_charge(uuid,uuid,integer,integer)','EXECUTE') or has_table_privilege('authenticated','public.tp_ai_meter','SELECT') or has_function_privilege('anon','public.tp_ai_access(text,text,uuid)','EXECUTE') then raise exception 'unsafe grants';end if;
for other in select id from public.users where role in ('customer','test_customer') and id<>a limit 30 loop
 perform set_config('request.jwt.claim.sub',other::text,true);
 begin perform public.tp_ai_access();raise exception 'wrong access';exception when insufficient_privilege then null;end;
 if public.tp_ai_charge(other,gen_random_uuid())<>'denied' then raise exception 'wrong charge';end if;
end loop;
perform set_config('request.jwt.claim.sub',a::text,true);
if public.tp_ai_access()->>'allowed'<>'true' then raise exception 'not allowed';end if;
perform public.tp_ai_access('handoff','test');
if public.tp_ai_charge(a,r)<>'denied' then raise exception 'handoff';end if;
perform public.tp_ai_access('resume');
if public.tp_ai_charge(a,r)<>'reserved' then raise exception 'reserve';end if;
if public.tp_ai_charge(a,r)<>'duplicate' then raise exception 'duplicate';end if;
perform public.tp_ai_charge(a,r,208,37);
if (select units from public.tp_ai_meter where request_id=r)<>393 then raise exception 'cost';end if;
update public.tp_ai_meter set units=950000000 where request_id=r;
if public.tp_ai_charge(a,gen_random_uuid())<>'budget' then raise exception 'budget';end if;
update public.tp_ai_meter set units=393 where request_id=r;
for i in 1..5 loop perform public.tp_ai_charge(a,gen_random_uuid());end loop;
if public.tp_ai_charge(a,gen_random_uuid())<>'limit' then raise exception 'rate';end if;
end $$;
rollback;`)
    expect((await db.query('select * from tp_ai_meter')).rows).toEqual([])
  } finally {
    await db.close()
  }
}, 30000)
