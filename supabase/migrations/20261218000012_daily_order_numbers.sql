-- Separate namespace from legacy YYYYMMDDnnnnnn. Counter rolls back with the order.
create table public.tileport_order_days (
  business_date date primary key,
  last_number integer not null check (last_number > 0)
);
alter table public.tileport_order_days enable row level security;
revoke all on public.tileport_order_days from public,anon,authenticated;

create or replace function public.fn_generate_order_no()
returns varchar language plpgsql set search_path='' as $$
declare
  d date := (statement_timestamp() at time zone 'Asia/Tashkent')::date;
  n integer;
begin
  insert into public.tileport_order_days as days (business_date,last_number)
  values (d,1)
  on conflict (business_date) do update set last_number=days.last_number+1
  returning last_number into n;
  -- Never truncate 1000 to 100.
  return to_char(d,'YYYY-MM-DD') || '-' || lpad(n::text,greatest(3,length(n::text)),'0');
end $$;
revoke all on function public.fn_generate_order_no() from public,anon,authenticated;

create or replace view public.child_orders with (security_barrier=true) as
 select o.id,o.order_no,o.account_id,o.sub_account_id,o.status,o.parent_review,o.created_at,
 o.remark,o.accounted_at,o.shipped_at,o.currency,
 jsonb_build_object('account_name',coalesce(o.customer_snapshot#>>'{account,account_name}',p.account_name),'company_name',coalesce(o.customer_snapshot#>>'{account,company_name}',p.company_name)) account,
 jsonb_build_object('id',a.id,'company_name',o.customer_snapshot#>>'{sub_account,company_name}','account_name',coalesce(o.customer_snapshot#>>'{sub_account,account_name}',a.account_name),'inn',coalesce(o.customer_snapshot#>>'{sub_account,inn}',a.inn)) sub_account,
 (select jsonb_agg((case when a.can_view_prices then to_jsonb(i)
 else (to_jsonb(i)-'unit_price'-'line_total'-'price_snapshot') ||
 jsonb_build_object('unit_price',null,'line_total',null,'price_snapshot',null) end)
 ||jsonb_build_object('product',jsonb_build_object('model',pr.model,'category',pr.category,'conversion_rate',pr.conversion_rate)))
 from public.order_items i join public.products pr on pr.id=i.product_id where i.order_id=o.id) items,o.ledger_progress
 from public.orders o join public.accounts a on a.id=o.sub_account_id and a.parent_id=o.account_id
 join public.accounts p on p.id=a.parent_id
 where a.id=public.current_account_id() and public.current_user_role()='customer' and a.user_id=auth.uid()
 and a.status='active' and not a.uzi_erp_archived and p.status='active' and not p.uzi_erp_archived;
