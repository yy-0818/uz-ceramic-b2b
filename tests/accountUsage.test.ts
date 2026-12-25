// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { it, expect } from 'vitest'
it('restricts usage, deduplicates sessions and separates views from heartbeats', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create role anon;create role authenticated;create schema auth;create schema staff_access;
create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create function auth.jwt() returns jsonb language sql as $$ select jsonb_build_object('session_id',auth.uid()) $$;
create function public.is_admin() returns boolean language sql as $$ select true $$;
create function staff_access.permits(text[]) returns boolean language sql as $$ select current_setting('test.access',true)='yes' $$;
create table auth.sessions(id uuid,user_id uuid,created_at timestamptz);
create table auth.users(id uuid,email text,last_sign_in_at timestamptz);
create table users(id uuid primary key,account_id uuid,role text,staff_disabled bool,full_name text,created_at timestamptz);
create table accounts(id uuid,parent_id uuid,status text,uzi_erp_archived bool,legacy_retired_at timestamptz);
create table member_activity(uid uuid,label text,seen timestamptz);
create table orders(created_by uuid,created_at timestamptz);
create table member_events(actor uuid,at timestamptz,event text,subject uuid,account uuid,id int);
insert into users values(auth.uid(),auth.uid(),'customer',false,'Test',now());
insert into accounts values(auth.uid(),null,'active',false,null);
insert into auth.sessions values(auth.uid(),auth.uid(),now());
insert into auth.users values(auth.uid(),'test',now());
insert into orders values(gen_random_uuid(),now());`)
    await db.exec(readFileSync('supabase/migrations/20261223000001_account_usage.sql', 'utf8'))
    await expect(db.query('select account_usage()')).rejects.toThrow()
    await db.exec("set test.access='yes';select record_usage('Web','prices');select record_usage('Web');")
    expect((await db.query("select account_usage('summary',auth.uid()) as result")).rows).toMatchObject([
      { result: [{ devices: 1, logins: 1, orders: 0, page: 'prices', days: { 0: 1 } }] },
    ])
    expect((await db.query("select account_usage('history') as result")).rows).toMatchObject([
      { result: [{ device: 'Web' }] },
    ])
    await db.exec(`create function public.is_super_admin() returns boolean language sql as $$select current_setting('test.super',true)='yes'$$;
    alter table orders add id uuid, add order_no text, add account_id uuid, add sub_account_id uuid;
    create table order_items(order_id uuid, product_id uuid);
    create table products(id uuid,model text,category text);
    insert into products values(auth.uid(),'A60','A');`)
    await db.exec(readFileSync('supabase/migrations/20261225000003_usage_analysis.sql', 'utf8'))
    await db.exec("select record_usage('Web','orders'); select usage_signal('view',array[auth.uid()]);")
    const run = (section: string) =>
      db.query('select usage_analysis(auth.uid(),current_date-1,current_date+1,$1) as result', [section])
    await expect(run('overview')).rejects.toThrow()
    const customer = '00000000-0000-0000-0000-000000000001'
    const admin = '00000000-0000-0000-0000-000000000002'
    await db.exec(`insert into users values(gen_random_uuid(),gen_random_uuid(),'customer',false,'Other',now());
    insert into accounts select account_id,null::uuid,'active',false,null::timestamptz from users where id<>auth.uid();
    insert into usage_views(uid,page) select id,'finance' from users where id<>auth.uid();
    insert into orders values(auth.uid(),now(),auth.uid(),'TEST',auth.uid(),null);
    insert into order_items values(auth.uid(),auth.uid());
    insert into users values('${admin}',null,'admin',false,'Admin',now());
    create or replace function auth.uid() returns uuid language sql as $$ select '${admin}'::uuid $$;`)
    const query = (section: string) =>
      db.query('select usage_analysis($1,current_date-1,current_date+1,$2,whole_group=>true) as result', [
        customer,
        section,
      ])
    await expect(query('interest')).rejects.toThrow()
    const ordinary = await query('activity')
    expect(JSON.stringify(ordinary.rows)).not.toMatch(/A60|TEST|finance/)
    await db.exec("set test.super='yes'")
    expect((await query('interest')).rows).toMatchObject([
      { result: { conversion: { viewed: 1, converted: 1 }, rows: [{ subject: 'A60', views: 1, ordered: 1 }] } },
    ])
    expect(JSON.stringify((await query('overview')).rows)).not.toContain('finance')
    expect((await query('devices')).rows).toMatchObject([{ result: { rows: [{ device: 'Web' }] } }])
    const read = async (at: string | null = null, key = '') =>
      (
        await db.query<{ result: { rows: { at: string; k: string }[] } }>(
          "select usage_analysis($1,current_date-1,current_date+1,'activity',take=>2,after_at=>$2,after_key=>$3) result",
          [customer, at, key],
        )
      ).rows[0].result.rows
    const page = await read()
    expect(page).toHaveLength(3)
    const rest = await read(page[1].at, page[1].k)
    expect(rest).toHaveLength(2)
    expect(new Set([...page.slice(0, 2), ...rest].map((r) => r.k)).size).toBe(4)
    // More than a day of activity with identical timestamps exercises cursor tie-breaking.
    await db.exec(`insert into usage_views(uid,page) select '${customer}','inventory' from generate_series(1,464)`)
    let cursor: { k: string; at: string } | undefined
    const keys = new Set<string>()
    for (let i = 0; i < 10; i++) {
      const batch: { at: string; k: string }[] = (
        await db.query<{ result: { rows: { at: string; k: string }[] } }>(
          "select usage_analysis($1,current_date-1,current_date+1,'activity',module_name=>'inventory',take=>50,after_at=>$2,after_key=>$3) result",
          [customer, cursor?.at ?? null, cursor?.k ?? ''],
        )
      ).rows[0].result.rows
      expect(batch.length).toBe(i < 9 ? 51 : 14)
      for (const row of batch.slice(0, 50)) keys.add(row.k)
      cursor = batch[49]
    }
    expect(keys.size).toBe(464)
    await expect(db.query('select usage_analysis($1,current_date-90,current_date)', [customer])).rejects.toThrow()
    await db.exec('set role authenticated')
    await expect(db.query('select * from usage_interest')).rejects.toThrow()
    await db.exec('reset role')
    await db.exec("set test.access='no'")
    await expect(query('activity')).rejects.toThrow()
    await db.exec(
      `create or replace function auth.uid() returns uuid language sql as $$ select '${customer}'::uuid $$;`,
    )
    await db.exec('delete from auth.sessions')
    await expect(db.query("select record_usage('Web')")).rejects.toThrow()
  } finally {
    await db.close()
  }
}, 20000)
