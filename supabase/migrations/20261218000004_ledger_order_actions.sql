create function public.backfill_ledger_order(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.orders o where o.id=p_id and o.status='pending' and public.ledger_enabled(o.account_id)
 and exists(select from public.account_directory_cache c join public.ledger_policy policy on true
   cross join lateral jsonb_array_elements(case when c.source='erp' then c.payload else '[]' end) row_
   where c.source='erp' and c.observed_at>now()-interval '20 minutes'
   and not (policy.issues ?| array['sync','group:'||(row_->>'category'),row_->>'id'])
   and row_->>'id'=o.customer_snapshot#>>'{sub_account,uzi_erp_customer_id}'
   and row_->>'ledger_customer_id'=o.customer_snapshot->>'ledger_customer_id'
   and row_->>'category'=o.customer_snapshot#>>'{account,account_name}'
   and row_->>'is_active'='true'
   and exists(select from public.users u join public.accounts a on a.id=o.account_id
     join public.accounts b on b.parent_id=a.id and b.id=o.sub_account_id
     where u.id=o.created_by and u.role in ('customer','fin_customer') and not u.staff_disabled
       and u.account_id in (a.id,b.id) and b.uzi_erp_customer_id::text=row_->>'id'
       and a.uzi_erp_category_key=row_->>'category' and a.status='active' and b.status='active'
       and not a.uzi_erp_archived and not b.uzi_erp_archived and a.legacy_retired_at is null and b.legacy_retired_at is null))
 and o.parent_review in ('approved','not_required')

 and exists(select from public.order_items i where i.order_id=o.id)
 and not exists(select from public.order_items i where i.order_id=o.id and not exists(
   select from public.order_stock_holds h where h.order_id=o.id and h.item_id=i.id and h.product_id=i.product_id
    and h.boxes=i.boxes and h.stock_level=i.stock_level and h.color_code=coalesce(nullif(trim(i.color_code),''),'无色号')
    and h.backend_reference is null and h.cancelled_at is null))
 for update of o;
 if not found then raise exception 'ORDER_NOT_ELIGIBLE'; end if;
 insert into public.order_sync_outbox(order_id,state) values(p_id,'ready') on conflict(order_id) do nothing;
 if not found then perform public.retry_ledger_order(p_id); end if;
end $$;
revoke all on function public.backfill_ledger_order(uuid) from public,anon,authenticated;
grant execute on function public.backfill_ledger_order(uuid) to service_role;

create function public.ledger_order_status(p_id uuid,p_push boolean default false) returns jsonb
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
 'manual',exists(select from public.order_items where order_id=p_id and price_snapshot->>'reason'='customer_manual'),
 'error',case when boss then j.last_error end,
 'allowed',boss and o.status='pending' and public.ledger_enabled(o.account_id) and coalesce(j.state,'failed')='failed');
end $$;
revoke all on function public.ledger_order_status(uuid,boolean) from public,anon;
grant execute on function public.ledger_order_status(uuid,boolean) to authenticated;
