-- 原占用保留至流水账确认。只冻结同一型号、等级、色号的净增量。
create table public.edit_reservations(
 order_id uuid references public.orders, product_id uuid references public.products,
 stock_level smallint, color_code text, boxes int not null check(boxes>0),
 primary key(product_id,stock_level,color_code,order_id));
alter table public.edit_reservations enable row level security;
revoke all on public.edit_reservations from public,anon,authenticated;

create or replace function public.b2b_held_stock() returns table(product_id uuid,stock_level smallint,color_code text,held bigint)
language sql stable security definer set search_path='' as $$
 select h.product_id,h.stock_level,h.color_code,sum(h.boxes) from (
 select product_id,stock_level,color_code,boxes from public.order_stock_holds where cancelled_at is null and backend_reference is null
 union all select product_id,stock_level,color_code,boxes from public.edit_reservations) h
 where public.is_admin() or public.is_catalog_guest() or public.customer_can_view_grade(h.product_id,h.stock_level)
 group by 1,2,3
$$;

create function public.check_edit_stock() returns trigger language plpgsql security definer set search_path='' as $$
declare extra bigint; held bigint; available int;
begin
 perform pg_advisory_xact_lock(647681914);
 select sum(boxes) into extra from public.edit_reservations where
 (product_id,stock_level,color_code)=(new.product_id,new.stock_level,new.color_code);
 if extra is null then return new;end if;
 select sum(boxes) into held from public.order_stock_holds where cancelled_at is null and backend_reference is null
 and (product_id,stock_level,color_code)=(new.product_id,new.stock_level,new.color_code);
 select boxes into available from public.stock_colors where
 (product_id,stock_level,color_code)=(new.product_id,new.stock_level,new.color_code);
 if coalesce(held,0)+extra>coalesce(available,0) then raise exception 'STOCK_SHORTAGE';end if;
 return new;
end $$;
create trigger check_edit_reservation after insert on public.edit_reservations for each row execute function public.check_edit_stock();
create trigger check_other_edits after insert or update of boxes on public.order_stock_holds for each row execute function public.check_edit_stock();

-- 仅由已验证调用人、重新查询原结算账户价格的 Edge Function 提交。
create function public.submit_order_edit(p_id uuid,p_actor uuid,p_revision int,p_sub uuid,p_quote jsonb,p_remark text)
returns void language plpgsql security definer set search_path='' as $$
declare o public.orders; j public.order_sync_outbox; x jsonb; lines jsonb:='[]'; k uuid:=gen_random_uuid();
 p public.products; grade smallint; shade text; area numeric; req jsonb; n int; own int;
