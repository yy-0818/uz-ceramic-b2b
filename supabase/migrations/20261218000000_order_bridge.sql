-- Opt in per parent after both sides and the inventory reader have been installed.
create table public.ledger_order_parents(parent_id uuid primary key references public.accounts);
create table public.order_sync_outbox(
 order_id uuid primary key references public.orders,
 state text not null check(state in ('waiting','ready','sending','received','converted','cancelled','failed')),
 attempts int not null default 0, retry_at timestamptz not null default now(),
 ticket uuid, payload jsonb, last_error text, received_at timestamptz, ledger_no text unique
);
create index order_sync_due on public.order_sync_outbox(retry_at) where state in ('ready','sending');
alter table public.order_sync_outbox enable row level security;
alter table public.ledger_order_parents enable row level security;
revoke all on public.ledger_order_parents,public.order_sync_outbox from public,anon,authenticated;
grant select on public.order_sync_outbox to service_role;

create function public.queue_ledger_order() returns trigger language plpgsql security definer set search_path='' as $$
declare phase text;
begin
 if tg_op='INSERT' then
   if new.status='pending' and exists(select from public.ledger_order_parents where parent_id=new.account_id)
    and exists(select from public.users u where u.id=new.created_by and not u.staff_disabled
      and u.role in ('customer','fin_customer') and u.account_id in (new.account_id,new.sub_account_id)) then
     insert into public.order_sync_outbox(order_id,state) values(new.id,case when new.parent_review='pending' then 'waiting' else 'ready' end);
   end if;
 else
   select state into phase from public.order_sync_outbox where order_id=new.id for update;
   if not found then return new; end if;
   if new.status='cancelled' and old.status<>'cancelled' then
     if phase not in ('waiting','ready') and not (phase='failed' and exists(select from public.order_sync_outbox where order_id=new.id and payload is null)) then raise exception '订单已进入流水账，请联系订单员处理'; end if;
     update public.order_sync_outbox set state='cancelled' where order_id=new.id;
   elsif new.status<>old.status and phase not in ('converted','cancelled') then
     raise exception '请先在流水账确认接单';
   elsif phase='waiting' and new.parent_review='approved' and new.status='pending' then
     update public.order_sync_outbox set state='ready' where order_id=new.id;
   end if;
 end if;
 return new;
end $$;
create trigger queue_ledger_order after insert or update of parent_review,status on public.orders
for each row execute function public.queue_ledger_order();

-- Snapshot after the create transaction commits, including its final quoted line prices.
create function public.claim_ledger_order() returns jsonb language plpgsql security definer set search_path='' as $$
declare q public.order_sync_outbox; body jsonb; lease uuid:=gen_random_uuid();
begin
 select j.* into q from public.order_sync_outbox j join public.orders o on o.id=j.order_id
 where j.state in ('ready','sending') and j.retry_at<=now() and o.status='pending'
 and o.parent_review in ('approved','not_required')
 order by j.retry_at limit 1 for update of o,j skip locked;
 if not found then return null; end if;
 body:=q.payload;
 if body is null then
   select jsonb_build_object('id',o.id,'number',o.order_no,'created',o.created_at,'parent',o.account_id,
     'sub',o.sub_account_id,'actor',o.created_by,'buyer',u.full_name,'review',o.parent_review,
     'reviewer',o.parent_reviewed_by,'reviewed',o.parent_reviewed_at,'remark',o.remark,
     'customer',o.customer_snapshot->>'ledger_customer_id','category',o.customer_snapshot#>>'{account,account_name}',
     'name',o.customer_snapshot#>>'{sub_account,account_name}','account',o.customer_snapshot#>>'{sub_account,account_type}',
     'site',o.customer_snapshot->'site_price',
     'items',(select jsonb_agg(jsonb_build_object('id',i.id,'model',p.model,'boxes',i.boxes,'area',i.m2_per_box,
       'level',i.stock_level,'color',i.color_code,'price',i.unit_price,'quote',i.price_snapshot) order by i.id)
       from public.order_items i join public.products p on p.id=i.product_id where i.order_id=o.id))
   into body from public.orders o join public.users u on u.id=o.created_by
   join public.accounts a on a.id=o.account_id join public.accounts b on b.id=o.sub_account_id and b.parent_id=a.id
   where o.id=q.order_id and a.status='active' and b.status='active' and not a.uzi_erp_archived and not b.uzi_erp_archived
     and a.legacy_retired_at is null and b.legacy_retired_at is null and not u.staff_disabled
     and u.role in ('customer','fin_customer') and u.account_id in (a.id,b.id)
     and b.uzi_erp_customer_id::text=o.customer_snapshot#>>'{sub_account,uzi_erp_customer_id}'
     and a.uzi_erp_category_key=o.customer_snapshot#>>'{account,account_name}';
 end if;
 if body->>'customer' is null or jsonb_typeof(body->'items') is distinct from 'array' then
   update public.order_sync_outbox set state='failed',last_error='客户映射或订单明细缺失' where order_id=q.order_id;
   return '{"skipped":true}'::jsonb;
 end if;
 update public.order_sync_outbox set state='sending',attempts=attempts+1,ticket=lease,
    payload=body,retry_at=now()+interval '90 seconds' where order_id=q.order_id;
 return jsonb_build_object('ticket',lease,'payload',body);
