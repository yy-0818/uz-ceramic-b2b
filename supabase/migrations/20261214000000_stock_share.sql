-- One row per Ledger category and SKU. Bits 1/2 represent the allowed grades.
create table public.ledger_stock_access (
  category text not null, product_id uuid not null references public.products(id) on delete cascade,
  levels integer not null check(levels in (1,2,3)), primary key(category, product_id)
);
alter table public.ledger_stock_access enable row level security;
revoke all on public.ledger_stock_access from public, anon, authenticated;

create function public.sync_inventory_and_shares(p_fetched_at timestamptz,p_products jsonb,p_sheets jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; n integer;
begin
  if jsonb_typeof(p_sheets) is distinct from 'array' or jsonb_array_length(p_sheets)=0 then
    raise exception 'Missing Ledger rules';
  end if;
  result:=public.sync_ledger_inventory(p_fetched_at,p_products);
  delete from public.ledger_stock_access;
  insert into public.ledger_stock_access(category,product_id,levels)
    select c.category,p.id,bit_or(m.value::int)
    from jsonb_array_elements(p_sheets) s
    cross join lateral jsonb_array_elements_text(s->'parents') c(category)
    cross join lateral jsonb_each_text(s->'models') m
    join public.products p on p.model=m.key
    group by c.category,p.id;
  get diagnostics n=row_count;
  return result||jsonb_build_object('stock_share_grants',n);
end $$;
revoke all on function public.sync_inventory_and_shares(timestamptz,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.sync_inventory_and_shares(timestamptz,jsonb,jsonb) to service_role;

-- Manual assignments supplement unmatched models. Old bulk writes cannot widen a restricted grade.
create function public.stock_access_mask(p_account uuid,p_product uuid)
returns integer language sql stable security definer set search_path='' as $$
  select coalesce((
    select coalesce(s.levels,case when
      exists(select 1 from public.account_products ap where ap.account_id=a.id and ap.product_id=p.id and ap.is_visible)
      or exists(select 1 from public.customer_group_mappings m where m.account_id=a.id and m.customer_group=p.stock_group and m.is_active)
      then 3 else 0 end)
    from public.accounts a join public.products p on p.id=p_product
    left join public.ledger_stock_access s on s.category=a.uzi_erp_category_key and s.product_id=p.id
    where a.id=p_account and a.parent_id is null and a.status='active' and not a.uzi_erp_archived
  ),0)
$$;
revoke all on function public.stock_access_mask(uuid,uuid) from public,anon,authenticated;

create or replace function public.customer_can_view_product(p_product uuid,p_stock_group text)
returns boolean language sql stable security definer set search_path='' as $$
  select public.stock_access_mask(public.catalog_customer_account(),p_product)>0
$$;
create function public.customer_can_view_grade(p_product uuid,p_grade integer)
returns boolean language sql stable security definer set search_path='' as $$
  select p_grade in (1,2) and (public.stock_access_mask(public.catalog_customer_account(),p_product)&p_grade)>0
$$;
revoke all on function public.customer_can_view_grade(uuid,integer) from public,anon;
grant execute on function public.customer_can_view_grade(uuid,integer) to authenticated;
drop policy stock_colors_read on public.stock_colors;
create policy stock_colors_read on public.stock_colors for select to authenticated using (
  (select public.is_admin()) or (select public.is_catalog_guest()) or public.customer_can_view_grade(product_id,stock_level)
);

-- Legacy per-product snapshots contain both grade totals. Restricted accounts
-- must read the filtered color view instead of those unfiltered snapshots.
alter view public.v_customer_product_visibility set (security_invoker=true);
drop policy ap_customer_select on public.account_products;
create policy ap_customer_select on public.account_products for select to authenticated using (
  is_visible and account_id=(select public.catalog_customer_account())
  and public.customer_can_view_grade(product_id,1) and public.customer_can_view_grade(product_id,2)
);

-- Caller comes from the verified JWT, never from a customer-supplied account ID.
create function public.stock_share_scope(p_caller uuid,p_models text[])
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('category',a.uzi_erp_category_key,
    'levels',coalesce(jsonb_object_agg(p.model,public.stock_access_mask(a.id,p.id)) filter(where p.id is not null),'{}'),
    'manual',coalesce(jsonb_object_agg(p.model,public.stock_access_mask(a.id,p.id)) filter(where p.id is not null and s.product_id is null),'{}'))
  from public.users u join public.accounts child on child.id=u.account_id
  join public.accounts a on a.id=coalesce(child.parent_id,child.id)
  left join public.products p on p.model=any(p_models)
  left join public.ledger_stock_access s on s.category=a.uzi_erp_category_key and s.product_id=p.id
  where u.id=p_caller and u.role in ('customer','fin_customer') and not u.staff_disabled
    and child.status='active' and not child.uzi_erp_archived and a.status='active' and not a.uzi_erp_archived
  group by a.id,a.uzi_erp_category_key
$$;
revoke all on function public.stock_share_scope(uuid,text[]) from public,anon,authenticated;
grant execute on function public.stock_share_scope(uuid,text[]) to service_role;

create or replace function public.ledger_price_order_context(p_caller uuid, p_account uuid, p_sub uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare actor public.users; selected public.accounts; item jsonb; product public.products; result jsonb := '[]';
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception '仅允许服务端查价'; end if;
  select * into actor from public.users where id = p_caller and not staff_disabled;
  if actor.role is null or actor.role not in ('admin','customer','fin_customer') then raise exception '无查价权限'; end if;
  if actor.role <> 'admin' and p_account is distinct from (select coalesce(parent_id,id) from public.accounts where id=actor.account_id) then
    raise exception '无权查询其他客户价格';
  end if;
  if not exists(select 1 from public.accounts where id=p_account and parent_id is null and status='active' and not uzi_erp_archived) then
    raise exception '客户主账号不可用'; end if;
  select * into selected from public.accounts where id=p_sub and parent_id=p_account and status='active' and not uzi_erp_archived;
  if selected.id is null then raise exception '客户账户不可用'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 500 then raise exception '明细须为 1 至 500 行'; end if;
  for item in select * from jsonb_array_elements(p_items) loop
    if coalesce(item->>'boxes','') !~ '^[1-9][0-9]*$' or coalesce(item->>'stock_level','1') not in ('1','2') then raise exception '数量或等级无效'; end if;
    select * into product from public.products where id=(item->>'product_id')::uuid for share;
    if product.id is null then raise exception '商品不存在'; end if;
    if (public.stock_access_mask(p_account,product.id) & coalesce((item->>'stock_level')::integer,1))=0 then
      raise exception '商品未分配给当前客户'; end if;
    result := result || jsonb_build_array(jsonb_build_object(
      'product_id',product.id,'boxes',(item->>'boxes')::integer,'stock_level',coalesce((item->>'stock_level')::integer,1),'color_code',item->>'color_code',
      'm2_per_box',case when item->>'stock_level'='2' then coalesce(product.conversion_rate_level2,product.conversion_rate) else product.conversion_rate end,
      'category',product.category
    ));
  end loop;
  return jsonb_build_object('erp_customer_id',selected.uzi_erp_customer_id,'items',result);
end;
$$;

create or replace function public.create_unpriced_customer_order_internal(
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
    if (public.stock_access_mask(p_account,line.product_id) & coalesce(line.stock_level,1))=0 then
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
