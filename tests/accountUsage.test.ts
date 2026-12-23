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
    await db.exec('delete from auth.sessions')
    await expect(db.query("select record_usage('Web')")).rejects.toThrow()
  } finally {
    await db.close()
  }
}, 20000)
