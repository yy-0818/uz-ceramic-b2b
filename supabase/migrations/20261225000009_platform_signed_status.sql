create or replace function public.platform_order_page(
  p_query text default '', p_start date default null, p_end date default null,
  p_status text default 'all', p_lane text default '', p_before timestamptz default null,
  p_id uuid default null, p_limit integer default 50
) returns jsonb language sql stable security invoker set search_path='' as $$
with viewer as materialized (
  select users.role='customer' and accounts.parent_id is not null as child
  from public.users left join public.accounts on accounts.id=users.account_id
  where users.id=auth.uid() and not users.staff_disabled and users.role in ('customer','fin_customer','admin')
    and (users.role<>'admin' or users.is_super_admin or users.staff_permissions is null or 'orders'=any(users.staff_permissions))
), source as (
  select orders.id,orders.order_no,orders.created_at,orders.status::text as native,orders.parent_review::text as review,
    orders.shipped_at,orders.ledger_progress as progress,orders.customer_snapshot->>'truck_no' as plate,
    concat_ws(' ',orders.customer_snapshot#>>'{account,account_name}',orders.customer_snapshot#>>'{account,company_name}',
      orders.customer_snapshot#>>'{account,inn}',orders.customer_snapshot#>>'{sub_account,account_name}',
      orders.customer_snapshot#>>'{sub_account,company_name}',orders.customer_snapshot#>>'{sub_account,inn}',
      parent.account_name,parent.company_name,parent.inn,branch.account_name,branch.company_name,branch.inn) as names,
    false as is_child,null::jsonb as items
  from viewer join public.orders on not viewer.child
  left join public.accounts parent on parent.id=orders.account_id
  left join public.accounts branch on branch.id=orders.sub_account_id
  union all
  select child.id,child.order_no,child.created_at,child.status::text,child.parent_review::text,child.shipped_at,
    child.ledger_progress,child.truck_no,concat_ws(' ',child.account->>'account_name',child.account->>'company_name',
      child.sub_account->>'account_name',child.sub_account->>'company_name',child.sub_account->>'inn'),true,child.items
  from viewer join public.child_orders child on viewer.child
), states as (
  select id,created_at,coalesce(progress->>'review',review) as approval,
    (native='shipped' or shipped_at is not null or progress->>'status'='shipped' or nullif(progress->>'shipped_at','') is not null) as dispatched,
    (nullif(btrim(progress->>'doc'),'') is not null or (progress is null and native='accounted')) as needs_shipping,
    case when native='cancelled' or progress->>'status'='cancelled' or nullif(progress->>'cancelled_by','') is not null then 'cancelled'
      when progress->>'invoice'='signed' then 'accounted'
      when native='shipped' or shipped_at is not null or progress->>'status'='shipped' or nullif(progress->>'shipped_at','') is not null then 'shipped'
      when progress is not null then case when nullif(btrim(progress->>'doc'),'') is not null then 'issued' else 'pending' end
      when native='audited' then 'pending' else native end as stage
  from source
  where (p_start is null or created_at>=p_start::timestamp at time zone 'Asia/Tashkent')
    and (p_end is null or created_at<(p_end+1)::timestamp at time zone 'Asia/Tashkent')
    and (p_query='' or strpos(lower(concat_ws(' ',order_no,plate,names,progress->>'number',progress->>'doc',
          coalesce(progress->>'status',native))),lower(p_query))>0
      or (replace(p_query,'-','')<>'' and strpos(lower(replace(order_no,'-','')),lower(replace(p_query,'-','')))>0)
      or case when is_child then exists(select from jsonb_array_elements(items) item
          where strpos(lower(item#>>'{product,model}'),lower(p_query))>0)
        else exists(select from public.order_items lines join public.products product on product.id=lines.product_id
          where lines.order_id=source.id and strpos(lower(product.model),lower(p_query))>0) end)
), matches as materialized (
  select id,created_at,case when stage='cancelled' or approval in ('rejected','cancelled') then 'closed'
    when approval='pending' then 'review' when dispatched then 'done'
    when needs_shipping then 'ship' else 'follow' end as lane
  from states where p_status='all' or stage=p_status
), selected as (
  select * from matches where (p_lane='' or lane=p_lane) and (p_before is null or (created_at,id)<(p_before,p_id))
  order by created_at desc,id desc limit greatest(1,least(200,p_limit))
)
select jsonb_build_object('total',count(*) filter(where p_lane='' or lane=p_lane),
  'counts',jsonb_build_object('review',count(*) filter(where lane='review'),
    'follow',count(*) filter(where lane='follow'),'ship',count(*) filter(where lane='ship')),
  'ids',coalesce((select jsonb_agg(id order by created_at desc,id desc) from selected),'[]'::jsonb))
from matches
$$;
revoke all on function public.platform_order_page(text,date,date,text,text,timestamptz,uuid,integer) from public,anon;
grant execute on function public.platform_order_page(text,date,date,text,text,timestamptz,uuid,integer) to authenticated;
