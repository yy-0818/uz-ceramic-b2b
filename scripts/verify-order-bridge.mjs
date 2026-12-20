import { dispatchOrders, reconcileOrderPrices, trackOrders } from '../supabase/functions/_shared/dispatch-orders.mjs'
// Two isolated schemas. No network, accounts or live database credentials required.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { normalizeInventory } from '../supabase/functions/_shared/ledger-inventory.mjs'
const base = resolve(process.argv[2] || '../ledger/-', 'sql')
const ledger = (name) => readFileSync(resolve(base, name + '.sql'), 'utf8')
const migration = (name) => readFileSync('supabase/migrations/' + name + '.sql', 'utf8')
const db = new PGlite()
const run = (sql) => db.exec(sql)
const scalar = async (sql, params = []) => (await db.query('select ' + sql + ' as result', params)).rows[0].result
const [parent, child, buyer, owner, sender, product] = Array.from({ length: 7 }, () => crypto.randomUUID())
const erp = 'b2b00000-0000-8000-8000-000000000001'
const review = migration('20261215000005_parent_review')
const route = migration('20261216000000_child_order_routing')
const save = ledger('20261213_0100_开单按合同附件带价')
const tables = ledger('20261212_1005_销售订单')
try {
  await run(`create role authenticated;create role anon;create role service_role;
 create schema auth;create schema ledger;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql as $$select current_setting('app.actor')::uuid$$;
 create function auth.role() returns text language sql as $$select 'service_role'$$;
 create table accounts(id uuid primary key,parent_id uuid,status text default 'active',legacy_retired_at timestamptz,uzi_erp_archived boolean default false,user_id uuid,account_name text,uzi_erp_category_key text,uzi_erp_customer_id uuid);
 create table users(id uuid primary key,account_id uuid,role text default 'customer',staff_disabled boolean default false,full_name text);
 create function current_user_role() returns text language sql as $$select role from public.users where id=auth.uid()$$;
 create function current_account_id() returns uuid language sql as $$select account_id from public.users where id=auth.uid()$$;
 create function is_admin() returns boolean language sql as $$select auth.uid()<>'${buyer}'::uuid$$;
 create function is_catalog_guest() returns boolean language sql as $$select false$$;
 create function customer_can_view_grade(uuid,smallint) returns boolean language sql as $$select true$$;
 create function stock_access_mask(uuid,uuid) returns int language sql as $$select 3$$;
 create table notifications(user_id uuid,kind text,title text,body text,link text,payload jsonb);
 create table orders(id uuid primary key,customer_snapshot jsonb,order_no text,account_id uuid,sub_account_id uuid,created_by uuid,status text default 'pending',created_at timestamptz default now(),remark text);
 create table order_items(id uuid primary key default gen_random_uuid(),order_id uuid,product_id uuid,unit_price numeric,price_snapshot jsonb,boxes int,m2_per_box numeric,stock_level smallint,color_code text);
 create table products(id uuid primary key default gen_random_uuid(),model text unique,category text,conversion_rate numeric,conversion_rate_level2 numeric,stock_group text);
 create table stock_colors(product_id uuid,stock_level smallint,color_code varchar(16),boxes int,primary key(product_id,stock_level,color_code));
 create table ledger_inventory_sync_state(singleton boolean primary key,fetched_at timestamptz);
 insert into auth.users values('${owner}'),('${buyer}'),('${sender}');
 insert into accounts(id,user_id,uzi_erp_category_key) values('${parent}','${owner}','A');
 insert into accounts(id,parent_id,user_id,uzi_erp_customer_id) values('${child}','${parent}','${buyer}','${erp}');
 insert into users(id,account_id) values('${owner}','${parent}'),('${buyer}','${child}');
 insert into products(id,model) values('${product}','M');
 insert into stock_colors values('${product}',1,'D1',100);
 set app.actor='${owner}';`)
  await run(
    review.split('create view')[0].split('create or replace view')[0].split('create function public.child_orders')[0],
  )
  await run(
    route.slice(0, route.indexOf('create or replace function public.customer_children')) +
      route.slice(route.indexOf('create or replace function public.guard_parent_review')),
  )
  await run(migration('20261215000001_shared_shipping').split('create or replace view')[0])
  await run(
    'create trigger trg_ship_deduct_stock after update on public.orders for each row execute function public.fn_ship_deduct_stock()',
  )
  await run(migration('20261215000006_stock_pallet_sizes').split('create or replace view')[0])
  await run(migration('20261218000000_order_bridge'))
  await run(`create schema cron;create schema vault;create schema net;
create table vault.decrypted_secrets(name text,decrypted_secret text);
create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
create table wakes(url text);
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) returns void language sql as $$insert into public.wakes values($1)$$;
insert into vault.decrypted_secrets values('ledger_order_url','test'),('ledger_order_token','token');`)
  await run(migration('20261218000001_order_dispatch'))
  await run(`create table ledger.app_users(id uuid,name text,active boolean default true,perms text[] default array['b2b:stock']);
create function ledger.perm(text,text) returns boolean language sql as $$select auth.uid()='${owner}'$$;
create function ledger.perm_any(variadic text[]) returns boolean language sql as $$select auth.uid()='${owner}' and $1<>array['stock:view']::text[]$$;
create table ledger.customers(id bigint,name text,category text,account text,check_mode text,deleted_at timestamp,use_status text default '在用');
create table ledger.products(model text,kd_cat text,confirmed boolean);
create table ledger.customer_ptables(customer_id bigint,grade text,country text,table_id bigint,valid_from date,deleted_at timestamp);
create table ledger.ptable_prices(table_id bigint,product text,kind text,value numeric);
create table ledger.cust_grp_prices(customer_id bigint,grp text,series text,model_pre text,grade text,price numeric,valid_from date,deleted_at timestamp);
create table ledger.price_change_reqs(id bigint,status text,customer_name text,customer_id bigint,model text,grade text,new_price numeric,used_doc_no text,used_at timestamptz,dec_at timestamptz,dec_note text);
create table ledger.stock_reservations(model text,grade text,color text,bin text,boxes numeric,closed_at timestamp,deleted_at timestamp);
create function ledger.no_color(text) returns boolean language sql as $$select false$$;
create function ledger.bin_grade(text) returns text language sql as $$select $1$$;
create function ledger.bin_color(text,text,text) returns text language sql as $$select coalesce($3,'')$$;
create function ledger.stock_bin_short(jsonb) returns text language sql as $$select null::text$$;
${tables.slice(tables.indexOf('create table if not exists ledger.sales_orders'), tables.indexOf('alter table ledger.sales_orders enable'))}
alter table ledger.sales_orders add column att_id uuid,add column att_no text;
create table ledger.bins(bin text,n int);
insert into ledger.bins values('A',60),('B',50);
insert into ledger.stock_reservations(model,grade,color,bin,boxes) values('M','1级','D1','A',10);
create view ledger.v_stock_bin_sq as select 'M'::text model,'1级'::text grade,'D1'::text color,b.bin,n now_boxes,coalesce((select sum(boxes) from ledger.sales_order_lines l where l.bin=b.bin),0) pend_boxes from ledger.bins b;
create view ledger.v_stock_sq as select 'M'::text model,'1级'::text grade,'12F'::text series,'600*600*4'::text spec,sum(now_boxes) now_boxes,10 resv_boxes,sum(pend_boxes) pend_boxes,sum(pend_boxes) ord_boxes from ledger.v_stock_bin_sq;
create view ledger.v_stock_color as select *,'D1'::text color from ledger.v_stock_sq;
create function ledger.stock_summary() returns jsonb stable language sql as $$select jsonb_build_object('cutoff','2026-01-01','rows',jsonb_build_array(to_jsonb(v)),'colors',jsonb_build_array(jsonb_build_object('model','M','color','D1','b',now_boxes-resv_boxes-pend_boxes))) from ledger.v_stock_sq v$$;
insert into ledger.customers values(1,'Shop','A','现金美金','核价',null);
insert into ledger.products values('M','G',true);
insert into ledger.customer_ptables values(1,'1级','',3,'2026-01-01',null);
insert into ledger.ptable_prices values(3,'12F','标准',5);
insert into ledger.app_users values('${owner}','B2B 库存同步');
`)
  const free = ledger('20261211_0941_预留加仓位')
  await run(
    free
      .slice(
        free.indexOf('create or replace function ledger.stock_bin_free'),
        free.indexOf(
          'drop function if exists ledger.stock_resv_fill',
          free.indexOf('create or replace function ledger.stock_bin_free'),
        ),
      )
      .replaceAll('ledger.v_stock_bin ', 'ledger.v_stock_bin_sq '),
  )
  await run(
    save
      .slice(
        save.indexOf('CREATE OR REPLACE FUNCTION ledger.sales_order_save'),
        save.indexOf('CREATE OR REPLACE FUNCTION ledger.sales_order_convert('),
      )
      .replaceAll(/ledger\.v_stock\b/g, 'ledger.v_stock_sq'),
  )
  await run(ledger('20261217_2140_平台订单接收与转单'))
  await run(ledger('20261217_2257_平台订单免核定价'))
  await run(ledger('20261217_2335_平台订单成交价回执'))
  await run(`insert into ledger.b2b_senders values('${sender}');insert into ledger_order_parents values('${parent}')`)
  await run(`alter table accounts alter column id set default gen_random_uuid(),add column company_name text,add column account_type text,add column address text,add column bank text,add column bank_account text,add column mfo text,add column inn text,add column director text,add column balance numeric,add column is_main boolean;
 create function is_super_admin() returns boolean language sql as $$select auth.uid()='${owner}'$$;
 create publication supabase_realtime;create table customer_identity_sync_state(singleton boolean,snapshot_started_at timestamptz);
 insert into customer_identity_sync_state values(true,'-infinity');
 insert into users(id,role) values('${sender}','admin');`)
  await run(
    migration('20261209000000_account_directory_cache').split(
      'grant execute on function public.store_account_directory_cache',
    )[0],
  )
  await run(migration('20261218000002_ledger_automation'))
  await run(migration('20261218000003_ledger_policy_safe_update'))
  await run(migration('20261218000004_ledger_order_actions'))
  await run(migration('20261218000005_order_price_receipts'))
  await run(`alter table accounts add column if not exists can_view_prices boolean default false;
    alter table orders add column accounted_at timestamptz,add column shipped_at timestamptz,add column currency text;
    create table ledger.sales_doc_audit(doc_no text,out_at timestamptz);
    create table ledger.sales_lines(id serial,doc_no text,src_order_no text,customer_id bigint,deleted_at timestamp,model text,grade text,color text,bin text,boxes numeric,sqm numeric,price numeric,usd numeric);`)
  await run(ledger('20261218_1100_平台订单变更与履约跟踪'))
  await run(migration('20261218000009_order_tracking'))
  await run('alter table stock_colors add column if not exists boxes_per_pallet int')
  await run(ledger('20261218_1433_平台订单整单编辑'))
  await run(migration('20261218000010_full_order_edit'))
  await run('create table order_status_log(order_id uuid,changed_at timestamptz,to_status text,changed_by uuid)')
  await run(migration('20261218000011_order_history_customer'))
  await run(migration('20261218000014_order_timeline'))
  await run(`alter table products add column remark text,add column image_url text,add column image_urls text[],add column display_order int;
  alter table ledger.customers add column recon_category text;
  alter table ledger.stock_reservations add column customer text default 'A',add column id bigint default 1,add column doc_date date default current_date;`)
  await run(migration('20261218000013_child_inventory').split('-- Keep product')[0])
  const oldCatalog = migration('20261216230000_catalog_read_path')
  await run(
    oldCatalog.slice(
      oldCatalog.indexOf('create view public.catalog_available_colors'),
      oldCatalog.indexOf('-- Same ten-minute'),
    ),
  )
  await run(migration('20261219000001_order_reservations'))
  await run(migration('20261219095131_reservation_bridge_and_inventory_jwt').split('-- The gateway')[0])
  await run(readFileSync('supabase/ledger/b2b_reserved_orders.sql', 'utf8'))
  await run(migration('20261219125300_sync_edited_reservation_boxes'))
  const timeline = (id) => scalar('order_edit_history($1)', [id])
  const row = (n, category) => ({
    id: erp.slice(0, -1) + n,
    ledger_customer_id: n,
    category,
    customer_name: 'Shop ' + n,
    is_active: true,
    account_level: 2,
  })
  const shipping = process.argv[3]
  if (shipping) {
    await run(
      'create table public.order_attachments(order_id uuid, account_id uuid,storage_path text); create table ledger.didox_docs(doc_no text,st text)',
    )
    await run(migration('20261215000002_order_requests'))
    await run(migration('20261220000001_shipping'))
    await run(ledger(shipping))
  }
  const rows = [row(1, 'A'), row(2, 'A'), row(3, 'B')]
  const refresh = async (list) => scalar('store_account_directory_cache($1,clock_timestamp())', [{ erp: list }])
  await refresh(rows)
  const settings = () => scalar('ledger_settings()')
  assert.deepEqual((await settings()).issues, {})
  assert.equal(await scalar('(select count(*)::int from accounts where parent_id=$1)', [parent]), 2)
  assert.equal(await scalar("(select count(*)::int from accounts where uzi_erp_category_key='B')"), 1)
  await refresh([row(1, 'B'), ...rows.slice(1)])
  await refresh([row(1, 'B'), ...rows.slice(1)])
  assert.equal(await scalar("(select count(*)::int from notifications where title='流水账客户关联异常')"), 1)
  assert.equal(await scalar('(select parent_id from accounts where id=$1)', [child]), parent)
  assert.ok((await settings()).issues[erp])
  await refresh(rows)
  assert.deepEqual((await settings()).issues, {})
  const policy = async (mode, excluded = []) =>
    scalar('ledger_settings($1,$2,$3,$4)', [mode, [parent], excluded, (await settings()).revision])
  await run(`set app.actor='${buyer}'`)
  await assert.rejects(settings(), /ADMIN_ONLY/)
  await run(`set app.actor='${sender}'`)
  await assert.rejects(policy('all'), /SUPER_ADMIN_ONLY/)
  await run(`set app.actor='${owner}'`)
  await policy('off')
  assert.equal(await scalar('ledger_enabled($1)', [parent]), false)
  await policy('all', [parent])
  assert.equal(await scalar('ledger_enabled($1)', [parent]), false)
  await policy('all')
  assert.equal(await scalar("ledger_enabled((select id from accounts where uzi_erp_category_key='B'))"), true)
  await policy('selected')
  assert.equal(await scalar("ledger_enabled((select id from accounts where uzi_erp_category_key='B'))"), false)
  const order = async (actor, n, total = 5, group = parent, sub = child, source = rows[0]) => {
    const id = crypto.randomUUID()
    await run(`insert into orders(id,account_id,sub_account_id,created_by,order_no,customer_snapshot)
 values('${id}','${group}','${sub}','${actor}','${id}','{"ledger_customer_id":${source.ledger_customer_id},"account":{"account_name":"${source.category}"},"sub_account":{"account_type":"2_cash","account_name":"Shop","uzi_erp_customer_id":"${source.id}"}}');
 insert into order_items(order_id,product_id,stock_level,color_code,boxes,m2_per_box,unit_price,price_snapshot) values('${id}','${product}',1,'D1',${n},1.44,5,'{"grade":"1级","kind":"标准","table_id":3,"ledger_customer_id":${source.ledger_customer_id},"price_basis":"m2","currency":"USD","total_price":${total},"product_code":"12F"}')`)
    return id
  }
  await assert.rejects(scalar("ledger_settings('all','{}','{}',0)"), /设置已变化/)
  await policy('all', [parent])
  const excludedOrder = await order(owner, 1)
  assert.equal(await scalar('(select count(*)::int from order_sync_outbox)'), 0)
  await run(`update orders set status='cancelled' where id='${excludedOrder}'`)
  await policy('selected')
  await run('begin')
  await run("savepoint denied_sync;update ledger.app_users set perms='{}'")
  await assert.rejects(scalar('ledger.b2b_stock_snapshot()'), /专用库存同步权限/)
  await run('rollback to denied_sync')
  assert.equal(await scalar("ledger.perm_any('stock:view')"), false)
  const snapshot = await scalar('ledger.b2b_stock_snapshot()')
  assert.deepEqual(Object.keys(snapshot.reservations[0]).sort(), ['boxes', 'color', 'customer', 'grade', 'model'])
  assert.equal(snapshot.reservations[0].customer, 'A')
  const stockWithReservations = normalizeInventory(snapshot).map((p) => ({
    ...p,
    reservations: [
      { category: 'A', owner: 'A', stock_level: 1, color_code: 'D1', boxes: snapshot.reservations[0].boxes },
    ],
  }))
  await scalar('sync_order_inventory(clock_timestamp(),$1,null,$2)', [
    JSON.stringify(stockWithReservations),
    snapshot.receipts,
  ])
  const balance = () => scalar("(select boxes from catalog_available_colors where color_code='D1')")
  assert.equal(await balance(), 100)
  assert.equal(await scalar('reservation_priority(true)'), null)
  await run('update reservation_rollout set enabled=true')
  assert.equal(await balance(), 100)
  await run(`update reservation_rollout set allowed_parents=array['${parent}'::uuid]`)
  assert.equal(await balance(), 110)
  assert.equal(await scalar('reservation_priority()'), false)
  await run(`set app.actor='${buyer}'`)
  assert.equal(await balance(), 100)
  await run('savepoint denied')
  assert.equal(await scalar('reservation_priority(true)'), null)
  await run('rollback to denied')
  await assert.rejects(order(buyer, 101), /STOCK_SHORTAGE/)
  await run('rollback to denied')
  await run(`set app.actor='${owner}'`)
  await run('savepoint ordinary')
  await order(owner, 103)
  assert.equal(await scalar('(select boxes from family_available())'), 7)
  await run('rollback to ordinary')
  assert.equal(await scalar('reservation_priority(true)'), true)
  await run(`insert into child_inventory_grants values('${child}','${parent}',true,true); set app.actor='${buyer}'`)
  assert.equal(await balance(), 110)
  await run('savepoint exclusive')
  await run('delete from stock_colors')
  assert.equal(await balance(), 10)
  assert.equal(await scalar('catalog_compact()->0->>11'), '10')
  const exclusive = await order(buyer, 10)
  assert.equal(await balance(), null)
  await run(`update orders set status='cancelled' where id='${exclusive}'`)
  assert.equal(await balance(), 10)
  await run('update child_inventory_grants set reservations=false')
  assert.equal(await balance(), null)
  await assert.rejects(order(buyer, 1), /STOCK_SHORTAGE/)
  await run('rollback to exclusive')
  const actor = async (who) => run(`set app.actor='${who}'`)
  const sync = async () => {
    await actor(sender)
    await run('update order_sync_outbox set next_poll=now()')
    const jobs = await scalar('claim_order_tracking()')
    for (const j of jobs) {
      const params = [j.order_id, j.change_request]
      const data = await scalar('ledger.b2b_exchange($1,$2)', params)
      assert.deepEqual(await scalar('ledger.b2b_exchange($1,$2)', params), data)
      await scalar('apply_order_tracking($1,$2,$3)', [j.order_id, j.lease, data])
    }
    await actor(owner)
  }
  for (const [before, after, expected] of [
    [2, 1, 1],
    [15, 12, 10],
    [15, 6, 6],
    [2, 4, 2],
  ]) {
    await run('savepoint quantity_edit')
    await actor(owner)
    if (before === 2 && after === 1) await run('delete from stock_colors')
    const id = await order(owner, before)
    const job = await scalar('claim_ledger_order()')
    await actor(sender)
    await scalar('ledger.b2b_receive($1)', [job.payload])
    await scalar('finish_ledger_order($1,$2,null)', [id, job.ticket])
    await sync()
    const item = job.payload.items[0].id
    await scalar("request_order_change($1,0,'edit',$2,'reserved edit')", [id, { [item]: after }])
    await sync()
    for (const [table, key] of [
      ['order_sync_outbox', 'order_id'],
      ['ledger.b2b_orders', 'id'],
    ]) {
      const line = await scalar(`(select payload#>'{items,0}' from ${table} where ${key}=$1)`, [id])
      assert.equal(line.boxes, after)
      assert.equal(line.reserved, expected)
    }
    assert.equal(await scalar('(select reserved_boxes from order_stock_holds where item_id=$1)', [item]), expected)
    await scalar("request_order_change($1,1,'cancel','{}','test')", [id])
    await sync()
    assert.equal(await scalar('(select boxes from family_available())'), 10)
    await run('rollback to quantity_edit')
  }
  console.log('PASS: reserved quantity edits, Ledger payload parity and cancellation')
  const mixed = await order(buyer, 15)
  assert.equal(await balance(), 95)
  await run(`set app.actor='${owner}'`)
  await scalar('review_child_order($1,true)', [mixed])
  const dispatch = await scalar('claim_ledger_order()')
  assert.equal(dispatch.payload.items[0].reserved, 10)
  await run(`set app.actor='${sender}'`)
  await scalar('ledger.b2b_receive($1)', [dispatch.payload])
  await run(`set app.actor='${owner}'`)
  const mixedPlan = await scalar('ledger.b2b_plan($1)', [mixed])
  assert.equal(mixedPlan.head.resv[0].boxes, 10)
  await run(`alter table ledger.stock_reservations add column parent_id bigint,add column sales_doc_no text,add column close_note text,add column doc_no text;
  create table ledger.stock_resv_owed(resv_id bigint);`)
  for (const fn of ['stock_resv_take', 'stock_resv_borrow']) {
    const start = free.indexOf('CREATE OR REPLACE FUNCTION ledger.' + fn + '(')
    await run(free.slice(start, free.indexOf('$function$', free.indexOf('AS $function$', start) + 13) + 10))
  }
  const doc = await scalar('ledger.b2b_confirm($1,$2)', [mixed, mixedPlan])
  assert.equal(await scalar('(select sales_doc_no from ledger.stock_reservations where closed_at is not null)'), doc)
  await run(`set app.actor='${sender}'`)
  const mixedReceipt = () => scalar('ledger.b2b_price_receipt($1,$2)', [mixed, doc])
  assert.equal(Number((await mixedReceipt()).prices[dispatch.payload.items[0].id]), 5)
  await run(
    "savepoint grade2;update ledger.sales_order_lines set color=null,grade='2级';update ledger.b2b_orders set payload=jsonb_set(jsonb_set(payload,'{items,0,level}','2'),'{items,0,color}',to_jsonb('无色号'::text))",
  )
  assert.equal(Number((await mixedReceipt()).prices[dispatch.payload.items[0].id]), 5)
  await run(
    'savepoint mismatch;update ledger.sales_order_lines set usd=usd+0.01 where id=(select min(id) from ledger.sales_order_lines)',
  )
  await assert.rejects(mixedReceipt(), /不符/)
  await run("rollback to grade2;update ledger.sales_order_lines set color='D2'")
  await assert.rejects(mixedReceipt(), /不符/)
  await run('rollback')
  const id = await order(buyer, 70)
  assert.equal(await scalar('claim_ledger_order()'), null)
  assert.equal(await scalar('(select count(*)::int from wakes)'), 0)
  await scalar('review_child_order($1,true)', [id])
  assert.equal(await scalar('(select count(*)::int from wakes)'), 1)
  await policy('off')
  assert.equal(await scalar('claim_ledger_order()'), null)
  await policy('all')
  await refresh([row(1, 'B'), ...rows.slice(1)])
  assert.equal(await scalar('claim_ledger_order()'), null)
  await refresh(rows)
  await refresh([{ ...row(1, 'A'), is_active: false }, ...rows.slice(1)])
  assert.equal(await scalar('claim_ledger_order()'), null)
  await refresh([...rows, rows[0]])
  assert.ok((await settings()).issues.sync)
  assert.equal(await scalar('claim_ledger_order()'), null)
  await refresh(rows)
  const job = await scalar('claim_ledger_order()')
  assert.equal(job.payload.review, 'approved')
  assert.equal(await scalar('claim_ledger_order()'), null)
  const receive = () => scalar('ledger.b2b_receive($1)', [job.payload])
  await assert.rejects(receive, /无推送权限/)
  await run(`set app.actor='${sender}'`)
  assert.equal(await receive(), id)
  assert.equal(await receive(), id)
  await assert.rejects(scalar('ledger.b2b_inbox()'), /无接单权限/)
  await run(`set app.actor='${owner}'`)
  await scalar('finish_ledger_order($1,$2,$3)', [id, job.ticket, 'NETWORK'])
  assert.equal(await scalar('claim_ledger_order()'), null)
  await run('update order_sync_outbox set retry_at=now()')
  const retry = await scalar('claim_ledger_order()')
  assert.deepEqual(retry.payload, job.payload)
  await scalar('finish_ledger_order($1,$2,null)', [id, job.ticket])
  assert.equal(await scalar('(select state from order_sync_outbox)'), 'sending')
  await run(`set app.actor='${sender}'`)
  assert.equal(await receive(), id)
  await assert.rejects(scalar('ledger.b2b_receive($1)', [{ ...job.payload, number: 'changed' }]), /内容不同/)
  await run(`set app.actor='${owner}'`)
  await scalar('finish_ledger_order($1,$2,null)', [id, retry.ticket])
  assert.equal((await scalar('ledger.b2b_inbox()')).length, 1)
  const plan = await scalar('ledger.b2b_plan($1)', [id])
  assert.deepEqual(
    plan.lines.map((l) => l.boxes),
    [50, 20],
  )
  const confirm = () => scalar('ledger.b2b_confirm($1,$2)', [id, plan])
  await run('update ledger.ptable_prices set value=6')
  await assert.rejects(confirm, /报价不一致/)
  await run('update ledger.ptable_prices set value=5;update ledger.bins set n=20')
  await assert.rejects(confirm, /不足/)
  assert.equal(await scalar('(select count(*)::int from ledger.sales_orders)'), 0)
  await run("update ledger.bins set n=case bin when 'A' then 60 else 50 end")
  const before = await scalar('ledger.b2b_stock_snapshot()')
  await assert.rejects(scalar('ledger.b2b_confirm($1,$2)', [id, { ...plan, lines: [] }]), /刷新/)
  async function reviewDialog(manualPrice, revised = false) {
    const { chromium } = await import('playwright')
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(5000)
      await page.exposeFunction('rpc', async (name, args) => {
        const ops = {
          b2b_inbox: ['ledger.b2b_inbox()', []],
          b2b_plan: ['ledger.b2b_plan($1)', [args?.p_id]],
          b2b_confirm: ['ledger.b2b_confirm($1,$2,$3)', [args?.p_id, args?.p_preview, args?.p_cash]],
        }
        return { data: await scalar(...ops[name]) }
      })
      await page.setContent(
        '<input id="search"><section id="drafts" hidden></section><div id="modal"></div><output></output>',
      )
      await page.addScriptTag({
        content:
          `const must=r=>r.data,fmtB=String,ordToday=()=>"",workClientMatch=()=>true,$=(s,e=document)=>e.querySelector(s),sb={rpc:window.rpc},esc=String,fmt=String,uzTime=String,modal=html=>{const e=$('#modal');e.innerHTML=html;return e},closeModal=()=>{},toast=s=>$('output').textContent=s,ordNLoad=()=>{};let SO_PRE,BIN_CACHE,STK_CACHE;` +
          readFileSync(resolve(base, '../web/src/282_平台订单.js'), 'utf8'),
      })
      await page.evaluate(
        "tpCurrentPrices=async()=>null;tpAttachments=async()=>{};tpQuote=(_,o,i)=>({model:i.model,grade:i.level+'级'});tpDrafts(document.querySelector('#drafts'),document.querySelector('#search'),null,()=>{},{pd:[]})",
      )
      await page.getByText('审核开单').waitFor()
      await page.locator('#search').fill('unmatched-model')
      assert.equal(await page.locator('#drafts').isVisible(), false)
      await page.locator('#search').fill('D1')
      await page.getByText('审核开单').click()
      if (revised) {
        await page.getByText(/客户已修改 · V/).click()
        await page.getByText(/修改前：M2/).waitFor()
        await page.getByText(/修改后：M /).waitFor()
      }
      const submit = page.getByText('审核通过并开单')
      const review = page.locator('#tp-review')
      assert.equal(await submit.isDisabled(), true)
      if (await page.locator('#tp-cash').count()) await page.locator('#tp-cash').selectOption('1')
      if (manualPrice) {
        const input = page.getByPlaceholder('单价')
        assert.equal(await review.isDisabled(), true)
        await input.fill('5')
        await review.check()
        await input.fill(manualPrice)
        assert.equal(await review.isChecked(), false)
        assert.equal(await submit.isDisabled(), true)
      }
      await review.check()
      await submit.click()
      await page.getByText(/销售订单已生成 XSDD-/).waitFor()
      console.log('PASS: Chromium staff dialog with local SQL RPC adapter')
    } finally {
      await browser.close()
    }
  }
  if (process.env.BRIDGE_UI) await reviewDialog(null)
  const [no, again] = await Promise.all([confirm(), confirm()])
  assert.equal(no, again)
  assert.match(no, /^XSDD-/)
  assert.equal(await confirm(), no)
  assert.equal(await scalar('(select count(*)::int from ledger.sales_orders)'), 1)
  const available = () =>
    scalar(
      '(select boxes-coalesce(held,0)::int from stock_colors left join b2b_held_stock() using(product_id,color_code,stock_level))',
    )
  assert.equal(await available(), 30)
  const install = (s) =>
    scalar('sync_order_inventory(clock_timestamp(),$1,null,$2)', [JSON.stringify(normalizeInventory(s)), s.receipts])
  const stock = await scalar('ledger.b2b_stock_snapshot()')
  await assert.rejects(
    scalar('sync_ledger_inventory(clock_timestamp(),$1)', [JSON.stringify(normalizeInventory(stock))]),
    /ORDER_RECEIPTS_REQUIRED/,
  )
  await install(stock)
  assert.equal(await available(), 30)
  await install(stock)
  await assert.rejects(install(before), /STALE_ORDER_RECEIPTS/)
  assert.equal(await available(), 30)
  assert.equal(await scalar('(select backend_reference from order_stock_holds where cancelled_at is null)'), no)
  const rejected = await order(buyer, 1)
  await scalar('review_child_order($1,false)', [rejected])
  assert.equal(await scalar('claim_ledger_order()'), null)
  const cancelled = await order(owner, 1)
  await run(`update orders set status='cancelled' where id='${cancelled}'`)
  assert.equal(await scalar('claim_ledger_order()'), null)
  await run("insert into ledger.ptable_prices values(3,'12F','原价',6)")
  assert.equal(await available(), 30)
  const direct = await order(owner, 2, 6)
  const response = await dispatchOrders(
    {
      rpc: async (name, args) => {
        if (name === 'claim_ledger_order') return { data: await scalar('claim_ledger_order()') }
        assert.equal(name, 'finish_ledger_order')
        assert.equal(args.p_id, direct)
        return { data: await scalar('finish_ledger_order($1,$2,$3)', [args.p_id, args.p_ticket, args.p_error]) }
      },
    },
    {
      rpc: async (name, args) => {
        assert.equal(name, 'b2b_receive')
        await run(`set app.actor='${sender}'`)
        const data = await scalar('ledger.b2b_receive($1)', [args.p_payload])
        await run(`set app.actor='${owner}'`)
        return { data }
      },
    },
  )
  assert.deepEqual(await response.json(), { sent: 1, failed: 0 })
  const cashPlan = await scalar('ledger.b2b_plan($1)', [direct])
  assert.equal(cashPlan.cash, 2.88)
  await assert.rejects(scalar('ledger.b2b_confirm($1,$2,999)', [direct, cashPlan]), /现金账户/)
  const second = await scalar('ledger.b2b_confirm($1,$2,1)', [direct, cashPlan])
  assert.notEqual(no, second)
  assert.equal(await available(), 28)
  await install(await scalar('ledger.b2b_stock_snapshot()'))
  assert.equal(await available(), 28)
  // A new Ledger category appears AFTER global routing has been enabled.
  const incoming = row(4, 'C')
  await refresh([...rows, incoming])
  const group = await scalar("(select id from accounts where uzi_erp_category_key='C')")
  const sub = await scalar("(select id from accounts where parent_id=$1 and account_type='2_cash')", [group])
  const newOwner = crypto.randomUUID()
  await run(`insert into users(id,account_id) values('${newOwner}','${group}');
  update accounts set user_id='${newOwner}' where id='${group}';
  insert into ledger.customers values(4,'Shop','C','现金美金','核价',null);
  insert into ledger.customer_ptables values(4,'1级','',3,'2026-01-01',null);`)
  const created = await order(newOwner, 1, 6, group, sub, incoming)
  const auto = await scalar('claim_ledger_order()')
  assert.equal(auto.payload.id, created)
  await run(`set app.actor='${sender}'`)
  await scalar('ledger.b2b_receive($1)', [auto.payload])
  await scalar('finish_ledger_order($1,$2,null)', [created, auto.ticket])
  await run(`set app.actor='${owner}'`)
  const fresh = await scalar('ledger.b2b_plan($1)', [created])
  await scalar('ledger.b2b_confirm($1,$2,4)', [created, fresh])
  assert.equal(await available(), 27)
  await install(await scalar('ledger.b2b_stock_snapshot()'))
  assert.equal(await available(), 27)
  await run(`insert into direct_child_orders(child_id,owner_id,granted_by) values('${child}','${parent}','${owner}')`)
  const exempt = await order(buyer, 1)
  const last = await scalar('claim_ledger_order()')
  assert.equal(last.payload.id, exempt)
  await run(`update order_sync_outbox set attempts=10 where order_id='${exempt}'`)
  await scalar('finish_ledger_order($1,$2,$3)', [exempt, last.ticket, 'NETWORK'])
  assert.equal(await scalar("(select count(*)::int from notifications where title='订单推送失败')"), 1)
  await scalar('retry_ledger_order($1)', [exempt])
  assert.deepEqual((await scalar('claim_ledger_order()')).payload, last.payload)
  await policy('off')
  await run("update ledger.bins set n=case bin when 'A' then 300 else 274 end")
  await install(await scalar('ledger.b2b_stock_snapshot()'))
  const manual = await order(owner, 350)
  if (shipping)
    await run(
      `update orders set customer_snapshot=customer_snapshot||'{"truck_no":"85864DBA"}'::jsonb where id='${manual}'`,
    )
  await run(`update ledger.customers set check_mode='免核',account='开票公账' where id=1;
    update orders set customer_snapshot=jsonb_set(customer_snapshot,'{sub_account,account_type}','"1_public"') where id='${manual}';
    update order_items set unit_price=null,price_snapshot=price_snapshot||'{"reason":"customer_manual","total_price":null}'::jsonb where order_id='${manual}'`)
  await policy('selected')
  for (let i = 0; i < 2; i++) await scalar('ledger_order_status($1,true)', [manual])
  const m = await scalar('claim_ledger_order()')
  assert.equal(m.payload.id, manual)
  await run(`set app.actor='${sender}'`)
  await scalar('ledger.b2b_receive($1)', [m.payload])
  await scalar('finish_ledger_order($1,$2,null)', [manual, m.ticket])
  await run(`set app.actor='${owner}'`)
  assert.equal((await scalar('ledger_order_status($1)', [manual])).can_cancel, false)
  await assert.rejects(run(`update orders set status='cancelled' where id='${manual}'`), /流水账/)
  const planM = await scalar('ledger.b2b_plan($1)', [manual])
  if (shipping) {
    assert.equal(planM.head.truck_no, '85864DBA')
    await actor(sender)
    await scalar('ledger.b2b_refresh_files($1,$2::jsonb)', [
      manual,
      JSON.stringify(['https://example.org/storage/v1/object/sign/order-attachments/demo']),
    ])
    await assert.rejects(scalar('ledger.b2b_view_files($1,null)', [manual]), /无接单权限/)
    await actor(owner)
    assert.equal((await scalar('ledger.b2b_view_files($1,null)', [manual])).length, 1)
  }
  assert.equal(planM.manual, true)
  assert.equal(planM.lines.length, 2)
  assert.equal(
    planM.lines.reduce((a, b) => a + b.boxes, 0),
    350,
  )
  assert.equal(await available(), 140)
  await assert.rejects(scalar('ledger.b2b_confirm($1,$2)', [manual, planM]), /填写/)
  const priced = { ...planM, manual_prices: { [planM.lines[0].item_id]: '5.25' } }
  const prior = await available()
  if (process.env.BRIDGE_UI) await reviewDialog('5.25')
  const confirmM = () => scalar('ledger.b2b_confirm($1,$2)', [manual, priced])
  assert.equal(await confirmM(), await confirmM())
  await install(await scalar('ledger.b2b_stock_snapshot()'))
  assert.equal(await available(), prior)
  assert.equal((await scalar('ledger_order_status($1)', [manual])).phase, 'converted')
  const ref = await confirmM()
  await assert.rejects(scalar('ledger.b2b_price_receipt($1,$2)', [manual, ref]), /无回执权限/)
  await run(`set app.actor='${sender}';update order_sync_outbox set retry_at=now() where order_id='${manual}'`)
  const receipt = await scalar('ledger.b2b_price_receipt($1,$2)', [manual, ref])
  const apply = (r) => scalar('apply_order_price_receipt($1)', [r])
  await assert.rejects(apply({ ...receipt, prices: {} }), /MISMATCH/)
  await reconcileOrderPrices(
    {
      rpc: async (name, args) => ({
        data: await (args ? scalar('apply_order_price_receipt($1)', [args.p_receipt]) : scalar(name + '()')),
      }),
    },
    { rpc: async (name, args) => ({ data: await scalar('ledger.' + name + '($1,$2)', [args.p_id, args.p_no]) }) },
  )
  assert.equal(await scalar('(select unit_price::float from order_items where order_id=$1)', [manual]), 5.25)
  await apply(receipt)
  await apply(receipt)
  assert.equal(await scalar('(select unit_price::float from order_items where order_id=$1)', [manual]), 5.25)
  assert.equal(await scalar('ledger.b2b_receive($1)', [m.payload]), manual)
  await run(`set app.actor='${owner}'`)
  assert.equal((await scalar('ledger_order_status($1)', [manual])).price_pending, false)
  assert.equal(await available(), 140)
  if (shipping) {
    await run(`insert into public.order_attachments values ('${manual}','${parent}','${parent}/${manual}/a.jpg'),('${manual}','${parent}','${parent}/${child}/b.jpg');
    update order_sync_outbox set next_poll=now()`)
    const job = (await scalar('claim_order_tracking()')).find((j) => j.order_id === manual)
    assert.deepEqual(job.files, [parent + '/' + manual + '/a.jpg'])
    await actor(sender)
    const link = 'https://example.org/storage/v1/object/sign/order-attachments/' + job.files[0] + '?token=test'
    await trackOrders(
      {
        storage: {
          from(bucket) {
            assert.equal(bucket, 'order-attachments')
            return {
              createSignedUrls(paths, ttl) {
                assert.equal(ttl, 900)
                assert.deepEqual(paths, job.files)
                return { data: [{ signedUrl: link }] }
              },
            }
          },
        },
        rpc: async (name, args) => ({
          data:
            name === 'claim_order_tracking'
              ? [job]
              : await scalar('apply_order_tracking($1,$2,$3)', [args.p_id, args.p_lease, args.p_result]),
        }),
      },
      {
        rpc: async (name, args) => ({
          data: await scalar('ledger.' + name + '($1,$2)', [
            args.p_id,
            args.p_links ? JSON.stringify(args.p_links) : args.p_change,
          ]),
        }),
      },
    )
    await actor(owner)
    assert.deepEqual(await scalar('ledger.b2b_view_files($1,null)', [manual]), [link])
  }
  const statusOf = (k) => scalar('ledger_order_status($1)', [k])
  await sync()
  assert.equal((await statusOf(manual)).tracking.actual.length, 2)
  await actor(buyer)
  assert.equal((await statusOf(manual)).tracking.actual[0].price, undefined)
  await run(`update accounts set can_view_prices=true where id='${child}'`)
  assert.equal((await statusOf(manual)).tracking.actual[0].price, 5.25)
  await run(`update ledger.sales_orders set sales_doc_no='S1',converted_at=now() where order_no='${ref}';
    insert into ledger.sales_lines(doc_no,src_order_no,customer_id,model,grade,color,bin,boxes,sqm,price,usd) values('S1','${ref}',1,'M','1级','D1','A',300,432,5,2160)`)
  await sync()
  assert.equal((await statusOf(manual)).tracking.actual[0].boxes, 300)
  if (shipping)
    assert.equal(await scalar("(select ledger_progress->>'status' from orders where id=$1)", [manual]), 'accounted')
  await run("insert into ledger.sales_doc_audit values('S1',now())")
  await sync()
  assert.ok((await statusOf(manual)).tracking.shipped_at)
  if (shipping) {
    assert.equal(await scalar("(select ledger_progress->>'status' from orders where id=$1)", [manual]), 'shipped')
    assert.equal((await statusOf(manual)).tracking.invoice, 'invoicing')
    await run("insert into ledger.didox_docs values('S1','等对方签')")
    await sync()
    assert.equal((await statusOf(manual)).tracking.invoice, 'signing')
    await run("update ledger.didox_docs set st='已签'")
    await sync()
    assert.equal((await statusOf(manual)).tracking.invoice, 'signed')
    await run('begin')
    for (const account of ['2_cash', '3_export']) {
      await run(
        `update ledger.b2b_orders set payload=jsonb_set(payload,'{account}','"${account}"') where id='${manual}'`,
      )
      await sync()
      assert.equal((await statusOf(manual)).tracking.invoice, null)
      assert.ok((await statusOf(manual)).tracking.accounted_at)
    }
    await run('rollback')
  }
  await run('update ledger.sales_doc_audit set out_at=null')
  await sync()
  assert.equal((await statusOf(manual)).tracking.shipped_at, null)
  await run(
    "delete from direct_child_orders; update ledger.customers set check_mode='核价',account='现金美金' where id=1",
  )
  const createDraft = async (extra = false) => {
    const k = await order(buyer, 3, 6)
    if (extra)
      await run(`insert into order_items(order_id,product_id,unit_price,price_snapshot,boxes,m2_per_box,stock_level,color_code)
      select order_id,product_id,unit_price,price_snapshot,1,m2_per_box,stock_level,color_code from order_items where order_id='${k}'`)
    await scalar('review_child_order($1,true)', [k])
    const draft = await scalar('claim_ledger_order()')
    await actor(sender)
    await scalar('ledger.b2b_receive($1)', [draft.payload])
    await scalar('finish_ledger_order($1,$2,null)', [k, draft.ticket])
    await actor(owner)
    return k
  }
  const draft = await createDraft()
  await sync()
  const item = await scalar('(select id from order_items where order_id=$1)', [draft])
  const change = (v, action, n = 4) =>
    scalar("request_order_change($1,$2,$3,$4,'test')", [draft, v, action, { [item]: n }])
  const first = await scalar('ledger.b2b_plan($1)', [draft])
  await actor(buyer)
  await assert.rejects(change(0, 'edit', 999), /STOCK_SHORTAGE/)
  await change(0, 'edit')
  await sync()
  assert.equal((await statusOf(draft)).reviewable, true)
  assert.equal(await available(), 136)
  await assert.rejects(scalar('ledger.b2b_plan($1)', [draft]))
  await actor(buyer)
  await assert.rejects(change(1, 'approve'), /FORBIDDEN/)
  await actor(owner)
  await change(1, 'approve')
  await sync()
  await assert.rejects(scalar('ledger.b2b_confirm($1,$2)', [draft, first]), /刷新/)
  await change(2, 'cancel')
  await sync()
  assert.equal((await statusOf(draft)).tracking.cancelled_by, 'customer')
  assert.equal(await available(), 140)
  const actions = await timeline(draft)
  assert.equal(actions.find((e) => e.action === 'cancel').actorRole, 'parent')
  assert.equal(actions.find((e) => e.action === 'edit').actorRole, 'child')
  assert.equal(actions.find((e) => e.action === 'approve').actorRole, 'parent')
  await actor(buyer)
  assert.deepEqual(await timeline(created), [])
  assert.equal((await timeline(draft)).find((e) => e.action === 'cancel').actorRole, 'parent')
  await actor(owner)
  const rejectedDraft = await createDraft()
  await scalar('ledger.b2b_reject($1,0)', [rejectedDraft])
  await sync()
  assert.equal((await statusOf(rejectedDraft)).tracking.cancelled_by, 'staff')
  assert.equal(await available(), 140)
  assert.equal((await timeline(rejectedDraft)).find((e) => e.action === 'declined').actorRole, 'clerk')
  const multi = await createDraft(true)
  await sync()
  const counts = await scalar(
    '(select jsonb_object_agg(id,case when boxes=1 then 0 else 2 end) from order_items where order_id=$1)',
    [multi],
  )
  await scalar("request_order_change($1,0,'edit',$2,'new note')", [multi, counts])
  await sync()
  assert.equal((await scalar('(select payload from ledger.b2b_orders where id=$1)', [multi])).items.length, 1)
  assert.equal(await scalar('(select remark from orders where id=$1)', [multi]), 'new note')
  assert.equal(await available(), 138)
  await scalar("request_order_change($1,1,'cancel','{}','')", [multi])
  await sync()
  const race = await createDraft()
  await sync()
  const racePlan = await scalar('ledger.b2b_plan($1)', [race])
  await scalar("request_order_change($1,0,'cancel','{}','')", [race])
  const winner = await scalar('ledger.b2b_confirm($1,$2,1)', [race, racePlan])
  await sync()
  assert.equal((await statusOf(race)).conflict, true)
  assert.equal((await statusOf(race)).tracking.number, winner)
  assert.equal(await available(), 137)
  await install(await scalar('ledger.b2b_stock_snapshot()'))
  assert.equal(await available(), 137)
  await run(`update ledger.sales_orders set void_at=now() where order_no='${winner}'`)
  await sync()
  assert.equal((await statusOf(race)).tracking.cancelled_by, 'staff')
  const competing = await createDraft()
  const full = await createDraft()
  await sync()
  const otherTile = crypto.randomUUID()
  await run(`update products set conversion_rate=1.44 where id='${product}';
    insert into products(id,model,conversion_rate) values('${otherTile}','M2',1.44);
    insert into stock_colors(product_id,stock_level,color_code,boxes) values('${otherTile}',2,'B',12)`)
  const quote = await scalar('(select price_snapshot from order_items where order_id=$1)', [full])
  const replace = (revision, boxes, keep = true, target = full) =>
    scalar("submit_order_edit($1,$2,$3,$4,$5,'edited')", [
      target,
      buyer,
      revision,
      child,
      {
        items: [
          ...(keep
            ? [
                {
                  product_id: product,
                  stock_level: 1,
                  color_code: 'D1',
                  boxes: 2,
                  m2_per_box: 1.44,
                  price_snapshot: quote,
                  unit_price: 5,
                },
              ]
            : []),
          {
            product_id: otherTile,
            stock_level: 2,
            color_code: 'B',
            boxes,
            m2_per_box: 1.44,
            price_snapshot: { ...quote, grade: '2级' },
            unit_price: 5,
          },
        ],
      },
    ])
  await assert.rejects(replace(0, 5), /FORBIDDEN/)
  await run(`update accounts set uzi_erp_category_key='贾汉' where id='${parent}'`)
  await assert.rejects(replace(0, 13), /STOCK_SHORTAGE/)
  const stalePlan = await scalar('ledger.b2b_plan($1)', [competing])
  await replace(0, 5, false, competing)
  const issued = await scalar('ledger.b2b_confirm($1,$2,1)', [competing, stalePlan])
  await sync()
  assert.equal((await statusOf(competing)).tracking.number, issued)
  assert.equal((await statusOf(competing)).conflict, true)
  assert.equal(await scalar('(select product_id from order_items where order_id=$1)', [competing]), product)
  assert.equal(await scalar('(select count(*)::int from edit_reservations)'), 0)
  await replace(0, 5)
  await assert.rejects(replace(0, 4), /ORDER_CHANGED/)
  assert.equal(await scalar('(select held::int from b2b_held_stock() where product_id=$1)', [otherTile]), 5)
  await sync()
  assert.equal((await statusOf(full)).reviewable, true)
  assert.equal(await scalar('(select count(*)::int from order_items where order_id=$1)', [full]), 2)
  await scalar("request_order_change($1,1,'approve','{}','')", [full])
  await sync()
  await replace(2, 7, false)
  await sync()
  assert.equal(await scalar('(select boxes from order_items where order_id=$1)', [full]), 7)
  assert.equal((await timeline(full)).filter((e) => e.revision !== undefined).length, 3)
  assert.equal(await scalar('(select count(*)::int from edit_reservations)'), 0)
  assert.equal((await scalar('order_edit_catalog($1)', [full])).find((x) => x.model === 'M2').available, 12)
  const finalQuote = {
    items: [
      {
        product_id: product,
        stock_level: 1,
        color_code: 'D1',
        boxes: 4,
        m2_per_box: 1.44,
        price_snapshot: quote,
        unit_price: 5,
      },
    ],
  }
  await scalar("submit_order_edit($1,$2,3,$3,$4,'final')", [full, buyer, child, finalQuote])
  await sync()
  await assert.rejects(scalar('ledger.b2b_plan($1)', [full]))
  await scalar("request_order_change($1,4,'approve','{}','')", [full])
  await sync()
  const finalPlan = await scalar('ledger.b2b_plan($1)', [full])
  assert.equal(finalPlan.revision, 5)
  assert.equal(finalPlan.lines[0].boxes, 4)
  if (process.env.BRIDGE_UI) await reviewDialog(null, true)
  const finalNumber = await scalar('ledger.b2b_confirm($1,$2,1)', [full, finalPlan])
  await sync()
  await install(await scalar('ledger.b2b_stock_snapshot()'))
  assert.equal(await scalar('(select backend_reference from order_stock_holds where order_id=$1)', [full]), finalNumber)
  assert.equal((await statusOf(full)).tracking.actual[0].boxes, 4)
  console.log('PASS: pilot isolation, full replacement, reapproval, inventory delta, history')
  console.log('PASS: edits, reapproval, conflict, price scope, actuals, gate rollback, both cancellations')
  console.log('PASS: 350 manual boxes, two bins, price feedback, replay, 140 available')
  console.log(
    'PASS: parent, review, rejection, exception, duplicate delivery, price and bin guards, sales order, atomic stock handoff',
  )
} catch (e) {
  console.error(e.stack, e.where, e.position, e.query?.slice(+e.position - 60, +e.position + 90))
  process.exitCode = 1
} finally {
  await db.close()
}