end $$;

create function public.finish_ledger_order(p_id uuid,p_ticket uuid,p_error text) returns void
language sql security definer set search_path='' as $$
 update public.order_sync_outbox set state=case when p_error is null then 'received' when attempts>=10 then 'failed' else 'sending' end,
 received_at=case when p_error is null then now() end,last_error=left(p_error,180),ticket=null,
 retry_at=now()+make_interval(secs=>least(900,10*power(3,least(attempts-1,6)))::int)
 where order_id=p_id and ticket=p_ticket and state='sending'
$$;

-- Commit availability and the exact set of transferred orders as one change.
create function public.sync_order_inventory(p_fetched_at timestamptz,p_products jsonb,p_sheets jsonb,p_receipts jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; r record;
begin
 perform pg_advisory_xact_lock(647681914);
 if jsonb_typeof(p_receipts) is distinct from 'object' or exists(
   select from public.order_sync_outbox where state='converted' and p_receipts->>order_id::text is distinct from ledger_no
 ) then raise exception 'STALE_ORDER_RECEIPTS'; end if;
 perform set_config('tileport.receipts','yes',true);
 if p_sheets is null then result:=public.sync_ledger_inventory(p_fetched_at,p_products);
 else result:=public.sync_inventory_and_shares(p_fetched_at,p_products,p_sheets); end if;
 perform set_config('tileport.receipts','no',true);
 for r in select j.order_id,j.payload,p_receipts->>j.order_id::text as ref from public.order_sync_outbox j
   where j.state in ('sending','received','failed') and j.payload is not null and p_receipts ? j.order_id::text for update
 loop
   if nullif(trim(r.ref),'') is null then raise exception 'EMPTY_RECEIPT'; end if;
   if exists (
     select from jsonb_array_elements(r.payload->'items') l
     where not exists(select from public.order_stock_holds h join public.products p on p.id=h.product_id
       where h.order_id=r.order_id and h.item_id=(l->>'id')::uuid and h.boxes=(l->>'boxes')::int
       and h.stock_level=(l->>'level')::int and p.model=l->>'model' and h.color_code=coalesce(nullif(trim(l->>'color'),''),'无色号')
       and h.backend_reference is null and h.cancelled_at is null)
   ) or (select count(*) from public.order_stock_holds where order_id=r.order_id and cancelled_at is null)
     <>jsonb_array_length(r.payload->'items') then raise exception 'ORDER_HOLD_MISMATCH'; end if;
   update public.order_stock_holds set backend_reference=r.ref
     where order_id=r.order_id and backend_reference is null and cancelled_at is null;
   if not found then raise exception 'MISSING_ORDER_HOLD'; end if;
   update public.order_sync_outbox set state='converted',ledger_no=r.ref,received_at=coalesce(received_at,now()),
     ticket=null,last_error=null where order_id=r.order_id;
 end loop;
 return result;
end $$;
revoke all on function public.queue_ledger_order(),public.claim_ledger_order(),public.finish_ledger_order(uuid,uuid,text),
 public.sync_order_inventory(timestamptz,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.claim_ledger_order(),public.finish_ledger_order(uuid,uuid,text),
 public.sync_order_inventory(timestamptz,jsonb,jsonb,jsonb) to service_role;

create function public.alert_ledger_order_failure() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.notifications(user_id,kind,title,body,link,payload)
 select u.id,'system','订单推送失败',o.order_no||' · '||new.last_error,'/orders/'||o.id,jsonb_build_object('order_id',o.id)
 from public.users u cross join public.orders o where o.id=new.order_id and u.role='admin' and not u.staff_disabled;
 return new;
end $$;
create trigger alert_ledger_order_failure after update of state on public.order_sync_outbox
 for each row when(new.state='failed' and old.state<>'failed') execute function public.alert_ledger_order_failure();

create function public.retry_ledger_order(p_id uuid) returns void language sql security definer set search_path='' as $$
 update public.order_sync_outbox set state=case when payload is null then 'ready' else 'sending' end,
  attempts=0,retry_at=now(),ticket=null,last_error=null where order_id=p_id and state='failed'
$$;
revoke all on function public.alert_ledger_order_failure(),public.retry_ledger_order(uuid) from public,anon,authenticated;
grant execute on function public.retry_ledger_order(uuid) to service_role;

-- Once an order may have crossed systems, reject older snapshot writers without receipts.
create function public.guard_order_inventory() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if current_setting('tileport.receipts',true) is distinct from 'yes'
   and exists(select from public.order_sync_outbox where payload is not null) then
   raise exception 'ORDER_RECEIPTS_REQUIRED';
 end if;
 return new;
end $$;
revoke all on function public.guard_order_inventory() from public,anon,authenticated;
create trigger guard_order_inventory before insert or update on public.ledger_inventory_sync_state
 for each row execute function public.guard_order_inventory();