begin
 perform pg_advisory_xact_lock(647681914);
 select * into strict o from public.orders where id=p_id for update;
 select * into strict j from public.order_sync_outbox where order_id=p_id for update;
 if o.sub_account_id is distinct from p_sub or not exists(
 select from public.users u join public.accounts a on a.id=o.account_id join public.accounts c on c.parent_id=a.id and c.id=p_sub
 where u.id=p_actor and u.role='customer' and not u.staff_disabled and a.status='active' and c.status='active'
 and not a.uzi_erp_archived and not c.uzi_erp_archived and a.uzi_erp_category_key='贾汉'
 and (u.account_id=a.id or (u.account_id=c.id and u.id=o.created_by and c.user_id=u.id)))
 then raise exception 'FORBIDDEN';end if;
 if j.observed->>'full_edit' is distinct from 'true' or j.state<>'received' or j.change_request is not null
 or j.revision is distinct from p_revision or o.status<>'pending' or j.observed->>'number' is not null
 or j.observed->>'cancelled_by' is not null or public.ledger_enabled(o.account_id) is not true
 or exists(select from public.order_stock_holds where order_id=p_id and (backend_reference is not null or cancelled_at is not null))
 then raise exception 'ORDER_CHANGED';end if;
 if length(p_remark)>1000 or jsonb_typeof(p_quote->'items') is distinct from 'array'
 or jsonb_array_length(p_quote->'items') not between 1 and 500 then raise exception 'INVALID_EDIT';end if;
 for x in select value from jsonb_array_elements(p_quote->'items') loop
  grade:=(x->>'stock_level')::smallint; shade:=coalesce(nullif(trim(x->>'color_code'),''),'无色号');
  select * into strict p from public.products where id=(x->>'product_id')::uuid;
  area:=case when grade=2 then coalesce(p.conversion_rate_level2,p.conversion_rate) else p.conversion_rate end;
  if coalesce(grade,0) not in (1,2) or coalesce(public.stock_access_mask(o.account_id,p.id)&grade,0)=0
   or coalesce(x->>'boxes','') !~ '^[1-9][0-9]{0,7}$' or coalesce(area,0)<=0 or area is distinct from (x->>'m2_per_box')::numeric
   or x#>>'{price_snapshot,ledger_customer_id}' is distinct from j.payload->>'customer'
   or exists(select from jsonb_array_elements(lines) l where l->>'product'=p.id::text and l->>'color'=shade and l->>'level'=grade::text)
   then raise exception 'INVALID_SPEC';end if;
  n:=(x->>'boxes')::int;
  select coalesce(sum(boxes),0) into own from public.order_stock_holds where order_id=p_id and product_id=p.id and stock_level=grade and color_code=shade;
  if n>own then insert into public.edit_reservations values(p_id,p.id,grade,shade,n-own);end if;
  lines:=lines||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'product',p.id,'model',p.model,'level',grade,
   'color',shade,'boxes',n,'area',area,'price',x->'unit_price','quote',x->'price_snapshot'));
 end loop;
 req:=jsonb_build_object('key',k,'actor',p_actor,'action','replace_items','revision',j.revision,'items',lines,'remark',p_remark);
 insert into public.order_changes(id,order_id,actor,request,prior) values(k,p_id,p_actor,req,j.payload);
 update public.order_sync_outbox set change_request=req,next_poll=now(),conflict=false,tracking_token=null where order_id=p_id;
 perform public.wake_ledger_orders();
