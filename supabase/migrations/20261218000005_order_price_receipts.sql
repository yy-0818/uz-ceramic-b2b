-- The inventory reader never receives prices. Only the order dispatcher reconciles converted orders.
create function public.claim_order_price_receipt() returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.order_sync_outbox;
begin
 select q.* into j from public.order_sync_outbox q join public.orders o on o.id=q.order_id
 where q.state='converted' and q.ledger_no is not null and q.retry_at<=now() and public.ledger_enabled(o.account_id)
 and exists(select from public.order_items i where i.order_id=q.order_id and i.unit_price is null
   and i.price_snapshot->>'reason'='customer_manual')
 order by q.retry_at limit 1 for update of q skip locked;
 if not found then return null; end if;
 update public.order_sync_outbox set retry_at=now()+interval '5 minutes' where order_id=j.order_id;
 return jsonb_build_object('p_id',j.order_id,'p_no',j.ledger_no);
end $$;

create function public.apply_order_price_receipt(p_receipt jsonb) returns void language plpgsql security definer set search_path='' as $$
declare j public.order_sync_outbox; i public.order_items; unit numeric; n int:=0;
begin
 select * into strict j from public.order_sync_outbox where order_id=(p_receipt->>'id')::uuid
  and state='converted' and ledger_no=p_receipt->>'number' for update;
 if jsonb_typeof(p_receipt->'prices') is distinct from 'object' then raise exception 'INVALID_RECEIPT'; end if;
 for i in select * from public.order_items where order_id=j.order_id for update loop
   unit:=(p_receipt->'prices'->>i.id::text)::numeric;
   if unit is null or unit<=0 or unit>=100000000 or unit<>round(unit,4)
     or not exists(select from public.order_stock_holds h where h.item_id=i.id and h.backend_reference=j.ledger_no
          and h.order_id=j.order_id and h.cancelled_at is null and h.boxes=i.boxes)
     or (i.unit_price is not null and unit<>i.unit_price) then raise exception 'ORDER_PRICE_MISMATCH'; end if;
   if i.unit_price is null then
     if i.price_snapshot->>'reason' is distinct from 'customer_manual' then raise exception 'NOT_MANUAL'; end if;
     update public.order_items set unit_price=unit where id=i.id and unit_price is null;
   end if;
   n:=n+1;
 end loop;
 if n=0 or n<>(select count(*) from jsonb_object_keys(p_receipt->'prices')) then raise exception 'INVALID_RECEIPT'; end if;
end $$;
revoke all on function public.claim_order_price_receipt(),public.apply_order_price_receipt(jsonb) from public,anon,authenticated;
grant execute on function public.claim_order_price_receipt(),public.apply_order_price_receipt(jsonb) to service_role;

create or replace function public.wake_ledger_orders() returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.order_sync_outbox j join public.orders o on o.id=j.order_id
   where (j.state in ('ready','sending') or (j.state='converted' and j.ledger_no is not null and exists(
    select from public.order_items i where i.order_id=j.order_id and i.unit_price is null and i.price_snapshot->>'reason'='customer_manual'))) and j.retry_at<=now() and public.ledger_enabled(o.account_id)) then return; end if;
 perform net.http_post(url:=endpoint.decrypted_secret,headers:=jsonb_build_object('Content-Type','application/json',
   'x-order-token',token.decrypted_secret),body:='{}'::jsonb,timeout_milliseconds:=55000)
 from vault.decrypted_secrets endpoint cross join vault.decrypted_secrets token
 where endpoint.name='ledger_order_url' and token.name='ledger_order_token';
exception when others then
 raise warning '订单推送唤醒失败，等待轮询 %',sqlstate;
end $$;

create or replace function public.ledger_order_status(p_id uuid,p_push boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.orders; j public.order_sync_outbox; boss boolean:=coalesce(public.is_super_admin(),false);
begin
 select * into o from public.orders where id=p_id;
 if not found or not (coalesce(public.is_admin(),false) or exists(
   select from public.users u where u.id=auth.uid() and not u.staff_disabled and u.role in ('customer','fin_customer')
   and (u.account_id=o.account_id or (u.account_id=o.sub_account_id and o.created_by=u.id)))) then return null; end if;
 if p_push then
   if not boss then raise exception 'SUPER_ADMIN_ONLY'; end if;
   perform public.backfill_ledger_order(p_id);
 end if;
 select * into j from public.order_sync_outbox where order_id=p_id;
 if j.state is null and (o.status<>'pending' or o.parent_review='pending' or not public.ledger_enabled(o.account_id)) then return null; end if;
 return jsonb_build_object('phase',coalesce(j.state,'unqueued'),'number',j.ledger_no,
 'price_pending',exists(select from public.order_items where order_id=p_id and unit_price is null and price_snapshot->>'reason'='customer_manual'),
 'can_cancel',j.state is null or j.state in ('waiting','ready') or (j.state='failed' and j.payload is null),
 'manual',exists(select from public.order_items where order_id=p_id and price_snapshot->>'reason'='customer_manual'),
 'error',case when boss then j.last_error end,
 'allowed',boss and o.status='pending' and public.ledger_enabled(o.account_id) and coalesce(j.state,'failed')='failed');
end $$;
revoke all on function public.ledger_order_status(uuid,boolean) from public,anon;
grant execute on function public.ledger_order_status(uuid,boolean) to authenticated;
