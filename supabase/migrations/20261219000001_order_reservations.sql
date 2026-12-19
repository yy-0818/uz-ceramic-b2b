-- Common stock already excludes Ledger reservations. Track both sources separately.
-- Enable only after Ledger snapshot, planning and confirmation have been verified.
create table public.reservation_rollout (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false
);
alter table public.reservation_rollout enable row level security;
revoke all on public.reservation_rollout from public,anon,authenticated;
insert into public.reservation_rollout default values;
create function public.reservation_ordering_enabled() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.reservation_rollout where enabled)
$$;
revoke all on function public.reservation_ordering_enabled() from public,anon;
grant execute on function public.reservation_ordering_enabled() to authenticated,service_role;

create table public.family_stock (
 category text not null, owner_key text not null, product_id uuid references public.products on delete cascade,
 stock_level smallint check(stock_level in (1,2)),color_code varchar(16),boxes integer not null check(boxes>0),boxes_per_pallet int,
 primary key(category,product_id,stock_level,color_code)
);
create table public.family_stock_policy (
 account_id uuid primary key references public.accounts on delete cascade, reserved_first boolean not null
);
alter table public.family_stock enable row level security;
alter table public.family_stock_policy enable row level security;
revoke all on public.family_stock,public.family_stock_policy from public,anon,authenticated;
alter table public.order_stock_holds add column reserved_boxes integer not null default 0 check(reserved_boxes between 0 and boxes),
 add column reservation_owner text;
create index family_hold_open on public.order_stock_holds(reservation_owner,product_id,stock_level,color_code)
 where reserved_boxes>0 and cancelled_at is null and backend_reference is null;