end $$;
revoke all on function public.submit_order_edit(uuid,uuid,int,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.submit_order_edit(uuid,uuid,int,uuid,jsonb,text) to service_role;

alter function public.apply_order_tracking(uuid,uuid,jsonb) rename to apply_order_tracking_v1;
revoke all on function public.apply_order_tracking_v1(uuid,uuid,jsonb) from service_role;
create function public.apply_order_tracking(p_id uuid,p_lease uuid,p_result jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare j public.order_sync_outbox; r jsonb; accepted boolean; pending boolean;
begin
 perform pg_advisory_xact_lock(647681914);
 perform 1 from public.orders where id=p_id for update;
 select * into j from public.order_sync_outbox where order_id=p_id and tracking_token=p_lease for update;
 if not found then return;end if;
 r:=j.change_request;
 if r->>'action'='replace_items' then
  accepted:=coalesce(p_result->>'key'=r->>'key',false);
  if not accepted and p_result->>'number' is null and p_result->>'cancelled_by' is null then raise exception 'MISSING_ACK';end if;
  delete from public.edit_reservations where order_id=p_id;
  if accepted then
   pending:=coalesce(j.payload->>'review' in ('approved','pending'),false);
   if pending and p_result->>'review' is distinct from 'pending' then raise exception 'REVIEW_REQUIRED';end if;
   delete from public.order_stock_holds where order_id=p_id and backend_reference is null and cancelled_at is null;
   delete from public.order_items where order_id=p_id;
   insert into public.order_items(id,order_id,product_id,stock_level,color_code,boxes,m2_per_box,unit_price,price_snapshot)
   select (x->>'id')::uuid,p_id,(x->>'product')::uuid,(x->>'level')::smallint,x->>'color',(x->>'boxes')::int,
     (x->>'area')::numeric,(x->>'price')::numeric,x->'quote' from jsonb_array_elements(r->'items') x;
   update public.orders set remark=r->>'remark' where id=p_id;
   if pending then
    insert into public.notifications(user_id,kind,title,body,link,payload)
    select u.id,'system','子订单变更待审核',o.order_no,'/orders/'||p_id,jsonb_build_object('order_id',p_id)
    from public.orders o join public.users u on u.account_id=o.account_id where o.id=p_id and u.role='customer' and not u.staff_disabled;
   end if;
   update public.order_sync_outbox set revision=revision+1,
    payload=payload||jsonb_build_object('items',r->'items','remark',r->>'remark','revision',revision+1,'review',p_result->>'review')
    ||case when pending then jsonb_build_object('reviewer',null,'reviewed',null) else '{}'::jsonb end where order_id=p_id;
  end if;
  update public.order_changes set outcome=case when accepted then 'accepted' else 'rejected' end where id=(r->>'key')::uuid;
  update public.order_sync_outbox set change_request=null,conflict=not accepted where order_id=p_id;
 end if;
 perform public.apply_order_tracking_v1(p_id,p_lease,p_result);
end $$;
revoke all on function public.apply_order_tracking(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.apply_order_tracking(uuid,uuid,jsonb) to service_role;

-- 每个规格可订数含本单原占用。只返回已授权的规格。
create function public.order_edit_catalog(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare parent uuid;
begin
 select a.id into strict parent from public.orders o join public.accounts a on a.id=o.account_id
 where o.id=p_id and a.uzi_erp_category_key='贾汉' and public.ledger_enabled(a.id)
 and (public.ledger_order_status(p_id,false)->>'editing')::boolean;
 return (with reserved as (
 select product_id,stock_level,color_code,sum(boxes) qty from (
 select product_id,stock_level,color_code,boxes from public.order_stock_holds where order_id<>p_id and cancelled_at is null and backend_reference is null
 union all select product_id,stock_level,color_code,boxes from public.edit_reservations) h group by 1,2,3)
 select coalesce(jsonb_agg(jsonb_build_object('product_id',s.product_id,'model',p.model,'category',p.category,'image',to_jsonb(p)->>'image_url',
 'stock_level',s.stock_level,'color_code',s.color_code,'available',greatest(0,s.boxes-coalesce(r.qty,0)),
 'pallet',s.boxes_per_pallet,'area',case when s.stock_level=2 then coalesce(p.conversion_rate_level2,p.conversion_rate) else p.conversion_rate end)
 order by p.model,s.stock_level,s.color_code),'[]') from public.stock_colors s join public.products p on p.id=s.product_id
 left join reserved r using(product_id,stock_level,color_code)
 where s.stock_level in (1,2) and (public.stock_access_mask(parent,s.product_id)&s.stock_level)>0);
end $$;

create function public.order_edit_history(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if public.ledger_order_status(p_id,false) is null then return '[]';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('at',c.created_at,'actor',coalesce(u.full_name,u.role::text),
  'revision',request->'revision','action',request->'action','outcome',outcome,
  'note',request->>'remark','oldNote',prior->>'remark',
  'before',(select jsonb_agg(x-'quote'-'price') from jsonb_array_elements(prior->'items') x),
  'after',(select jsonb_agg(x-'quote'-'price') from jsonb_array_elements(request->'items') x),
  'boxes',request->'boxes') order by c.created_at desc),'[]')
 from public.order_changes c left join public.users u on u.id=c.actor where c.order_id=p_id);
end $$;
revoke all on function public.order_edit_catalog(uuid),public.order_edit_history(uuid) from public,anon;
grant execute on function public.order_edit_catalog(uuid),public.order_edit_history(uuid) to authenticated;
notify pgrst,'reload schema';

-- 当开单和改单双方同时到达，先确认版本再接管库存，避免把旧规格错交给新单。
create function public.wait_for_edit_ack() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.order_sync_outbox where order_id=new.order_id and change_request->>'action'='replace_items')
 then raise exception 'WAITING_FOR_EDIT_ACK';end if;
 return new;
end $$;
create trigger wait_for_edit_ack before update of backend_reference on public.order_stock_holds
 for each row when (new.backend_reference is not null and old.backend_reference is null) execute function public.wait_for_edit_ack();
