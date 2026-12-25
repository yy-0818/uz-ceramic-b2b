import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { it, expect } from 'vitest'

it('limits inspection to authorized staff and keeps sheet provenance separate from stock calculations', async () => {
  const db = new PGlite()
  const [parent, child] = [crypto.randomUUID(), crypto.randomUUID()]
  try {
    await db.exec(`
create role anon;create role authenticated;create role service_role;
create schema auth;create schema staff_access;
create function auth.uid() returns uuid language sql as $$ select '${parent}'::uuid $$;
create function public.is_admin() returns boolean language sql as $$select current_setting('test.admin')::boolean$$;
create function staff_access.permits(text[]) returns boolean language sql as $$select $1[1]=any(string_to_array(current_setting('test.permissions'),','))$$;
create function reservation_parent(uuid) returns uuid language sql as $$select '${parent}'::uuid$$;
create function stock_access_mask(uuid,uuid) returns integer language sql as $$select 3$$;
create function sync_inventory_and_shares(timestamptz,jsonb,jsonb) returns jsonb language sql as $$select '{"done":true}'::jsonb$$;
create table accounts(id uuid,parent_id uuid,uzi_erp_category_key text,status text default 'active',uzi_erp_archived boolean default false,legacy_retired_at timestamp);
create table users(id uuid,account_id uuid);
create table child_inventory_grants(child_id uuid,parent_id uuid,inventory boolean);
create table customer_group_mappings(account_id uuid,customer_group text,is_active boolean);
create table ledger_stock_access(category text,product_id uuid,levels int);
create table products(id uuid default gen_random_uuid(),model text,stock_group text);
create table stock_colors(product_id uuid,stock_level int,color_code text,boxes int);
create table family_stock(category text,owner_key text,like stock_colors);
create table edit_reservations(like stock_colors);
create table order_stock_holds(like stock_colors,reservation_owner text,reserved_boxes int,cancelled_at timestamp,backend_reference text);
create table ledger_inventory_sync_state(fetched_at timestamptz);
insert into accounts(id,parent_id,uzi_erp_category_key)values('${parent}',null,'P'),('${child}','${parent}',null);
insert into users values('${parent}','${parent}');
insert into child_inventory_grants values('${child}','${parent}',false);
insert into products(model,stock_group) values('A','G'),('B','Z'),('C','Z');
insert into ledger_stock_access select 'P',id,1 from products where model in ('A','B');
insert into customer_group_mappings values('${parent}','G',true);
insert into stock_colors select id,1,'D1',10 from products;
insert into stock_colors select id,2,'D2',500 from products;
insert into family_stock select 'P','P',id,1,'D1',5 from products where model='A';
insert into family_stock select 'Q','Q',id,1,'D1',99 from products;
insert into order_stock_holds select id,1,'D1',4,'P',1,null,null from products where model='A';
insert into edit_reservations select id,1,'D1',2 from products where model='A';
set test.admin='false'; set test.permissions='accounts,inventory';
`)
    await db.exec(await readFile('supabase/migrations/20261225000002_inventory_inspection.sql', 'utf8'))
    const inspect = async (id = parent) =>
      (
        await db.query<{ r: { allowed: boolean; rows: unknown[]; sheets: unknown[] } }>(
          'select inspect_inventory($1) r',
          [id],
        )
      ).rows[0]!.r
    await expect(inspect()).rejects.toThrow()
    await db.exec("set test.admin='true'; set test.permissions='accounts'")
    await expect(inspect()).rejects.toThrow()
    await db.exec("set test.permissions='inventory'")
    await expect(inspect()).rejects.toThrow()
    await db.exec("set test.permissions='inventory,accounts'")
    expect((await inspect()).sheets).toBeUndefined()
    await db.exec(
      `select sync_inventory_and_shares(now(),'[]','[{"no":1,"name":"One","parents":["P"],"grps":[{"g":"GD"}],"models":{"A":1}},{"no":2,"name":"Two","parents":["Q"]}]')`,
    )
    await db.exec('set role authenticated')
    await expect(db.query('select * from inventory_sheet_snapshot')).rejects.toThrow()
    const report = await inspect()
    await db.exec('reset role')
    expect(report.sheets).toEqual([{ no: 1, name: 'One', groups: [{ g: 'GD' }], models: { A: 1 } }])
    expect(report.rows).toHaveLength(2)
    expect(report.rows[0]).toMatchObject({ model: 'A', auto: true, manual: true, levels: 1, colors: [['D1', 1, 5, 4]] })
    expect(await inspect(child)).toEqual({ allowed: false })
    await db.exec('update child_inventory_grants set inventory=true')
    expect((await inspect(child)).rows[0]).toMatchObject({ colors: [['D1', 1, 5, 0]] })
    await db.exec("update accounts set status='disabled'")
    expect(await inspect()).toEqual({ allowed: false })
  } finally {
    await db.close()
  }
})