create function public.reservation_priority(p_first boolean default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare a uuid;
begin
 if not public.reservation_ordering_enabled() then return null;end if;
 select p.id into strict a from public.users u join public.accounts p on p.id=u.account_id
 where u.id=auth.uid() and u.role='customer' and not u.staff_disabled and p.parent_id is null
 and p.status='active' and not p.uzi_erp_archived and p.legacy_retired_at is null;
 if p_first is not null then
   insert into public.family_stock_policy values(a,p_first)
   on conflict(account_id) do update set reserved_first=excluded.reserved_first;
 end if;
 return coalesce((select reserved_first from public.family_stock_policy where account_id=a),false);
end $$;
revoke all on function public.reservation_priority(boolean) from public,anon;
grant execute on function public.reservation_priority(boolean) to authenticated;

-- Never accept a family id from the browsing client.
create function public.reservation_parent(actor uuid) returns uuid language sql stable security definer set search_path='' as $$
 select p.id from public.users u join public.accounts a on a.id=u.account_id
 join public.accounts p on p.id=coalesce(a.parent_id,a.id)
 left join public.child_inventory_grants g on g.child_id=a.id and g.parent_id=p.id
 where public.reservation_ordering_enabled() and u.id=actor and u.role in ('customer','fin_customer') and not u.staff_disabled
 and p.parent_id is null and p.status='active' and a.status='active'
 and not p.uzi_erp_archived and not a.uzi_erp_archived and p.legacy_retired_at is null and a.legacy_retired_at is null
 and (a.id=p.id or (a.user_id=u.id and g.reservations))
$$;
revoke all on function public.reservation_parent(uuid) from public,anon,authenticated;

create function public.family_available() returns table(product_id uuid,stock_level smallint,color_code text,boxes integer,boxes_per_pallet int)
language sql stable security definer set search_path='' as $$
 with own as materialized (select uzi_erp_category_key category from public.accounts where id=public.reservation_parent(auth.uid())),
 used as (select reservation_owner,product_id,stock_level,color_code,sum(reserved_boxes) n from public.order_stock_holds
   where reserved_boxes>0 and cancelled_at is null and backend_reference is null group by 1,2,3,4)
 select f.product_id,f.stock_level,f.color_code::text,greatest(f.boxes-coalesce(h.n,0),0)::int,f.boxes_per_pallet
 from own join public.family_stock f using(category)
 left join used h on (h.reservation_owner,h.product_id,h.stock_level,h.color_code)=(f.owner_key,f.product_id,f.stock_level,f.color_code)
 where f.boxes>coalesce(h.n,0) and public.customer_can_view_grade(f.product_id,f.stock_level)
$$;
revoke all on function public.family_available() from public,anon;
grant execute on function public.family_available() to authenticated,service_role;

-- Replace personal balances under the same snapshot lock as common stock and receipts.
create function public.install_family_stock(items jsonb) returns void language plpgsql security definer set search_path='' as $$
begin
 delete from public.family_stock where category is not null;
 insert into public.family_stock
 select r.category,r.owner,p.id,r.stock_level,r.color_code,sum(r.boxes),max(r.boxes_per_pallet)
 from jsonb_array_elements(items) x join public.products p on p.model=x->>'model'
 cross join lateral jsonb_to_recordset(x->'reservations') r(category text,owner text,stock_level smallint,color_code text,boxes int,boxes_per_pallet int)
 group by 1,2,3,4,5;
end $$;
revoke all on function public.install_family_stock(jsonb) from public,anon,authenticated;
-- Patch only the handoff points, preserving installed receipt and dispatch guards.
do $$
declare s text;
begin
 s:=pg_get_functiondef('public.sync_order_inventory(timestamptz,jsonb,jsonb,jsonb)'::regprocedure);
 if position('return result;' in s)=0 then raise exception 'unexpected sync definition';end if;
 execute replace(s,'return result;','perform public.install_family_stock(p_products); return result;');
 s:=pg_get_functiondef('public.claim_ledger_order()'::regprocedure);
 if position('''level'',i.stock_level' in s)=0 then raise exception 'unexpected claim definition';end if;
 execute replace(s,'''level'',i.stock_level','''level'',i.stock_level,''reserved'',(select reserved_boxes from public.order_stock_holds where item_id=i.id),''owner'',(select reservation_owner from public.order_stock_holds where item_id=i.id)');
end $$;
create or replace function public.reserve_b2b_item(line public.order_items, legacy boolean) returns void language plpgsql security definer set search_path='' as $$
declare
  parent public.orders;
  shade text := coalesce(nullif(trim(line.color_code),''),'无色号');
  available bigint;
  held bigint;
  pool public.family_stock;
  personal int:=0;
  chosen int:=0;
  edit jsonb;
begin
  select * into strict parent from public.orders where id=line.order_id for update;
  if parent.status is distinct from 'pending' and not legacy then raise exception 'ORDER_STATE_CHANGED'; end if;
  perform pg_advisory_xact_lock(647681914);
  -- Only new service-created lines can inherit the verified admin's scope.
  -- Legacy shipment checks and direct client writes keep the customer mask.
  if (public.stock_access_mask(parent.account_id,line.product_id)&line.stock_level)=0
    and not (
      not legacy and coalesce(auth.role(),'')='service_role'
      and exists(select from public.users u where u.id=parent.created_by and u.role='admin' and not u.staff_disabled)
    ) then
    raise exception 'SHIPPING_SCOPE_REQUIRED';
  end if;
  select boxes into available from public.stock_colors where product_id=line.product_id
    and stock_level=line.stock_level and color_code=shade for update;

  select coalesce(sum(boxes-reserved_boxes),0) into held from public.order_stock_holds
   where product_id=line.product_id and stock_level=line.stock_level and color_code=shade
   and cancelled_at is null and backend_reference is null;
  available:=greatest(0,coalesce(available,0)-held-coalesce((select sum(boxes) from public.edit_reservations
   where product_id=line.product_id and stock_level=line.stock_level and color_code=shade),0));

  -- An acknowledged edit reuses the split already accepted by Ledger.
  select x into edit from public.order_sync_outbox j cross join lateral jsonb_array_elements(j.change_request->'items') x
   where j.order_id=line.order_id and j.change_request->>'action'='replace_items' and x->>'id'=line.id::text;
  if edit is not null then
    chosen:=coalesce((edit->>'reserved')::int,0);
    pool.owner_key:=edit->>'owner';
  elsif not legacy and auth.role()='service_role' and public.reservation_parent(parent.created_by)=parent.account_id
    and exists(select from public.users u where u.id=parent.created_by and u.account_id in (parent.account_id,parent.sub_account_id)) then
    select f.* into pool from public.family_stock f join public.accounts a on a.uzi_erp_category_key=f.category
     where a.id=parent.account_id and f.product_id=line.product_id and f.stock_level=line.stock_level and f.color_code=shade;
    if found then
      select greatest(0,pool.boxes-coalesce(sum(reserved_boxes),0)) into personal from public.order_stock_holds
       where reservation_owner=pool.owner_key and product_id=line.product_id and stock_level=line.stock_level
       and color_code=shade and cancelled_at is null and backend_reference is null;
      chosen:=case when (select reserved_first from public.family_stock_policy where account_id=parent.account_id)
        then least(line.boxes,personal) else least(personal,greatest(0,line.boxes-available)) end;
    end if;
  end if;
  if line.boxes-chosen>available then raise exception 'STOCK_SHORTAGE'; end if;
  insert into public.order_stock_holds(item_id,order_id,product_id,stock_level,color_code,boxes,reserved_boxes,reservation_owner)
    values(line.id,line.order_id,line.product_id,line.stock_level,shade,line.boxes,chosen,case when chosen>0 then pool.owner_key end);
end $$;
create or replace function public.b2b_held_stock() returns table(product_id uuid,stock_level smallint,color_code text,held bigint)
language sql stable security definer set search_path='' as $$
 select h.product_id,h.stock_level,h.color_code,sum(h.boxes) from (
 select product_id,stock_level,color_code,boxes-reserved_boxes as boxes from public.order_stock_holds where cancelled_at is null and backend_reference is null
 union all select product_id,stock_level,color_code,boxes from public.edit_reservations) h
 where public.is_admin() or public.is_catalog_guest() or public.customer_can_view_grade(h.product_id,h.stock_level)
 group by 1,2,3
$$;
create or replace function public.check_edit_stock() returns trigger language plpgsql security definer set search_path='' as $$
declare extra bigint; held bigint; available int;
begin
 perform pg_advisory_xact_lock(647681914);
 select sum(boxes) into extra from public.edit_reservations where
 (product_id,stock_level,color_code)=(new.product_id,new.stock_level,new.color_code);
 if extra is null then return new;end if;
 select sum(boxes-reserved_boxes) into held from public.order_stock_holds where cancelled_at is null and backend_reference is null
 and (product_id,stock_level,color_code)=(new.product_id,new.stock_level,new.color_code);
 select boxes into available from public.stock_colors where
 (product_id,stock_level,color_code)=(new.product_id,new.stock_level,new.color_code);
 if coalesce(held,0)+extra>coalesce(available,0) then raise exception 'STOCK_SHORTAGE';end if;
 return new;
end $$;
create or replace function public.order_edit_catalog(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare parent uuid;
begin
 select a.id into strict parent from public.orders o join public.accounts a on a.id=o.account_id
 where o.id=p_id and a.uzi_erp_category_key='贾汉' and public.ledger_enabled(a.id)
 and (public.ledger_order_status(p_id,false)->>'editing')::boolean;
 return (with reserved as (
 select product_id,stock_level,color_code,sum(boxes) qty from (
 select product_id,stock_level,color_code,boxes-reserved_boxes as boxes from public.order_stock_holds where order_id<>p_id and cancelled_at is null and backend_reference is null
 union all select product_id,stock_level,color_code,boxes from public.edit_reservations) h group by 1,2,3),
 own as (select product_id,stock_level,color_code,sum(reserved_boxes) n from public.order_stock_holds
 where order_id=p_id and reserved_boxes>0 and public.reservation_parent(auth.uid())=parent group by 1,2,3),
 editable as (select product_id,stock_level,color_code,sc.boxes_per_pallet,
 greatest(0,sc.boxes-coalesce(r.qty,0))+coalesce(h.n,0) boxes
 from public.stock_colors sc left join reserved r using(product_id,stock_level,color_code)
 full join own h using(product_id,stock_level,color_code))
 select coalesce(jsonb_agg(jsonb_build_object('product_id',s.product_id,'model',p.model,'category',p.category,'image',to_jsonb(p)->>'image_url',
 'stock_level',s.stock_level,'color_code',s.color_code,'available',s.boxes,
 'pallet',s.boxes_per_pallet,'area',case when s.stock_level=2 then coalesce(p.conversion_rate_level2,p.conversion_rate) else p.conversion_rate end)
 order by p.model,s.stock_level,s.color_code),'[]') from editable s join public.products p on p.id=s.product_id
 where s.stock_level in (1,2) and (public.stock_access_mask(parent,s.product_id)&s.stock_level)>0);
end $$;
create or replace function public.submit_order_edit(p_id uuid,p_actor uuid,p_revision int,p_sub uuid,p_quote jsonb,p_remark text)
returns void language plpgsql security definer set search_path='' as $$
declare kept int; owner_key text; o public.orders; j public.order_sync_outbox; x jsonb; lines jsonb:='[]'; k uuid:=gen_random_uuid();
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
  select coalesce(sum(boxes),0),least(n,coalesce(sum(reserved_boxes),0)),max(reservation_owner) into own,kept,owner_key from public.order_stock_holds where order_id=p_id and product_id=p.id and stock_level=grade and color_code=shade;
  if kept>0 and public.reservation_parent(p_actor) is distinct from o.account_id then raise insufficient_privilege; end if;
  if n>own then insert into public.edit_reservations values(p_id,p.id,grade,shade,n-own);end if;
  lines:=lines||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'product',p.id,'model',p.model,'level',grade,
   'color',shade,'boxes',n,'reserved',kept,'owner',case when kept>0 then owner_key end,'area',area,'price',x->'unit_price','quote',x->'price_snapshot'));
 end loop;
 req:=jsonb_build_object('key',k,'actor',p_actor,'action','replace_items','revision',j.revision,'items',lines,'remark',p_remark);
 insert into public.order_changes(id,order_id,actor,request,prior) values(k,p_id,p_actor,req,j.payload);
 update public.order_sync_outbox set change_request=req,next_poll=now(),conflict=false,tracking_token=null where order_id=p_id;
 perform public.wake_ledger_orders();
end $$;

-- Preserve the original reservation portion when reducing an order.
-- Additional units on edits still require free common stock.
do $install$
declare s text;
begin
 s:=pg_get_functiondef('public.request_order_change(uuid,int,text,jsonb,text)'::regprocedure);
 if position('sum(x.boxes)' in s)=0 then raise exception 'Check quantity guard';end if;
 s:=replace(s,'sum(x.boxes)','sum(x.boxes-x.reserved_boxes)');
 execute replace(s,$old$if p_action='edit' then$old$,$new$if p_action='edit' then
   if exists(select from public.order_stock_holds where order_id=p_id and reserved_boxes>0)
    and public.reservation_parent(auth.uid()) is distinct from o.account_id then raise insufficient_privilege;end if;$new$);

 s:=pg_get_functiondef('public.apply_order_tracking_v1(uuid,uuid,jsonb)'::regprocedure);
 if position('delete from public.order_stock_holds where item_id=i.id' in s)=0 then raise exception 'Check edit acknowledgement';end if;
 s:=replace(s,'declare ','declare old_hold public.order_stock_holds; ');
 s:=replace(s,'delete from public.order_stock_holds where item_id=i.id',
   'select * into strict old_hold from public.order_stock_holds where item_id=i.id; delete from public.order_stock_holds where item_id=i.id');
 s:=replace(s,'stock_level,color_code,boxes)','stock_level,color_code,boxes,reserved_boxes,reservation_owner)');
 s:=replace(s,$old$,'无色号'),n);$old$,$new$,'无色号'),n,least(n,old_hold.reserved_boxes),old_hold.reservation_owner);$new$);
 if position('least(n,old_hold.reserved_boxes)' in s)=0 then raise exception 'Check hold columns';end if;
 execute s;
 s:=pg_get_functiondef('public.order_edit_history(uuid)'::regprocedure);
 execute replace(s,$old$x-'quote'-'price'$old$,$new$x-'quote'-'price'-'reserved'-'owner'$new$);
