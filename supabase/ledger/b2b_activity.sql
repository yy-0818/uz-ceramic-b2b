-- Run only in the source Ledger project. Scope to the existing B2B service identity.
begin;
create or replace function ledger.b2b_activity()
returns table(category text, as_of date, sale_days int, last_sale date, sales_usd numeric, receipts_usd numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  d date := (now() at time zone 'Asia/Tashkent')::date;
  fx numeric;
begin
  if auth.uid() is distinct from '3945ab44-35ff-42fe-b6f0-0c38e82910e7'::uuid then
    raise insufficient_privilege;
  end if;
  select min(b.rate) into fx from ledger.b2b_credit() b
    having count(distinct b.rate)=1;
  if fx is null or fx <= 0 then raise exception 'Missing sales FX'; end if;
  return query
  with customers as (
    select c.id, btrim(c.category) grp, case when c.account='开票公账' then fx else 1 end divisor
    from ledger.customers c where c.deleted_at is null
  ), sales as (
    select c.grp, count(distinct s.doc_date) filter(where not s.is_return and s.real_sqm>0)::int days,
      max(s.doc_date) filter(where not s.is_return and s.real_sqm>0) latest, sum(s.amt/c.divisor) total
    from ledger.v_sales_calc s join customers c on c.id=s.customer_id
    where s.doc_date between d-89 and d group by c.grp
  ), receipts as (
    select c.grp, sum(case when r.account='1账户' then r.uzs/fx else r.usd end) total
    from ledger.customer_receipts r
    left join ledger.pay_for p on p.payer_id=r.customer_id and r.date>=p.from_date
      and (p.stop_date is null or r.date<p.stop_date)
    join customers c on c.id=coalesce(p.target_id,r.customer_id)
    where r.deleted_at is null and r.date between d-89 and d group by c.grp
  )
  select g.grp,d,coalesce(s.days,0),s.latest,round(coalesce(s.total,0),2),round(coalesce(r.total,0),2)
  from (select distinct grp from customers) g
  left join sales s using(grp) left join receipts r using(grp);
end $$;
revoke all on function ledger.b2b_activity() from public,anon,authenticated;
grant execute on function ledger.b2b_activity() to authenticated;
commit;
