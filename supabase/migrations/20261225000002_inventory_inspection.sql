-- Keep provenance alongside the last successful Ledger grants, without changing grant calculation.
create table public.inventory_sheet_snapshot (
  singleton boolean primary key default true check(singleton),
  fetched_at timestamptz not null, sheets jsonb not null
);
alter table public.inventory_sheet_snapshot enable row level security;
revoke all on public.inventory_sheet_snapshot from public,anon,authenticated;

alter function public.sync_inventory_and_shares(timestamptz,jsonb,jsonb) rename to apply_inventory_grants;
revoke all on function public.apply_inventory_grants(timestamptz,jsonb,jsonb) from public,anon,authenticated,service_role;
create function public.sync_inventory_and_shares(p_fetched_at timestamptz,p_products jsonb,p_sheets jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  result := public.apply_inventory_grants(p_fetched_at,p_products,p_sheets);
  insert into public.inventory_sheet_snapshot(fetched_at,sheets) values(p_fetched_at,p_sheets)
  on conflict(singleton) do update set fetched_at=excluded.fetched_at,sheets=excluded.sheets;
  return result;
end $$;
revoke all on function public.sync_inventory_and_shares(timestamptz,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.sync_inventory_and_shares(timestamptz,jsonb,jsonb) to service_role;

-- No identity switching. Only staff with BOTH permissions can inspect a target.
create function public.inspect_inventory(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare family uuid; cat text; can_read boolean; use_reserved boolean; result jsonb;
begin
  if auth.uid() is null or public.is_admin() is not true
    or staff_access.permits('{accounts}') is not true or staff_access.permits('{inventory}') is not true
  then raise insufficient_privilege; end if;

  select p.id,p.uzi_erp_category_key,
    a.id=p.id or coalesce(g.inventory,true),
    exists(select from public.users u where u.account_id=a.id and public.reservation_parent(u.id)=p.id)
  into family,cat,can_read,use_reserved
  from public.accounts a join public.accounts p on p.id=coalesce(a.parent_id,a.id)
  left join public.child_inventory_grants g on g.child_id=a.id and g.parent_id=p.id
  where a.id=p_account and p.parent_id is null and p.status='active' and a.status='active'
    and not p.uzi_erp_archived and not a.uzi_erp_archived
    and p.legacy_retired_at is null and a.legacy_retired_at is null;
  if family is null or can_read is not true then return jsonb_build_object('allowed',false); end if;

  with manual as materialized (
    select distinct customer_group from public.customer_group_mappings where account_id=family and is_active
  ), scope as materialized (
    select p.id,p.model,p.stock_group, s.levels is not null auto, m.customer_group is not null manual,
      coalesce(s.levels,3) levels
    from public.products p
    left join public.ledger_stock_access s on s.category=cat and s.product_id=p.id
    left join manual m on m.customer_group=p.stock_group
    where s.product_id is not null or m.customer_group is not null
  ), held as (
    select product_id,stock_level,color_code,sum(n) n from (
      select product_id,stock_level,color_code,boxes-reserved_boxes n from public.order_stock_holds
        where cancelled_at is null and backend_reference is null
      union all select product_id,stock_level,color_code,boxes from public.edit_reservations
    ) h group by 1,2,3
  ), used as (
    select reservation_owner,product_id,stock_level,color_code,sum(reserved_boxes) n
    from public.order_stock_holds where reserved_boxes>0 and cancelled_at is null and backend_reference is null
    group by 1,2,3,4
  ), quantities as (
    select c.product_id,c.stock_level,c.color_code,greatest(c.boxes-coalesce(h.n,0),0) available,0 reserved
    from public.stock_colors c join scope s on s.id=c.product_id and (s.levels & c.stock_level)>0
    left join held h using(product_id,stock_level,color_code) where c.stock_level in (1,2)
    union all
    select f.product_id,f.stock_level,f.color_code,0,greatest(f.boxes-coalesce(u.n,0),0)
    from public.family_stock f left join used u on
      (f.owner_key,f.product_id,f.stock_level,f.color_code)=(u.reservation_owner,u.product_id,u.stock_level,u.color_code)
    where use_reserved and f.category=cat and (public.stock_access_mask(family,f.product_id) & f.stock_level)>0
  ), shades as (
    select product_id,stock_level,color_code,sum(available) a,sum(reserved) r from quantities
    where available+reserved>0 group by 1,2,3
  ), balance as (
    select product_id,jsonb_agg(jsonb_build_array(color_code,stock_level,a,r) order by stock_level,color_code) colors
    from shades group by product_id
  ), rows as (
    select p.model,p.stock_group,s.auto,s.manual,coalesce(s.levels,public.stock_access_mask(family,p.id)) levels,b.colors
    from scope s full join balance b on b.product_id=s.id
    join public.products p on p.id=coalesce(s.id,b.product_id)
  )
  select jsonb_build_object('allowed',true,'category',cat,'synced',(select fetched_at from public.ledger_inventory_sync_state),
    'groups',coalesce((select jsonb_agg(customer_group order by customer_group) from manual),'[]'),
    'sheets',(select coalesce(jsonb_agg(jsonb_build_object('no',x->'no','name',x->'name',
       'groups',x->'grps','models',x->'models') order by (x->>'no')::integer),'[]')
       from jsonb_array_elements(sheets) x where x->'parents' ? cat),
    'rows',coalesce((select jsonb_agg(to_jsonb(r) order by model) from rows r),'[]'))
    into result from (select (select sheets from public.inventory_sheet_snapshot) sheets) snap;
  if not exists(select from public.inventory_sheet_snapshot) then result:=result-'sheets'; end if;
  return result;
end $$;
revoke all on function public.inspect_inventory(uuid) from public,anon;
grant execute on function public.inspect_inventory(uuid) to authenticated;
