-- 流水账是价格来源；这里只保存稳定映射及下单快照。
create table public.ledger_customer_price_links (
  account_id uuid primary key references public.accounts(id),
  erp_customer_id uuid not null,
  ledger_customer_id bigint not null check (ledger_customer_id > 0),
  updated_at timestamptz not null default now()
);
create table public.ledger_product_price_links (
  product_id uuid not null references public.products(id),
  stock_level smallint not null check (stock_level in (1,2)),
  ledger_product_id bigint not null check (ledger_product_id > 0),
  updated_at timestamptz not null default now(),
  primary key(product_id, stock_level)
);
alter table public.ledger_customer_price_links enable row level security;
alter table public.ledger_product_price_links enable row level security;
revoke all on public.ledger_customer_price_links, public.ledger_product_price_links from public, anon, authenticated;
grant select, insert, update, delete on public.ledger_customer_price_links, public.ledger_product_price_links to service_role;

-- 老单仍按原来的 UZS/箱计算，不回填或重算历史计价口径。
alter table public.orders add column currency text not null default 'UZS' check (currency in ('USD','UZS'));
alter table public.orders alter column currency set default 'USD';
alter table public.order_items add column price_basis text not null default 'box' check (price_basis in ('box','m2'));
alter table public.order_items alter column price_basis set default 'm2';
alter table public.order_items add column price_snapshot jsonb;
alter table public.order_items add constraint m2_positive_price check(price_basis='box' or unit_price is null or unit_price > 0);
alter table public.order_items drop column line_total;
alter table public.order_items alter column unit_price type numeric(18,4);
alter table public.order_items add column line_total numeric(18,2) generated always as (
  case when price_basis = 'box' then boxes * coalesce(unit_price,0)
       when unit_price is null then null else round(boxes * m2_per_box * unit_price,2) end
) stored;

