alter table public.products add column conversion_rate_level2 numeric(10,3)
  check (conversion_rate_level2 > 0);

create table public.ledger_inventory_sync_state (
  singleton boolean primary key default true check (singleton),
  fetched_at timestamptz not null
);
alter table public.ledger_inventory_sync_state enable row level security;
revoke all on public.ledger_inventory_sync_state from anon, authenticated;

create function public.sync_ledger_inventory(p_fetched_at timestamptz, p_products jsonb)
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
  set conversion_rate_level2 = excluded.conversion_rate_level2;

  if exists (
    select 1 from jsonb_array_elements(p_products) item
    where not exists (select 1 from public.products p where p.model = item->>'model')
      and jsonb_array_length(item->'colors') > 0
  ) then
    raise exception 'A stocked model has no valid square-meters-per-box conversion';
  end if;

  delete from public.stock_colors;
  insert into public.stock_colors(product_id, color_code, stock_level, boxes)
  select p.id, c.color_code, c.stock_level, c.boxes
  from jsonb_array_elements(p_products) item
  join public.products p on p.model = item->>'model'
  cross join lateral jsonb_to_recordset(item->'colors') c(color_code text, stock_level smallint, boxes int);
  get diagnostics color_count = row_count;

  select count(*) into product_count
  from public.products p
  where exists (select 1 from jsonb_array_elements(p_products) item where p.model = item->>'model');

  insert into public.ledger_inventory_sync_state(singleton, fetched_at)
  values (true, p_fetched_at)
  on conflict (singleton) do update set fetched_at = excluded.fetched_at;

  return jsonb_build_object('products', product_count, 'stock_rows', color_count);
end;
$$;
revoke all on function public.sync_ledger_inventory(timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.sync_ledger_inventory(timestamptz, jsonb) to service_role;

create or replace view public.v_products_with_colors as
select
  p.id           as product_id,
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
    from public.stock_colors sc2
    where sc2.product_id = p.id and sc2.boxes > 0
  ) as colors,
  p.conversion_rate_level2
from public.products p
left join public.stock_colors sc on sc.product_id = p.id
group by p.id, p.model, p.category, p.conversion_rate, p.remark, p.image_url, p.display_order;


create or replace function public.create_live_customer_order(
  p_caller uuid, p_account uuid, p_sub uuid, p_items jsonb, p_remark text, p_snapshot jsonb
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare
  caller_role text;
  caller_account uuid;
  selected_sub public.accounts%rowtype;
  selected_parent public.accounts%rowtype;
  created_order public.orders%rowtype;
  line record;
begin
  select role, account_id into caller_role, caller_account from public.users where id = p_caller;
  if caller_role is null or caller_role not in ('admin','checker','customer','fin_customer') then
    raise exception '无下单权限';
  end if;
  if caller_role in ('customer','fin_customer') and p_account is distinct from (
    select coalesce(parent_id, id) from public.accounts where id = caller_account
  ) then raise exception '无权为其他客户下单'; end if;
  select * into selected_parent from public.accounts
    where id = p_account and parent_id is null and not uzi_erp_archived and status = 'active' for share;
  if selected_parent.id is null or (p_snapshot #>> '{account,account_name}') is distinct from selected_parent.uzi_erp_category_key then
    raise exception '客户类别关联已变化，请重新选择';
  end if;
  select * into selected_sub from public.accounts
    where id = p_sub and parent_id = p_account and not uzi_erp_archived and status = 'active' for share;
  if selected_sub.id is null or selected_sub.uzi_erp_customer_id is null
    or (p_snapshot->'sub_account'->>'uzi_erp_customer_id')::uuid is distinct from selected_sub.uzi_erp_customer_id then
    raise exception '客户关联已变化，请重新选择';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0
    or jsonb_array_length(p_items) > 500 then raise exception '订单明细须为 1 至 500 行'; end if;
  insert into public.orders (order_no, account_id, sub_account_id, created_by, status, remark, customer_snapshot)
    values (public.fn_generate_order_no(), p_account, p_sub, p_caller, 'pending', p_remark, p_snapshot)
    returning * into created_order;
  for line in select * from jsonb_to_recordset(p_items) as i(product_id uuid, boxes integer, stock_level integer, color_code text) loop
    if line.boxes is null or line.boxes <= 0 or coalesce(line.stock_level, 1) not in (1,2) then
      raise exception '订单数量或库存等级不合法';
    end if;
    -- Match catalog visibility: an active stock-group mapping or an explicit
    -- product assignment permits ordering. Stock deduction stays unchanged.
    if not exists (select 1 from public.account_products ap
      where ap.account_id = p_account and ap.product_id = line.product_id and ap.is_visible)
      and not exists (select 1 from public.products p
        join public.customer_group_mappings m on m.customer_group = p.stock_group
        where p.id = line.product_id and m.account_id = p_account and m.is_active) then
      raise exception '商品未分配给当前客户';
    end if;
    insert into public.order_items (order_id, product_id, boxes, m2_per_box, stock_level, color_code)
      select created_order.id, p.id, line.boxes,
        case when line.stock_level = 2 then coalesce(p.conversion_rate_level2, p.conversion_rate)
             else p.conversion_rate end,
        coalesce(line.stock_level, 1), line.color_code
      from public.products p where p.id = line.product_id;
    if not found then raise exception '商品不存在'; end if;
  end loop;
  return to_jsonb(created_order);
end;
$$;
