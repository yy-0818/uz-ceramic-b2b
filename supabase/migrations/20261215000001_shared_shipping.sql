-- StockShare and manual grants identify eligible buyers of the same physical stock.
-- Keep the source snapshot immutable. A backend invoice reference is a future handoff,
-- never inferred from a sync timestamp or from a local shipment status.
create table public.order_stock_holds (
  item_id uuid primary key references public.order_items(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  product_id uuid not null references public.products(id),
  stock_level smallint not null check(stock_level in (1,2)),
  color_code text not null,
  boxes integer not null check(boxes>0),
  reserved_at timestamptz not null default now(),
  cancelled_at timestamptz,
  backend_reference text check(length(trim(backend_reference))>0)
);
create index holds_order on public.order_stock_holds(order_id);
create index holds_open on public.order_stock_holds(product_id,stock_level,color_code)
  where cancelled_at is null and backend_reference is null;
alter table public.order_stock_holds enable row level security;
revoke all on public.order_stock_holds from public,anon,authenticated,service_role;
grant select on public.order_stock_holds to service_role;

create function public.b2b_held_stock() returns table(product_id uuid,stock_level smallint,color_code text,held bigint)
language sql stable security definer set search_path='' as $$
 select h.product_id,h.stock_level,h.color_code,sum(h.boxes) from public.order_stock_holds h
 where h.cancelled_at is null and h.backend_reference is null
 and ((select public.is_admin()) or (select public.is_catalog_guest()) or public.customer_can_view_grade(h.product_id,h.stock_level))
 group by h.product_id,h.stock_level,h.color_code
$$;
revoke all on function public.b2b_held_stock() from public,anon;
grant execute on function public.b2b_held_stock() to authenticated,service_role;

create function public.reserve_b2b_item(line public.order_items, legacy boolean) returns void language plpgsql security definer set search_path='' as $$
declare
  parent public.orders;
  shade text := coalesce(nullif(trim(line.color_code),''),'无色号');
  available bigint;
  held bigint;
begin
  select * into strict parent from public.orders where id=line.order_id for update;
  if parent.status is distinct from 'pending' and not legacy then raise exception 'ORDER_STATE_CHANGED'; end if;
  perform pg_advisory_xact_lock(647681914);
  if (public.stock_access_mask(parent.account_id,line.product_id)&line.stock_level)=0 then
    raise exception 'SHIPPING_SCOPE_REQUIRED';
  end if;
  select boxes into available from public.stock_colors where product_id=line.product_id
    and stock_level=line.stock_level and color_code=shade for update;
  if not found then raise exception 'STOCK_UNKNOWN'; end if;
  select coalesce(sum(boxes),0) into held from public.order_stock_holds where product_id=line.product_id
    and stock_level=line.stock_level and color_code=shade and cancelled_at is null and backend_reference is null;
  if line.boxes>available-held then raise exception 'STOCK_SHORTAGE'; end if;
  insert into public.order_stock_holds(item_id,order_id,product_id,stock_level,color_code,boxes)
    values(line.id,line.order_id,line.product_id,line.stock_level,shade,line.boxes);
end $$;
revoke all on function public.reserve_b2b_item(public.order_items,boolean) from public,anon,authenticated,service_role;
create function public.reserve_order_line() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform public.reserve_b2b_item(new,false);
  return new;
end $$;
revoke all on function public.reserve_order_line() from public,anon,authenticated;
create trigger reserve_order_line after insert on public.order_items for each row execute function public.reserve_order_line();

create function public.guard_held_line() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if (new.order_id,new.product_id,new.stock_level,new.color_code,new.boxes,new.m2_per_box)
    is distinct from (old.order_id,old.product_id,old.stock_level,old.color_code,old.boxes,old.m2_per_box)
    and exists(select from public.order_stock_holds where item_id=old.id)
  then raise exception 'RESERVED_LINE_IMMUTABLE'; end if;
  return new;
end $$;
revoke all on function public.guard_held_line() from public,anon,authenticated;
create trigger guard_held_line before update on public.order_items for each row execute function public.guard_held_line();

-- Retain the existing order trigger. Shipment verifies the entire order without a second deduction.
create or replace function public.fn_ship_deduct_stock()
returns trigger language plpgsql security definer set search_path='' as $$
declare line public.order_items;
begin
  if old.status=new.status then return new; end if;
  if new.status='cancelled' then
    update public.order_stock_holds set cancelled_at=now() where order_id=new.id and cancelled_at is null;
  elsif new.status in ('accounted','shipped') then
    -- Only legacy lines without a reservation need a stock check.
    if not exists(select from public.order_items where order_id=new.id) then raise exception 'EMPTY_ORDER'; end if;
    for line in select i.* from public.order_items i where i.order_id=new.id
      and not exists(select from public.order_stock_holds where item_id=i.id)
    loop
      perform public.reserve_b2b_item(line,true);
    end loop;
    if exists(
      select from public.order_items i left join public.order_stock_holds h on h.item_id=i.id
      where i.order_id=new.id and (h.item_id is null or h.cancelled_at is not null or h.boxes<>i.boxes)
    ) then raise exception 'LEGACY_HOLD_REQUIRED'; end if;
  end if;
  return new;
end $$;
revoke all on function public.fn_ship_deduct_stock() from public,anon,authenticated;

create or replace view public.v_products_with_colors with (security_invoker = true) as
with available as materialized (
 select sc.product_id,sc.stock_level,sc.color_code,greatest(sc.boxes-coalesce(h.held,0)::integer,0) boxes
 from public.stock_colors sc left join public.b2b_held_stock() h using(product_id,stock_level,color_code)
)
select
  p.id as product_id,
  p.model,
  p.category,
  p.conversion_rate,
  p.remark,
  p.image_url,
  p.display_order,
  coalesce(sum(sc.boxes) filter (where sc.stock_level = 1), 0) as total_boxes_level1,
  coalesce(sum(sc.boxes) filter (where sc.stock_level = 2), 0) as total_boxes_level2,
  (
    select json_agg(json_build_object(
      'color_code', sc2.color_code,
      'stock_level', sc2.stock_level,
      'boxes', sc2.boxes
    ) order by sc2.color_code, sc2.stock_level)
    from available sc2
    where sc2.product_id = p.id and sc2.boxes > 0
  ) as colors,
  p.conversion_rate_level2,
  p.image_urls
from public.products p
left join available sc on sc.product_id = p.id
group by p.id;

notify pgrst, 'reload schema';
