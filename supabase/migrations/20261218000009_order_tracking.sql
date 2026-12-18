-- 保留原始财务状态及下单快照。外部单据状态不触发本地重复应收。
alter table public.orders add column ledger_progress jsonb;
alter table public.order_sync_outbox add column revision int not null default 0,
 add column change_request jsonb, add column observed jsonb, add column next_poll timestamptz not null default now(),
 add column tracking_token uuid, add column conflict boolean not null default false;
create table public.order_changes(
 id uuid primary key, order_id uuid not null references public.orders, actor uuid not null,
 request jsonb not null, prior jsonb not null, created_at timestamptz default now(), outcome text
);
alter table public.order_changes enable row level security;
revoke all on public.order_changes from public,anon,authenticated;

create table public.order_tracking_history(
 id bigint generated always as identity primary key,order_id uuid not null references public.orders,
 snapshot jsonb not null,observed_at timestamptz not null default now()
);
alter table public.order_tracking_history enable row level security;
revoke all on public.order_tracking_history from public,anon,authenticated;
create index order_tracking_history_lookup on public.order_tracking_history(order_id,id desc);

create function public.request_order_change(p_id uuid,p_revision int,p_action text,p_boxes jsonb,p_remark text)
returns void language plpgsql security definer set search_path='' as $$
declare o public.orders; j public.order_sync_outbox; i public.order_items; n int; total bigint:=0; k uuid:=gen_random_uuid(); req jsonb;
begin
 perform pg_advisory_xact_lock(647681914);
 select * into strict o from public.orders where id=p_id for update;
 if not exists(select from public.users u join public.accounts a on a.id=u.account_id
 where u.id=auth.uid() and not u.staff_disabled and u.role='customer' and a.status='active' and not a.uzi_erp_archived
 and exists(select from public.accounts parent join public.accounts child on child.parent_id=parent.id
 where parent.id=o.account_id and child.id=o.sub_account_id and parent.status='active' and child.status='active'
 and not parent.uzi_erp_archived and not child.uzi_erp_archived)
 and (a.id=o.account_id or (a.parent_id=o.account_id and a.id=o.sub_account_id and u.id=o.created_by
 and p_action<>'approve'))) then raise exception 'FORBIDDEN'; end if;
 select * into strict j from public.order_sync_outbox where order_id=p_id for update;
 if j.observed is null or j.state<>'received' or j.change_request is not null or j.revision is distinct from p_revision or o.status<>'pending'
 or j.observed->>'number' is not null or j.observed->>'cancelled_by' is not null or not public.ledger_enabled(o.account_id)
 then raise exception 'ORDER_CHANGED';end if;
 if p_action='edit' then
  if length(p_remark)>1000 or jsonb_typeof(p_boxes) is distinct from 'object' then raise exception 'INVALID_EDIT'; end if;
  for i in select * from public.order_items where order_id=p_id loop
   if coalesce(p_boxes->>i.id::text,'') !~ '^[0-9]{1,8}$' then raise exception 'INVALID_QUANTITY';end if;
   n:=(p_boxes->>i.id::text)::int;
   total:=total+n;
   if n>i.boxes then
    if coalesce(public.stock_access_mask(o.account_id,i.product_id)&i.stock_level,0)=0 then raise exception 'STOCK_DENIED';end if;
    if not exists(select from public.stock_colors s join public.order_stock_holds h
     on (s.product_id,s.stock_level,s.color_code)=(h.product_id,h.stock_level,h.color_code)
     where h.item_id=i.id and h.cancelled_at is null and h.backend_reference is null
     and s.boxes>=n-i.boxes+(select sum(x.boxes) from public.order_stock_holds x where
       (x.product_id,x.stock_level,x.color_code)=(s.product_id,s.stock_level,s.color_code)
       and x.cancelled_at is null and x.backend_reference is null)) then raise exception 'STOCK_SHORTAGE';end if;
    update public.order_stock_holds set boxes=n where item_id=i.id;
   end if;
  end loop;
  if total=0 then raise exception 'EMPTY_ORDER';end if;
 elsif p_action='approve' and j.observed->>'review'='pending' and public.current_account_id()=o.account_id then
  null;
 elsif p_action is distinct from 'cancel' then raise exception 'INVALID_ACTION'; end if;
 req:=jsonb_build_object('key',k,'actor',auth.uid(),'action',p_action,'revision',j.revision,'boxes',p_boxes,'remark',p_remark);
 insert into public.order_changes(id,order_id,actor,request,prior) values(k,p_id,auth.uid(),req,j.payload);
 update public.order_sync_outbox set change_request=req,next_poll=now(),conflict=false,tracking_token=null where order_id=p_id;
 perform public.wake_ledger_orders();
