// @vitest-environment node
import { it } from 'vitest'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
it('isolates alerts, deducts holds, distinguishes shades, rearms and enforces access', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
create role anon; create role authenticated;
create schema auth;create schema cron;
create function cron.schedule(text,text,text) returns integer language sql as 'select 1';
create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
create table users(id uuid primary key,role text,staff_disabled boolean,account_id int);
create table products(id uuid primary key,model text);
create table accounts(id int,parent_id int,status text,uzi_erp_archived boolean,legacy_retired_at timestamptz);
create table stock_colors(product_id uuid,stock_level int,color_code text,boxes integer);
create table edit_reservations(like stock_colors);
create table order_stock_holds(like stock_colors,reserved_boxes integer,cancelled_at timestamp,backend_reference text);
create table notifications(user_id uuid,kind text,title text,body text,link text,payload jsonb);
create function customer_can_view_grade(uuid,integer) returns boolean language sql as 'select $2=1';
create function stock_access_mask(integer,uuid) returns integer language sql as 'select 1';
grant usage on schema auth to authenticated;
grant select on users to authenticated;
set test.uid='00000000-0000-0000-0000-000000000001';
insert into users values(auth.uid(),'customer',false,1);
insert into accounts values(1,null,'active',false);
insert into products values(auth.uid(),'A60');
insert into stock_colors values(auth.uid(),1,'A',110),(auth.uid(),1,'B',70);
insert into order_stock_holds values(auth.uid(),1,'A',20,0,null,null);
insert into edit_reservations values(auth.uid(),1,'A',10);
`)
    await db.exec(await readFile('supabase/migrations/20261224173500_product_thresholds.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261224173501_threshold_account_guard.sql', 'utf8'))
    await db.exec(`set role authenticated;
insert into product_thresholds(product_id,grade,min_boxes,single_shade,recurring) values(auth.uid(),1,100,true,true),(auth.uid(),1,150,false,false);`)
    await assert.rejects(db.exec('insert into product_thresholds(product_id,grade,min_boxes) values(auth.uid(),2,1)'))
    await assert.rejects(db.exec('select dispatch_product_thresholds()'))
    await db.exec("set test.uid='00000000-0000-0000-0000-000000000002'")
    assert.equal((await db.query('select * from product_thresholds')).rows.length, 0)
    await db.exec('reset role')
    async function check(sql: string, n: number) {
      await db.exec(sql + ';select dispatch_product_thresholds();select dispatch_product_thresholds()')
      assert.equal((await db.query('select * from notifications')).rows.length, n)
    }
    await check('select 1', 1)
    await check('delete from order_stock_holds', 2)
    await check('delete from stock_colors', 2)
    await check("insert into stock_colors select id,1,'A',120 from products;update users set staff_disabled=true", 2)
    await check('update users set staff_disabled=false;update accounts set legacy_retired_at=now()', 2)
    await check("insert into accounts values(2,1,'active',false);update users set account_id=2", 2)
    await check('update accounts set legacy_retired_at=null', 3)
  } finally {
    await db.close()
  }
}, 20000)
