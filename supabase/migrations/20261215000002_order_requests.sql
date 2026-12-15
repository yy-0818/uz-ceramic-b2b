create table public.order_requests (
  caller uuid not null,
  operation_id uuid not null,
  payload jsonb not null,
  order_id uuid not null unique references public.orders(id),
  created_at timestamptz not null default now(),
  primary key(caller,operation_id)
);
alter table public.order_requests enable row level security;
revoke all on public.order_requests from public,anon,authenticated;

create function public.submit_customer_order(p_caller uuid,p_account uuid,p_sub uuid,p_items jsonb,
  p_remark text,p_snapshot jsonb,p_quote jsonb,p_operation uuid,p_country text,p_expected jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  request_data jsonb := jsonb_build_array(p_account,p_sub,p_items,p_remark,p_country,p_expected,coalesce(p_snapshot->>'site_price','false'));
  prior public.order_requests;
  result jsonb;
  actual jsonb;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'SERVICE_ONLY'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_caller::text || p_operation::text,0));
  select * into prior from public.order_requests where caller=p_caller and operation_id=p_operation;
  if found then
    if prior.payload is distinct from request_data then raise exception 'ORDER_REQUEST_CONFLICT'; end if;
    return (select to_jsonb(o) from public.orders o where o.id=prior.order_id);
  end if;
  select jsonb_agg((i - 'price_snapshot') ||
    case when i#>'{price_snapshot,sales_rate}' is not null
      then jsonb_build_object('sales_rate',i#>'{price_snapshot,sales_rate}') else '{}'::jsonb end order by n) into actual
    from jsonb_array_elements(p_quote->'items') with ordinality q(i,n);
  if p_expected is distinct from actual then raise exception 'QUOTE_CHANGED'; end if;
  result := public.create_live_customer_order(p_caller,p_account,p_sub,p_items,p_remark,p_snapshot,p_quote);
  insert into public.order_requests(caller,operation_id,payload,order_id)
    values(p_caller,p_operation,request_data,(result->>'id')::uuid);
  return result;
end $$;
revoke all on function public.submit_customer_order(uuid,uuid,uuid,jsonb,text,jsonb,jsonb,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.submit_customer_order(uuid,uuid,uuid,jsonb,text,jsonb,jsonb,uuid,text,jsonb) to service_role;

-- Only expose the identifier of the caller's own committed request. Order reads still use RLS.
create function public.order_request_result(p_operation uuid)
returns uuid language sql stable security definer set search_path='' as $$
  select order_id from public.order_requests where caller=auth.uid() and operation_id=p_operation
$$;
revoke all on function public.order_request_result(uuid) from public,anon;
grant execute on function public.order_request_result(uuid) to authenticated;