end $$;

create function public.claim_order_tracking() returns jsonb language sql security definer set search_path='' as $$
 with due as (
 select j.order_id from public.order_sync_outbox j join public.orders o on o.id=j.order_id
 where j.state in ('received','converted') and j.next_poll<=now() and public.ledger_enabled(o.account_id)
 order by (j.change_request is not null) desc,j.next_poll limit 20 for update of j skip locked
 ), jobs as (
 update public.order_sync_outbox j set tracking_token=gen_random_uuid(),next_poll=now()+interval '1 minute'
 from due where j.order_id=due.order_id returning j.order_id,j.tracking_token as lease,j.change_request)
 select coalesce(jsonb_agg(to_jsonb(jobs)),'[]') from jobs
$$;

create function public.apply_order_tracking(p_id uuid,p_lease uuid,p_result jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare j public.order_sync_outbox; r jsonb; accepted boolean; i public.order_items; n int; items jsonb;
begin
 perform pg_advisory_xact_lock(647681914);
 perform 1 from public.orders where id=p_id for update;
 select * into j from public.order_sync_outbox where order_id=p_id and tracking_token=p_lease for update;
 if not found then return;end if;
 if p_result->>'id' is distinct from p_id::text or (j.ledger_no is not null and j.ledger_no is distinct from p_result->>'number')
 then raise exception 'BAD_TRACKING';end if;
 r:=j.change_request;
 if r is not null then
  accepted:=coalesce(p_result->>'key'=r->>'key',false);
  if not accepted and p_result->>'number' is null and p_result->>'cancelled_by' is null then raise exception 'MISSING_ACK';end if;
  update public.order_changes set outcome=case when accepted then 'accepted' else 'rejected' end where id=(r->>'key')::uuid;
  j.conflict:=not accepted;
  if accepted and r->>'action'='approve' then
    j.revision:=j.revision+1;
    j.payload:=j.payload||jsonb_build_object('review','approved','reviewer',r->>'actor','revision',j.revision);
  end if;
  if r->>'action'='edit' then
   if accepted then
    for i in select * from public.order_items where order_id=p_id loop
     n:=(r->'boxes'->>i.id::text)::int;
     if n=i.boxes then continue;end if;
     delete from public.order_stock_holds where item_id=i.id and cancelled_at is null and backend_reference is null;
     if not found then raise exception 'HOLD_CHANGED';end if;
     if n=0 then delete from public.order_items where id=i.id;
     else
      update public.order_items set boxes=n where id=i.id;
      insert into public.order_stock_holds(item_id,order_id,product_id,stock_level,color_code,boxes)
       values(i.id,p_id,i.product_id,i.stock_level,coalesce(nullif(trim(i.color_code),''),'无色号'),n);
     end if;
    end loop;
    if p_result->>'review'='pending' then
     insert into public.notifications(user_id,kind,title,body,link,payload)
     select u.id,'system','子订单变更待审核',o.order_no,'/orders/'||p_id,jsonb_build_object('order_id',p_id)
     from public.orders o join public.users u on u.account_id=o.account_id where o.id=p_id and u.role='customer' and not u.staff_disabled;
    end if;
    update public.orders set remark=r->>'remark' where id=p_id;
    select jsonb_agg(x||jsonb_build_object('boxes',(r->'boxes'->>(x->>'id'))::int) order by idx) into items
    from jsonb_array_elements(j.payload->'items') with ordinality a(x,idx) where (r->'boxes'->>(x->>'id'))::int>0;
    j.payload:=j.payload||jsonb_build_object('review',p_result->>'review','items',items,'revision',j.revision+1,'remark',r->>'remark');
    j.revision:=j.revision+1;
   else
    update public.order_stock_holds h set boxes=i2.boxes from public.order_items i2 where h.item_id=i2.id and h.order_id=p_id;
   end if;
  end if;
 end if;
 if j.revision is distinct from (p_result->>'revision')::int then raise exception 'STALE_REVISION';end if;
 if j.observed is distinct from p_result then
  insert into public.order_tracking_history(order_id,snapshot) values(p_id,p_result);
 end if;
 update public.order_sync_outbox set change_request=null,tracking_token=null,revision=j.revision,payload=j.payload,
  conflict=j.conflict,observed=p_result,next_poll=now()+case when p_result->>'shipped_at' is not null then interval '5 minutes' else interval '2 minutes' end
 where order_id=p_id;
 p_result:=jsonb_build_object('revision',j.revision,'review',p_result->>'review','number',p_result->>'number',
   'doc',p_result->>'doc','cancelled_by',p_result->>'cancelled_by','accounted_at',p_result->>'accounted_at',
   'shipped_at',p_result->>'shipped_at','status',case when p_result->>'cancelled_by' is not null then 'cancelled'
   when p_result->>'shipped_at' is not null then 'shipped' when p_result->>'accounted_at' is not null then 'accounted' else 'pending' end);
 update public.orders set ledger_progress=p_result where id=p_id and ledger_progress is distinct from p_result;
 if p_result->>'cancelled_by' is not null and p_result->>'number' is null then
  update public.order_sync_outbox set state='waiting' where order_id=p_id;
  update public.orders set status='cancelled' where id=p_id and status='pending';
 end if;
end $$;
revoke all on function public.request_order_change(uuid,int,text,jsonb,text),public.claim_order_tracking(),public.apply_order_tracking(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.request_order_change(uuid,int,text,jsonb,text) to authenticated;
grant execute on function public.claim_order_tracking(),public.apply_order_tracking(uuid,uuid,jsonb) to service_role;

create or replace function public.wake_ledger_orders() returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.order_sync_outbox j join public.orders o on o.id=j.order_id
   where j.state in ('received','converted') and j.next_poll<=now() and public.ledger_enabled(o.account_id)
   or (j.state in ('ready','sending') or (j.state='converted' and j.ledger_no is not null and exists(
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
declare o public.orders; j public.order_sync_outbox; visible boolean; parent_actor boolean; customer_actor boolean; editable boolean; detail jsonb; boss boolean:=coalesce(public.is_super_admin(),false);
begin
 select * into o from public.orders where id=p_id;
 if not found or not (coalesce(public.is_admin(),false) or exists(
   select from public.users u where u.id=auth.uid() and not u.staff_disabled and u.role in ('customer','fin_customer')
   and (u.account_id=o.account_id or (u.account_id=o.sub_account_id and exists(select from public.accounts a where a.id=u.account_id and a.parent_id=o.account_id and a.user_id=u.id and a.status='active' and not a.uzi_erp_archived))))) then return null; end if;
 if p_push then
   if not boss then raise exception 'SUPER_ADMIN_ONLY'; end if;
   perform public.backfill_ledger_order(p_id);
 end if;
 select * into j from public.order_sync_outbox where order_id=p_id;
 if j.state is null and (o.status<>'pending' or o.parent_review='pending' or not public.ledger_enabled(o.account_id)) then return null; end if;
 parent_actor:=coalesce(public.current_account_id()=o.account_id,false);
 customer_actor:=coalesce(public.current_user_role()='customer' and (parent_actor or o.created_by=auth.uid()),false);
 visible:=parent_actor or coalesce(public.is_admin(),false) or exists(select from public.accounts a
    where a.id=public.current_account_id() and a.id=o.sub_account_id and a.can_view_prices and a.status='active' and not a.uzi_erp_archived);
 editable:=customer_actor and j.observed is not null and j.state='received' and o.status='pending' and j.change_request is null and j.observed->>'number' is null and public.ledger_enabled(o.account_id);
 detail:=j.observed;
 if not visible and jsonb_typeof(detail->'actual')='array' then
  detail:=jsonb_set(detail,'{actual}',coalesce((select jsonb_agg(x-'price'-'usd') from jsonb_array_elements(detail->'actual') x),'[]'));
 end if;
 return jsonb_build_object('tracking',detail,'editing',editable,'revision',j.revision,'changing',j.change_request->>'action',
 'visible',visible,'conflict',j.conflict,'reviewable',editable and parent_actor and j.observed->>'review'='pending',
 'phase',coalesce(j.state,'unqueued'),'number',j.ledger_no,
 'price_pending',visible and exists(select from public.order_items where order_id=p_id and unit_price is null and price_snapshot->>'reason'='customer_manual'),
 'can_cancel',j.state is null or j.state in ('waiting','ready') or (j.state='failed' and j.payload is null),
 'manual',visible and exists(select from public.order_items where order_id=p_id and price_snapshot->>'reason'='customer_manual'),
 'error',case when boss then j.last_error end,
 'allowed',boss and o.status='pending' and public.ledger_enabled(o.account_id) and coalesce(j.state,'failed')='failed');
end $$;
revoke all on function public.ledger_order_status(uuid,boolean) from public,anon;
grant execute on function public.ledger_order_status(uuid,boolean) to authenticated;

create or replace view public.child_orders with (security_barrier=true) as
 select o.id,o.order_no,o.account_id,o.sub_account_id,o.status,o.parent_review,o.created_at,
 o.remark,o.accounted_at,o.shipped_at,o.currency,
 jsonb_build_object('account_name',coalesce(o.customer_snapshot#>>'{account,account_name}',p.account_name),'company_name',coalesce(o.customer_snapshot#>>'{account,company_name}',p.company_name)) account,
 jsonb_build_object('id',a.id,'account_name',coalesce(o.customer_snapshot#>>'{sub_account,account_name}',a.account_name),'inn',coalesce(o.customer_snapshot#>>'{sub_account,inn}',a.inn)) sub_account,
 (select jsonb_agg((case when a.can_view_prices then to_jsonb(i)
 else (to_jsonb(i)-'unit_price'-'line_total'-'price_snapshot') ||
 jsonb_build_object('unit_price',null,'line_total',null,'price_snapshot',null) end)
 ||jsonb_build_object('product',jsonb_build_object('model',pr.model,'category',pr.category,'conversion_rate',pr.conversion_rate)))
 from public.order_items i join public.products pr on pr.id=i.product_id where i.order_id=o.id) items,o.ledger_progress
 from public.orders o join public.accounts a on a.id=o.sub_account_id and a.parent_id=o.account_id
 join public.accounts p on p.id=a.parent_id
 where a.id=public.current_account_id() and public.current_user_role()='customer' and a.user_id=auth.uid()
 and a.status='active' and not a.uzi_erp_archived and p.status='active' and not p.uzi_erp_archived;

-- 仅服务端可写履约投影，已接管订单禁止以本地记账或发货跳过流水账。
create function public.guard_tracking() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user in ('authenticated','anon') and
  ((tg_op='INSERT' and new.ledger_progress is not null) or new.ledger_progress is distinct from old.ledger_progress or
   (new.status<>old.status and old.ledger_progress is not null)) then raise exception 'LEDGER_MANAGED';end if;
 return new;
end $$;
create trigger guard_tracking before insert or update on public.orders for each row execute function public.guard_tracking();
