alter table public.stock_colors add column boxes_per_pallet integer check (boxes_per_pallet between 1 and 999);

create or replace function public.sync_ledger_inventory(p_fetched_at timestamptz, p_products jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  product_count int;
  color_count int;
begin
  if p_fetched_at is null or jsonb_typeof(p_products) is distinct from 'array'
     or jsonb_array_length(p_products) = 0 then
    raise exception 'Invalid or empty Ledger inventory snapshot';
  end if;

  perform pg_advisory_xact_lock(647681914);
  if exists (select 1 from public.ledger_inventory_sync_state where fetched_at >= p_fetched_at) then
    raise exception 'A newer Ledger inventory snapshot is already installed';
  end if;

  insert into public.products (model, category, conversion_rate, stock_group, conversion_rate_level2)
  select model, category, conversion_rate, stock_group, conversion_rate_level2
  from jsonb_to_recordset(p_products) as item(
    model text, category text, conversion_rate numeric, stock_group text, conversion_rate_level2 numeric
  )
  where conversion_rate > 0
  on conflict (model) do update
  set conversion_rate_level2 = excluded.conversion_rate_level2
  where products.conversion_rate_level2 is distinct from excluded.conversion_rate_level2;

  if exists (
    select 1 from jsonb_array_elements(p_products) item
    where not exists (select 1 from public.products p where p.model = item->>'model')
      and jsonb_array_length(item->'colors') > 0
  ) then
    raise exception 'A stocked model has no valid square-meters-per-box conversion';
  end if;

  with desired as materialized (
    select p.id as product_id, c.color_code, c.stock_level, c.boxes, c.boxes_per_pallet
    from jsonb_array_elements(p_products) item
    join public.products p on p.model = item->>'model'
    cross join lateral jsonb_to_recordset(item->'colors') c(color_code text, stock_level smallint, boxes int, boxes_per_pallet int)
  ), removed as (
    delete from public.stock_colors old
    where not exists (
      select 1 from desired d
      where (d.product_id, d.color_code, d.stock_level) = (old.product_id, old.color_code, old.stock_level)
    )
  ), written as (
    insert into public.stock_colors(product_id, color_code, stock_level, boxes, boxes_per_pallet)
    select product_id, color_code, stock_level, boxes, boxes_per_pallet from desired
    on conflict (product_id, color_code, stock_level) do update
    set boxes = excluded.boxes, boxes_per_pallet = excluded.boxes_per_pallet
    where (stock_colors.boxes, stock_colors.boxes_per_pallet) is distinct from (excluded.boxes, excluded.boxes_per_pallet)
  )
  select count(*) into color_count from desired;

  select count(*) into product_count
  from public.products p
  where exists (select 1 from jsonb_array_elements(p_products) item where p.model = item->>'model');

  insert into public.ledger_inventory_sync_state(singleton, fetched_at)
  values (true, p_fetched_at)
  on conflict (singleton) do update set fetched_at = excluded.fetched_at;

  return jsonb_build_object('products', product_count, 'stock_rows', color_count);
end;
$$;

create or replace view public.v_products_with_colors with (security_invoker = true) as
with available as materialized (
 select sc.product_id,sc.stock_level,sc.color_code,sc.boxes_per_pallet,greatest(sc.boxes-coalesce(h.held,0)::integer,0) boxes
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
      'boxes', sc2.boxes,
      'boxes_per_pallet', sc2.boxes_per_pallet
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