end $install$;

create or replace view public.catalog_available_colors with (security_invoker=true) as
select product_id,stock_level,color_code::varchar(16) color_code,coalesce(sc.boxes_per_pallet,r.boxes_per_pallet) boxes_per_pallet,
 greatest(sc.boxes-coalesce(h.held,0)::integer,0)+coalesce(r.boxes,0) boxes,coalesce(r.boxes,0) reserved_boxes
from public.stock_colors sc left join public.b2b_held_stock() h using(product_id,stock_level,color_code)
full join public.family_available() r using(product_id,stock_level,color_code);
create or replace view public.v_products_with_colors with (security_invoker=true) as
select p.id as product_id,p.model,p.category,p.conversion_rate,p.remark,p.image_url,p.display_order,
  coalesce(sum(sc.boxes) filter(where sc.stock_level=1),0) total_boxes_level1,
  coalesce(sum(sc.boxes) filter(where sc.stock_level=2),0) total_boxes_level2,
  json_agg(json_build_object('color_code',sc.color_code,'stock_level',sc.stock_level,
      'reserved_boxes',sc.reserved_boxes,'boxes',sc.boxes,'boxes_per_pallet',sc.boxes_per_pallet)
      order by sc.color_code,sc.stock_level) filter(where sc.boxes>0) colors,
  p.conversion_rate_level2,p.image_urls,coalesce(sum(sc.reserved_boxes),0) reserved_boxes
