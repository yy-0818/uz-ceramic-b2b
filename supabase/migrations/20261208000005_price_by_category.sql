-- 价格按产品类别取值；复用已有账户目录，不再维护 B2B 逐账户/逐型号价格绑定。
-- 旧绑定表保留供历史追溯，但移出所有查价、管理和下单路径。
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
    if not exists(select 1 from public.account_products ap where ap.account_id=p_account and ap.product_id=product.id and ap.is_visible)
      and not exists(select 1 from public.customer_group_mappings m where m.customer_group=product.stock_group and m.account_id=p_account and m.is_active) then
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
revoke all on function public.ledger_price_order_context(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ledger_price_order_context(uuid,uuid,uuid,jsonb) to service_role;


create or replace function public.create_live_customer_order(p_caller uuid,p_account uuid,p_sub uuid,p_items jsonb,p_remark text,p_snapshot jsonb,p_quote jsonb)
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
      or supplied#>>'{price_snapshot,erp_customer_id}' is distinct from context->>'erp_customer_id'
      or supplied#>>'{price_snapshot,product_code}' is distinct from nullif(btrim((regexp_split_to_array(item->>'category','[、;；,，]'))[1]),'')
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


revoke all on public.ledger_customer_price_links,public.ledger_product_price_links from service_role;
revoke all on function public.save_ledger_price_links(jsonb,jsonb) from service_role;