create function public.ledger_price_order_context(p_caller uuid, p_account uuid, p_sub uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare actor public.users; selected public.accounts; item jsonb; product public.products; result jsonb := '[]'; customer_id bigint;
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
  select l.ledger_customer_id into customer_id from public.ledger_customer_price_links l
    where l.account_id=p_sub and l.erp_customer_id=selected.uzi_erp_customer_id;
  for item in select * from jsonb_array_elements(p_items) loop
    if coalesce(item->>'boxes','') !~ '^[1-9][0-9]*$' or coalesce(item->>'stock_level','1') not in ('1','2') then raise exception '数量或等级无效'; end if;
    select * into product from public.products where id=(item->>'product_id')::uuid for share;
    if product.id is null then raise exception '商品不存在'; end if;
    if not exists(select 1 from public.account_products ap where ap.account_id=p_account and ap.product_id=product.id and ap.is_visible)
      and not exists(select 1 from public.customer_group_mappings m where m.customer_group=product.stock_group and m.account_id=p_account and m.is_active) then
      raise exception '商品未分配给当前客户'; end if;
    result := result || jsonb_build_array(jsonb_build_object(
      'product_id',product.id,'boxes',(item->>'boxes')::integer,'stock_level',coalesce((item->>'stock_level')::integer,1),'color_code',item->>'color_code',
      'm2_per_box',case when item->>'stock_level'='2' then coalesce(product.conversion_rate_level2,product.conversion_rate) else product.conversion_rate end,
      'ledger_product_id',(select l.ledger_product_id from public.ledger_product_price_links l where l.product_id=product.id and l.stock_level=coalesce((item->>'stock_level')::integer,1))
    ));
  end loop;
  return jsonb_build_object('ledger_customer_id',customer_id,'items',result);
end;
$$;
revoke all on function public.ledger_price_order_context(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ledger_price_order_context(uuid,uuid,uuid,jsonb) to service_role;

-- 映射批量保存必须原子提交；缺价不产生伪映射。
create function public.save_ledger_price_links(p_customers jsonb, p_products jsonb)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare item jsonb; erp uuid;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception '仅允许服务端管理价格映射'; end if;
  perform pg_advisory_xact_lock(647681915);
  for item in select * from jsonb_array_elements(p_customers) loop
    select uzi_erp_customer_id into erp from public.accounts where id=(item->>'account_id')::uuid and parent_id is not null and not uzi_erp_archived for share;
    if erp is null or erp is distinct from (item->>'erp_customer_id')::uuid then raise exception '客户身份已变化'; end if;
    if item->>'ledger_customer_id' is null then
      delete from public.ledger_customer_price_links where account_id=(item->>'account_id')::uuid;
    else
      insert into public.ledger_customer_price_links(account_id,erp_customer_id,ledger_customer_id)
      values((item->>'account_id')::uuid,erp,(item->>'ledger_customer_id')::bigint)
      on conflict(account_id) do update set erp_customer_id=excluded.erp_customer_id,ledger_customer_id=excluded.ledger_customer_id,updated_at=now();
    end if;
  end loop;
  for item in select * from jsonb_array_elements(p_products) loop
    if item->>'ledger_product_id' is null then
      delete from public.ledger_product_price_links where product_id=(item->>'product_id')::uuid and stock_level=(item->>'stock_level')::smallint;
    else
      insert into public.ledger_product_price_links(product_id,stock_level,ledger_product_id)
      values((item->>'product_id')::uuid,(item->>'stock_level')::smallint,(item->>'ledger_product_id')::bigint)
      on conflict(product_id,stock_level) do update set ledger_product_id=excluded.ledger_product_id,updated_at=now();
    end if;
  end loop;
end;
$$;
revoke all on function public.save_ledger_price_links(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_ledger_price_links(jsonb,jsonb) to service_role;

alter function public.create_live_customer_order(uuid,uuid,uuid,jsonb,text,jsonb) rename to create_unpriced_customer_order_internal;
revoke all on function public.create_unpriced_customer_order_internal(uuid,uuid,uuid,jsonb,text,jsonb) from public,anon,authenticated,service_role;
create function public.create_live_customer_order(p_caller uuid,p_account uuid,p_sub uuid,p_items jsonb,p_remark text,p_snapshot jsonb,p_quote jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare context jsonb; result jsonb; item jsonb; supplied jsonb; idx integer := 0;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception '仅允许服务端创建订单'; end if;
  perform pg_advisory_xact_lock(647681915);
  context := public.ledger_price_order_context(p_caller,p_account,p_sub,p_items);
  if p_quote->>'currency' is distinct from 'USD' or p_quote->>'price_basis' is distinct from 'm2'
    or jsonb_typeof(p_quote->'items') is distinct from 'array' or jsonb_array_length(p_quote->'items') <> jsonb_array_length(p_items) then raise exception '价格快照缺失'; end if;
  for item in select * from jsonb_array_elements(context->'items') loop
    supplied := p_quote->'items'->idx;
    if (supplied - 'price_snapshot' - 'unit_price' - 'line_total') is distinct from item
      or (supplied#>>'{price_snapshot,ledger_customer_id}')::bigint is distinct from (context->>'ledger_customer_id')::bigint
      or (supplied#>>'{price_snapshot,ledger_product_id}')::bigint is distinct from (item->>'ledger_product_id')::bigint
      or supplied#>>'{price_snapshot,currency}' is distinct from 'USD'
      or supplied#>>'{price_snapshot,price_basis}' is distinct from 'm2'
      or supplied->'unit_price' is distinct from supplied#>'{price_snapshot,unit_price}'
      or (supplied#>>'{price_snapshot,pricing_date}')::date is distinct from (now() at time zone 'Asia/Tashkent')::date
      or abs(extract(epoch from now()-(supplied#>>'{price_snapshot,captured_at}')::timestamptz)) > 120
      or supplied#>>'{price_snapshot,captured_at}' is null then raise exception '客户、商品或价格映射已变化，请重试'; end if;
    idx := idx+1;
  end loop;
  result := public.create_unpriced_customer_order_internal(p_caller,p_account,p_sub,p_items,p_remark,p_snapshot);
  update public.order_items oi set unit_price=(q->>'unit_price')::numeric,price_snapshot=q->'price_snapshot'
  from jsonb_array_elements(p_quote->'items') q
  where oi.order_id=(result->>'id')::uuid and oi.product_id=(q->>'product_id')::uuid
    and oi.stock_level=(q->>'stock_level')::integer and oi.color_code is not distinct from q->>'color_code';
  return result;
end;
$$;
revoke all on function public.create_live_customer_order(uuid,uuid,uuid,jsonb,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.create_live_customer_order(uuid,uuid,uuid,jsonb,text,jsonb,jsonb) to service_role;

create function public.protect_order_price_snapshot() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.price_basis is distinct from old.price_basis or new.m2_per_box is distinct from old.m2_per_box
    or (new.price_snapshot is distinct from old.price_snapshot and not (old.price_snapshot is null and auth.role()='service_role')) then
    raise exception '下单价格快照和计价单位不可修改'; end if;
  return new;
end;
$$;
create trigger protect_order_price_snapshot before update on public.order_items for each row execute function public.protect_order_price_snapshot();
create function public.guard_priced_order() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.currency is distinct from old.currency then raise exception '订单币种不可修改'; end if;
  if new.status in ('audited','accounted','shipped') and old.status is distinct from new.status and exists (
    select 1 from public.order_items where order_id=new.id and (unit_price is null or unit_price <= 0)
  ) then raise exception '订单还有待报价商品'; end if;
  return new;
end;
$$;
create trigger guard_priced_order before update on public.orders for each row execute function public.guard_priced_order();
drop policy if exists orders_customer_insert on public.orders;

create function public.guard_order_finance_currency() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.currency is distinct from (select currency from public.orders where id=new.order_id) then raise exception '流水币种与订单不一致'; end if;
  return new;
end;
$$;
create trigger guard_order_finance_currency before insert or update on public.finance_ledger for each row execute function public.guard_order_finance_currency();