from public.products p left join public.catalog_available_colors sc on sc.product_id=p.id
group by p.id;

-- A single scalar response avoids PostgREST page caps. Send codes for search,
-- not per-color stock, pallet sizes or full image galleries.
create or replace function public.catalog_summary() returns json
language sql stable security invoker set search_path='' as $$
  select json_build_object('models',coalesce(json_agg(row_to_json(t) order by t.product_id),'[]'::json))
  from (
    select p.id product_id,p.model,p.category,p.remark,p.image_url,p.conversion_rate,p.conversion_rate_level2,p.display_order,
      coalesce(sum(c.boxes) filter(where c.stock_level=1),0) total_boxes_level1,
      coalesce(sum(c.boxes) filter(where c.stock_level=2),0) total_boxes_level2,
      array_agg(c.color_code order by c.color_code,c.stock_level) filter(where c.boxes>0) color_codes,coalesce(sum(c.reserved_boxes),0) reserved_boxes
    from public.products p left join public.catalog_available_colors c on c.product_id=p.id
    group by p.id
  ) t
$$;
-- Tuple order matches decodeCatalog in useProducts.ts. Preserve RLS and grade masks.
create or replace function public.catalog_compact() returns json
language sql stable security invoker set search_path='' as $$
 select coalesce(json_agg(json_build_array(p.id,p.model,p.category,p.image_url,p.remark,
   p.conversion_rate,p.conversion_rate_level2,p.display_order,p.l1,p.l2,p.codes,p.reserved_boxes) order by p.id),'[]'::json)
 from (
   select p.id,p.model,p.category,p.image_url,p.remark,p.conversion_rate,p.conversion_rate_level2,p.display_order,
     coalesce(sum(c.boxes) filter(where c.stock_level=1),0) l1,
     coalesce(sum(c.boxes) filter(where c.stock_level=2),0) l2,
     array_agg(c.color_code order by c.color_code,c.stock_level) filter(where c.boxes>0) codes,coalesce(sum(c.reserved_boxes),0) reserved_boxes
   from public.products p left join public.catalog_available_colors c on c.product_id=p.id group by p.id
 ) p
$$;
notify pgrst,'reload schema';
