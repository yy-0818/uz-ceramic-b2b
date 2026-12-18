-- Only disclose order-scoped labels. The ledger reports roles, not staff names.
create or replace function public.order_edit_history(p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 o public.orders;
 bridge jsonb;
 tracking jsonb;
 customer jsonb;
begin
 select * into o from public.orders where id=p_id;
 if not found then return '[]'; end if;
 bridge := public.ledger_order_status(p_id,false);
 -- Local orders without a bridge can show their status log only.
 if bridge is null and not (coalesce(public.is_admin(),false) or exists(
    select from public.users u join public.accounts a on a.id=u.account_id
    where u.id=auth.uid() and not u.staff_disabled and u.role in ('customer','fin_customer')
      and a.status='active' and not a.uzi_erp_archived and
      (a.id=o.account_id or (a.id=o.sub_account_id and a.parent_id=o.account_id and a.user_id=u.id))
 )) then return '[]'; end if;

 tracking := bridge->'tracking';
 select jsonb_build_object('name',a.account_name,'inn',a.inn,'company',o.customer_snapshot#>>'{sub_account,company_name}')
 into customer from public.accounts a where a.id=coalesce(o.sub_account_id,o.account_id);

 return (
 with events(at,action,actor,source,outcome,details) as (
   select o.created_at,'submitted',o.created_by,null::text,'accepted','{}'::jsonb
   union all
   select c.created_at,c.request->>'action',c.actor,null,c.outcome,jsonb_build_object(
     'revision',c.request->'revision','note',c.request->>'remark','oldNote',c.prior->>'remark',
     'before',(select jsonb_agg(x-'quote'-'price') from jsonb_array_elements(c.prior->'items') x),
     'after',(select jsonb_agg(x-'quote'-'price') from jsonb_array_elements(c.request->'items') x),
     'boxes',c.request->'boxes')
   from public.order_changes c where bridge is not null and c.order_id=p_id
   union all
   select o.parent_reviewed_at,o.parent_review,o.parent_reviewed_by,'parent','accepted','{}'
   where o.parent_review in ('approved','rejected') and o.parent_reviewed_at is not null
   union all
   select l.changed_at,case when l.to_status='cancelled' then 'cancel' else l.to_status end,
     l.changed_by,null,'accepted','{}'
   from public.order_status_log l where l.order_id=p_id and l.to_status in ('accounted','shipped','cancelled')
     and not (l.to_status='cancelled' and (tracking->>'cancelled_by' is not null or o.parent_review='rejected'))
     and not (l.to_status='accounted' and tracking->>'accounted_at' is not null)
     and not (l.to_status='shipped' and tracking->>'shipped_at' is not null)
   union all
   select (tracking->>'cancelled_at')::timestamptz,
     case when tracking->>'cancelled_by'='customer' then 'cancel'
          when tracking->>'number' is null then 'declined' else 'voided' end,
     null,case when tracking->>'cancelled_by'='staff' then 'clerk' else 'customer' end,'accepted','{}'
   where tracking->>'cancelled_by'='staff' or (tracking->>'cancelled_by'='customer' and not exists(
     select from public.order_changes c where c.order_id=p_id and c.request->>'action'='cancel' and c.outcome='accepted'))
   union all
   select (tracking->>(stage||'_at'))::timestamptz,stage,null,'backOffice','accepted','{}'
   from unnest(array['accounted','shipped']) stage where tracking->>(stage||'_at') is not null
 )
 select coalesce(jsonb_agg(e.details || jsonb_build_object(
   'at',e.at,'action',e.action,'outcome',e.outcome,'customer',customer,
   'actorRole',coalesce(e.source,case
      when u.account_id=o.account_id and u.role in ('customer','fin_customer') then 'parent'
      when u.account_id=o.sub_account_id and u.role in ('customer','fin_customer') then 'child'
      when u.role in ('admin','checker','warehouse','finance') then 'backOffice'
      else 'unknown' end),
   'actor',case when u.role in ('customer','fin_customer') and u.account_id in (o.account_id,o.sub_account_id)
     then a.account_name end
 ) order by e.at desc nulls last,e.action),'[]')
 from events e left join public.users u on u.id=e.actor left join public.accounts a on a.id=u.account_id
 );
end $$;
revoke all on function public.order_edit_history(uuid) from public,anon;
grant execute on function public.order_edit_history(uuid) to authenticated;
