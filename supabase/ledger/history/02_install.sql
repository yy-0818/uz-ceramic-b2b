-- 安装一个受限读取接口，只为同步专用账号增加 b2b:history，不修改业务数据或普通员工权限。
begin;
set local lock_timeout='3s';
create or replace function ledger.b2b_history_v1(
 p_ids bigint[], p_mode text, p_start date, p_end date, p_query text, p_page integer, p_prices boolean
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 today date := (now() at time zone 'Asia/Tashkent')::date;
 cid bigint := p_ids[1];
 acct text;
 customer_key text;
 cutoff date;
 legacy date;
 summary jsonb;
 result jsonb;
begin
 if not exists (select from ledger.app_users a where a.id=auth.uid() and a.active and not a.full_admin
   and a.name='B2B 库存同步' and 'b2b:stock'=any(a.perms) and 'b2b:bal'=any(a.perms)
   and 'b2b:history'=any(a.perms)) then raise insufficient_privilege using message='无历史业务读取权限'; end if;
 if coalesce(cardinality(p_ids),0) not between 1 and 2000 or p_mode is null or
    p_mode not in ('orders','sales','returns','pending','void','ledger','receipts','open','statements','posted')
    or p_page is null or p_page not between 1 and 100000 or length(p_query)>80 or p_start>p_end
 then raise exception '无效查询'; end if;
 if p_mode in ('ledger','receipts','open','statements','posted') then
   if cardinality(p_ids)<>1 or not coalesce(p_prices,false) then raise insufficient_privilege; end if;
   select lower(trim(name)),account into strict customer_key,acct from ledger.customers
     where id=cid and deleted_at is null and use_status<>'停用';
   if (select count(*) from ledger.customers where deleted_at is null and lower(trim(name))=customer_key)<>1
     then raise exception '同名客户需核对归属'; end if;
   select max(end_date) into cutoff from ledger.customer_statements where deleted_at is null
     and customer_id=cid and lower(trim(customer_name))=customer_key and end_date<today;
   select upto into legacy from ledger.recon_legacy(today) where k=customer_key;
   -- 当前余额直接使用流水账日报口径。展示明细按 ID 再过滤，不可靠的记录不下发。
   select jsonb_build_object('balance',round(b.balance,2),'asOf',today,'cutoff',cutoff,
     'opening',round(t.opening,2),'sales',round(t.sales,2),'received',round(t.received,2))
   into summary from ledger.rpt_customers(today) b cross join lateral (
     select coalesce(sum(amt) filter(where kind='对账'),0) opening,
       coalesce(-sum(amt) filter(where kind='销售'),0) sales,
       coalesce(sum(amt) filter(where kind='收款'),0) received
     from ledger.rpt_customer_detail(customer_key,acct,today)
   ) t where b.customer_id=cid;
 end if;
 with clients as (
   select id,name,account from ledger.customers where id=any(p_ids) and deleted_at is null and use_status<>'停用'
 ), sales as (
   select s.customer_id customer,s.doc_date as day,s.doc_no doc,
     case when bool_or(s.is_return) then 'return' else 'sale' end kind,
     coalesce(max(o.order_no),(select min(x.order_no) from ledger.sales_orders x where x.customer_id=s.customer_id and x.sales_doc_no=s.doc_no)) origin,max(s.truck_no) plate,
     case when p_prices then sum(s.usd) end usd,
     case when p_prices then -sum(s.amt) end amount,
     case when p_mode in ('ledger','open','posted') then
       s.doc_date>coalesce(legacy,date '2025-02-28') and s.doc_no not in (select ledger.recon_docs(today)) end unsettled,
     sum(case when s.spec='差价' then 0 else coalesce(s.boxes,0) end) boxes,
     sum(s.real_sqm) sqm,
     jsonb_agg(jsonb_strip_nulls(jsonb_build_object('model',s.model,'grade',s.grade,'color',s.color,'spec',s.spec,
       'boxes',case when s.spec<>'差价' or s.spec is null then s.boxes end,'sqm',s.real_sqm,
       'price',case when p_prices then s.price end,'usd',case when p_prices then s.usd end,
       'rate',case when p_prices then s.rate end)) order by s.id) lines
   from ledger.v_sales_calc s join ledger.sales_lines raw on raw.id=s.id join clients c on c.id=s.customer_id
   left join ledger.sales_orders o on o.customer_id=s.customer_id and o.order_no=raw.src_order_no
   where p_mode in ('orders','sales','returns','ledger','open','posted') and s.doc_date<=today
     and (p_mode in ('ledger','open') or ((p_start is null or s.doc_date>=p_start) and (p_end is null or s.doc_date<=p_end)))
     and (s.is_return or p_mode not in ('orders','sales','returns') or not exists(
       select from ledger.b2b_orders b join ledger.sales_orders x on x.order_no=b.order_no
       where x.customer_id=s.customer_id and (x.order_no=raw.src_order_no or x.sales_doc_no=s.doc_no)))
   group by s.customer_id,s.doc_date,s.doc_no
 ), pending as (
   select o.customer_id,o.doc_date,o.order_no,
     case when o.void_at is not null then 'void' when o.converted_at is not null then 'converted' else 'pending' end,
     o.sales_doc_no,o.truck_no,case when p_prices then sum(l.usd) end,null::numeric,null::boolean,
     sum(l.boxes),sum(l.sqm),jsonb_agg(jsonb_strip_nulls(jsonb_build_object('model',l.model,'grade',l.grade,
       'color',l.color,'spec',l.spec,'boxes',l.boxes,'sqm',l.sqm,'price',case when p_prices then l.price end,
       'usd',case when p_prices then l.usd end)) order by l.line_no) filter(where l.id is not null)
   from ledger.sales_orders o join clients c on c.id=o.customer_id
   left join ledger.sales_order_lines l on l.order_no=o.order_no and l.deleted_at is null
   where p_mode in ('orders','pending','void') and o.doc_date<=today
     and not exists(select from ledger.b2b_orders b where b.order_no=o.order_no)
     and not exists(select from ledger.sales_lines s where s.deleted_at is null and s.customer_id=o.customer_id
       and (s.src_order_no=o.order_no or s.doc_no=o.sales_doc_no))
   group by o.id
 ), received as (
   select cid,r.date,'#'||r.id,case when v.amount<0 then 'refund' else 'receipt' end,null,null,null::numeric,
    v.amount,r.date>coalesce(cutoff,date '2025-02-28'),null::numeric,null::numeric,null::jsonb
   from ledger.v_receipts_bal r
   cross join lateral (select case when acct='开票公账' then r.bal_uzs else r.bal_usd end amount) v
   where p_mode in ('ledger','open','receipts') and r.deleted_at is null and r.deposit_id is null and r.date<=today
     and lower(trim(r.bal_name))=customer_key and coalesce(
       (select o.target_id from ledger.pay_for_one o where o.receipt_id=r.id),
       (select f.target_id from ledger.pay_for f where f.payer_id=r.customer_id and r.date>=f.from_date
         and (f.stop_date is null or r.date<f.stop_date)),r.customer_id)=cid
 ), statements as (
   select cid,t.end_date,coalesce(t.batch_no,'#'||t.id),'statement',null,null,null::numeric,t.balance,false,
     null::numeric,null::numeric,
     jsonb_build_object('from',t.start_date,'confirmed',t.confirmed_sales,'system',t.system_sales,'opening',t.prev_balance,
       'received',t.receipts,'rebate',t.rebate,'difference',t.diff,'date',t.recon_date,
       'docs',(select jsonb_agg(jsonb_build_object('doc',d.doc_no,'day',d.doc_date,'amount',d.ok_amt,'system',d.sys_amt) order by d.id)
        from ledger.customer_statement_docs d where d.statement_id=t.id and d.deleted_at is null))
   from ledger.customer_statements t where p_mode='statements' and t.customer_id=cid
     and lower(trim(t.customer_name))=customer_key and t.deleted_at is null and t.end_date<=today
 ), records as (
   select * from sales union all select * from pending union all select * from received union all select * from statements
 ), sequenced as (
   select records.*,
     case when p_mode in ('ledger','open') and unsettled then
       (summary->>'opening')::numeric + sum(amount) filter(where unsettled) over
         (order by day,doc,kind rows unbounded preceding) end running,
     case when p_mode in ('ledger','open') then
       round((summary->>'opening')::numeric + coalesce(sum(amount) filter(where unsettled) over (),0),2)
         = (summary->>'balance')::numeric and summary is not null end matched
   from records
 ), filtered as (
   select r.*,c.name,case when c.account='开票公账' then 'UZS' else 'USD' end currency
   from sequenced r join clients c on c.id=r.customer
   where (p_start is null or day>=p_start) and (p_end is null or day<=p_end)
     and case p_mode when 'open' then unsettled when 'returns' then kind='return' when 'sales' then kind='sale'
         when 'void' then kind='void' when 'pending' then kind='pending' else true end
     and (coalesce(p_query,'')='' or strpos(lower(concat_ws(' ',doc,origin,plate,c.name,
       (select string_agg(x->>'model',' ') from jsonb_array_elements(case when jsonb_typeof(lines)='array' then lines else '[]'::jsonb end) x))),lower(p_query))>0)
 ), page as (
   select * from filtered order by day desc,doc desc,customer,kind offset (p_page-1)*25 limit 26
 )
 select jsonb_build_object('summary',summary,'more',count(*)>25,'rows',coalesce(
   (select jsonb_agg(to_jsonb(z) order by day desc,doc desc,customer,kind) from
     (select * from page order by day desc,doc desc,customer,kind limit 25) z),'[]'::jsonb))
 into result from page;
 return result;
end $$;
revoke all on function ledger.b2b_history_v1(bigint[],text,date,date,text,integer,boolean) from public,anon,authenticated;
grant execute on function ledger.b2b_history_v1(bigint[],text,date,date,text,integer,boolean) to authenticated;
-- 仅为现有专用同步账号追加本接口专用标识，不授予员工销售、收款、审批权限。
do $$

begin
 if (select count(*) from ledger.app_users where active and not full_admin and name='B2B 库存同步'
    and 'b2b:bal'=any(perms) and 'b2b:stock'=any(perms))<>1 then raise exception '请核对专用同步账号'; end if;
 update ledger.app_users set perms=array_append(perms,'b2b:history') where active and not full_admin and name='B2B 库存同步'
   and 'b2b:bal'=any(perms) and 'b2b:stock'=any(perms) and not ('b2b:history'=any(perms));
end $$;
commit;
