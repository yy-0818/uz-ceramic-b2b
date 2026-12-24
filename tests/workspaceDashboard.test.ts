// @vitest-environment node
import { it } from 'vitest'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
it('scopes all queue pages, review and shipping; protects concurrent device layouts', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
 create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns int language sql as $$select current_setting('test.uid')::int$$;
 create table public.users(id int,account_id int,role text,is_super_admin bool,staff_disabled bool,staff_permissions text[]);
 create table accounts(id int,parent_id int,account_name text);
 create table workspace_layouts(user_id int primary key,pins text[]);
 alter table workspace_layouts enable row level security;
 create policy own_layout on workspace_layouts using(user_id=auth.uid()) with check(user_id=auth.uid());
 create table orders(id int,order_no text,created_at timestamptz,status varchar,parent_review text,shipped_at timestamptz,ledger_progress jsonb,account_id int,sub_account_id int,customer_snapshot jsonb);
 create view child_orders as select *,jsonb_build_object('account_name','Shop') sub_account from orders where sub_account_id=2;
 grant usage on schema auth to authenticated;
 grant select on all tables in schema public to authenticated;
 grant insert,update on workspace_layouts to authenticated;
 insert into users values(1,1,'customer',false,false,null),(2,2,'customer',false,false,null),(3,3,'admin',false,false,'{orders}'),(4,3,'admin',true,false,null),(5,3,'admin',false,false,'{catalog}');
 insert into accounts values(1,null,'North'),(2,1,'Shop'),(3,null,'Factory');
 insert into orders select n,'A-'||n,now()-n*interval '1 hour','pending','approved',null,null,1,2,null from generate_series(1,71)n;
 update orders set parent_review='pending' where id=1;
 update orders set status='cancelled' where id=2;
 update orders set parent_review='rejected' where id=3;
 update orders set ledger_progress='{"status":"accounted","invoice":"signed","doc":"1"}' where id=4;
 update orders set shipped_at=now() where id=5;
 update orders set ledger_progress='{"cancelled_by":"staff"}' where id=6;
 update orders set ledger_progress='{"status":"accounted","doc":"2","shipped_at":"2026-01-01"}' where id=7;
 update orders set sub_account_id=null where id=8;
 insert into workspace_layouts values(1,'{}');
 `)
    await db.exec(await readFile('supabase/migrations/20261224154450_workspace_dashboard.sql', 'utf8'))
    await db.exec("set role authenticated;set test.uid='1'")
    const query = async (expr = '') =>
      (
        await db.query<{ v: { counts: Record<string, number>; total: number; rows: { id: number }[] } }>(
          'select workspace_queue(' + expr + ') v',
        )
      ).rows[0]!.v
    const save = async (v: number, mobile = true) =>
      (await db.query<{ v: number }>(`select save_workspace(${v},${mobile},'{"compact":true}','{}') v`)).rows[0]!.v
    assert.equal((await query("'review'")).total, 1)
    assert.equal((await query("p_party=>'Shop',p_kind=>'progress'")).total, 64)
    assert.equal((await query("p_party=>'Other'")).total, 0)
    assert.equal(await save(1), 2)
    assert.equal(await save(1), 0)
    assert.equal(await save(2, false), 3)
    assert.deepEqual((await db.query('select mobile_layout,desktop_layout,pins from workspace_layouts')).rows[0], {
      mobile_layout: { compact: true },
      desktop_layout: { compact: true },
      pins: [],
    })
    await db.exec("set test.uid='2'")
    assert.equal(await save(3), 0)
    assert.equal(await save(0), 1)
    assert.equal(await save(0), 0)
    assert.deepEqual((await query()).counts, { waiting: 1, dispatch: 1, processing: 63 })
    await db.exec("set test.uid='3'")
    const clerk = await query()
    assert.equal(clerk.total, 64)
    assert.equal(clerk.rows[0]!.id, 71)
    assert.equal((await query("'follow','north',48,2,10")).rows.length, 4)
    assert.equal((await query("'ship'")).total, 0)
    await db.exec("set test.uid='4'")
    assert.deepEqual((await query()).counts, { follow: 64, ship: 1 })
    assert.equal((await query("'','A-71'")).total, 1)
    await db.exec("set test.uid='5'")
    assert.equal((await query()).total, 0)
  } finally {
    await db.close()
  }
}, 20000)
