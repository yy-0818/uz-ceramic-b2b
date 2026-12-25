// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { historyParams } from '../supabase/functions/uzi-erp-customers/history'

it('rejects cross-family, retired, mismatched and unauthorized history requests', () => {
  const base = { status: 'active', account_name: '', company_name: '', account_type: '', inn: '' }
  const parent = { ...base, id: 'p', parent_id: null, uzi_erp_category_key: 'X' }
  const sub = {
    ...base,
    id: 's',
    parent_id: 'p',
    uzi_erp_customer_id: 'e',
    can_view_balance: true,
    can_view_prices: false,
  }
  const erp = {
    id: 'e',
    category: 'X',
    customer_name: 'buyer',
    ledger_customer_id: 123,
    is_active: true,
    account_level: 1,
    tax_number: null,
  }
  const profile = { role: 'customer', account_id: 's' }
  const links = [parent, sub, { ...sub, id: 's2', uzi_erp_customer_id: 'e2' }]
  const customers = [erp, { ...erp, id: 'e2', ledger_customer_id: 456 }]
  expect(historyParams({}, customers, links, profile, false)?.args).toMatchObject({ p_ids: [123], p_prices: false })
  expect(historyParams({ customer: 456 }, customers, links, profile, false)).toBeNull()
  expect(historyParams({ mode: 'ledger' }, customers, links, profile, false)).toBeNull()
  expect(historyParams({ customer: 123 }, customers, links, profile, true)).toBeNull()
  expect(historyParams({}, [{ ...erp, category: 'Y' }], links, profile, false)).toBeNull()
  expect(historyParams({}, customers, [parent, { ...sub, legacy_retired_at: 'x' }], profile, false)).toBeNull()
  expect(historyParams({}, customers, links, { ...profile, account_id: 'p' }, false)?.args.p_ids).toEqual([123, 456])
})
it('installs read-only RPC and reconciles scoped fixtures without duplicating platform sales', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
 create schema ledger;create schema auth;create role anon;create role authenticated;
 create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000123'::uuid$$;
 set search_path=ledger,public;
 create table app_users(id uuid,name text,active boolean,full_admin boolean,perms text[]);
 insert into app_users values(auth.uid(),'B2B 库存同步',true,false,array['b2b:bal','b2b:stock']);
 create table customers(id bigint,name text,account text,deleted_at date,use_status text);
 insert into customers values(1,'A','现金美金',null,'在用'),(2,'B','现金美金',null,'在用');
 create table sales_orders(id bigint primary key,customer_id bigint,order_no text,doc_date date,sales_doc_no text,truck_no text,converted_at date,void_at date);
 insert into sales_orders values(1,1,'O1',current_date,'S1',null,current_date,null),(2,1,'O2',current_date,'S2',null,current_date,null),(3,1,'O3',current_date,null,null,null,null);
 create table sales_order_lines(id bigint,order_no text,line_no int,model text,grade text,color text,spec text,boxes numeric,sqm numeric,price numeric,usd numeric,deleted_at date);
 create table sales_lines(id bigint,customer_id bigint,doc_date date,doc_no text,src_order_no text,is_return boolean,truck_no text,model text,grade text,color text,spec text,boxes numeric,sqm numeric,price numeric,usd numeric,rate numeric,deleted_at date);
 insert into sales_lines(id,customer_id,doc_date,doc_no,src_order_no,is_return,model,usd,boxes,spec)values
 (1,1,current_date,'S1','O1',false,'12A',10,1,'tile'),(2,1,current_date,'S2','O2',false,'12B',20,2,'tile'),
 (3,2,current_date,'S1',null,false,'secret',100,10,'tile'),(4,1,current_date,'R1',null,true,'12A',-3,-1,'tile'),
 (5,1,current_date,'S1','O1',false,'fee',2,99,'差价');
 create view v_sales_calc as select *,usd amt,sqm real_sqm from sales_lines where deleted_at is null;
 create table b2b_orders(order_no text);insert into b2b_orders values('O2');
 create table pay_for_one(receipt_id bigint,target_id bigint);create table pay_for(payer_id bigint,target_id bigint,from_date date,stop_date date);
 create table v_receipts_bal(id bigint,date date,customer_id bigint,bal_name text,pay_to text,bal_usd numeric,bal_uzs numeric,deposit_id bigint,deleted_at date);
 insert into v_receipts_bal values(1,current_date,1,'A',null,50,null,null,null),(2,current_date,1,'A',null,60,null,42,null);
 create table customer_statements(id bigint,customer_id bigint,customer_name text,start_date date,end_date date,recon_date date,batch_no text,prev_balance numeric,balance numeric,confirmed_sales numeric,system_sales numeric,rebate numeric,receipts numeric,diff numeric,deleted_at date);
 insert into customer_statements(id,customer_id,customer_name,end_date,batch_no,balance) values(1,1,'A',current_date-1,'DZ',0);
 create table customer_statement_docs(id bigint,statement_id bigint,doc_no text,doc_date date,sys_amt numeric,deleted_at date);
 insert into customer_statement_docs values(1,1,'XSCK-TEST',current_date-1,42,null);
 create function recon_legacy(date) returns table(k text,upto date) language sql as $$select 'a'::text,current_date-3$$;
 create function recon_docs(date) returns setof text language sql as $$select 'none'::text$$;
 create function rpt_customers(date) returns table(customer_id bigint,balance numeric) language sql as $$select 1::bigint,21::numeric$$;
 create function rpt_customer_detail(text,text,date) returns table(kind text,amt numeric) language sql as $$values('对账',0::numeric),('收款',50),('销售',-29)$$;`)
    const script = (name: string) => readFileSync('supabase/ledger/history/' + name + '.sql', 'utf8')
    await db.exec(script('01_preflight'))
    await db.exec(script('02_install'))
    await db.exec('grant usage on schema ledger to authenticated')
    await db.exec(script('03_verify'))
    const query = async (mode: string, price = true) =>
      (
        await db.query<{ j: any }>('select ledger.b2b_history_v1(array[1]::bigint[],$1,null,null,null,1,$2) j', [
          mode,
          price,
        ])
      ).rows[0]!.j
    const sales = await query('sales', false)
    expect(sales.rows.map((r: any) => r.doc).sort()).toEqual(['S1', 'S2'])
    expect(JSON.stringify(sales)).not.toContain('secret')
    expect(sales.rows.every((r: any) => r.usd == null && r.lines.every((l: any) => l.price == null))).toBe(true)
    const orders = await query('orders', false)
    expect(orders.rows.map((r: any) => r.doc).sort()).toEqual(['O3', 'R1', 'S1'])
    expect(JSON.stringify(orders)).not.toContain('secret')
    expect(orders.rows.find((r: any) => r.doc === 'S1')).toMatchObject({ boxes: 1, usd: null, amount: null })
    expect(orders.rows.find((r: any) => r.doc === 'S1').lines[0]).not.toHaveProperty('price')
    const ledger = await query('ledger')
    expect(ledger.rows).toHaveLength(4)
    expect(ledger.rows[0]).toMatchObject({ matched: true, running: 21 })
    expect((await query('statements')).rows[0]).toMatchObject({
      doc: 'DZ',
      lines: { docs: [{ amount: null, system: 42 }] },
    })
    expect((await query('receipts')).rows).toHaveLength(1)
    await db.exec(
      "insert into v_receipts_bal values(3,current_date,2,'A','A',10,null,null,null),(4,current_date,2,'A','A',20,null,null,null);insert into pay_for_one values(3,1)",
    )
    expect((await query('receipts')).rows.map((r: any) => r.doc)).toEqual(['#3', '#1'])
    expect((await query('ledger')).rows[0].matched).toBe(false)
    await db.exec(
      'update v_receipts_bal set date=current_date-2 where id=3;update sales_lines set doc_date=current_date-2 where id=2;update customer_statements set end_date=current_date-3',
    )
    const filtered = await db.query<{ j: any }>(
      "select ledger.b2b_history_v1(array[1]::bigint[],'ledger',current_date,null,null,1,true) j",
    )
    expect(filtered.rows[0]!.j.rows[0].running).toBe(31)
    await expect(query('ledger', false)).rejects.toThrow()
    await db.exec("update ledger.app_users set perms='{}'")
    await expect(query('orders')).rejects.toThrow()
  } finally {
    await db.close()
  }
}, 30000)
