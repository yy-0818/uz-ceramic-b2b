create function public.tp_customer_ai_enabled(who uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.users u join public.accounts a on a.id=u.account_id
 join public.accounts parent on parent.id=coalesce(a.parent_id,a.id)
 where u.id=who and u.role in ('customer','fin_customer') and not u.staff_disabled
 and a.status='active' and not a.uzi_erp_archived and parent.status='active' and not parent.uzi_erp_archived
 and (not u.is_clerk or ('chat'=any(u.staff_permissions) and 'catalog'=any(u.staff_permissions))))
$$;
revoke all on function public.tp_customer_ai_enabled(uuid) from public,anon,authenticated;

create function public.tp_customer_ai_self() returns boolean language sql stable security definer set search_path='' as $$
 select public.tp_customer_ai_enabled(auth.uid())
$$;
revoke all on function public.tp_customer_ai_self() from public,anon;
grant execute on function public.tp_customer_ai_self() to authenticated;

grant select(product_id,photo,gallery,tags,overrides) on public.tp_tile_visual to authenticated;
create policy customer_visible_tile_tags on public.tp_tile_visual for select to authenticated using (
 (select public.tp_customer_ai_self()) and public.customer_can_view_product(product_id,null)
);

-- Preserve caller RLS, grade restrictions, and stock holds from the storefront.
create function public.tp_customer_ai_catalog() returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if not public.tp_customer_ai_self() then raise insufficient_privilege;end if;
 return (select jsonb_build_object('demo',false,'models',coalesce(jsonb_agg(jsonb_build_object(
 'product_id',p.product_id,'model',p.model,'category',p.category,'conversion_rate',p.conversion_rate,
 'conversion_rate_level2',p.conversion_rate_level2,'image_url',coalesce(p.image_url,p.image_urls[1]),
 'visual',v.tags||v.overrides,'colors',lots.colors) order by p.model),'[]'))
 from public.v_products_with_colors p
 cross join lateral (select jsonb_agg(jsonb_build_object('stock_level',c.stock_level,'color_code',c.color_code,'boxes',c.boxes)) colors
 from json_to_recordset(p.colors) c(stock_level int,color_code text,boxes int)
 where c.boxes>0 and public.customer_can_view_grade(p.product_id,c.stock_level)) lots
 left join public.tp_tile_visual v on v.product_id=p.product_id and v.photo is not distinct from p.image_url and v.gallery is not distinct from p.image_urls
 where lots.colors is not null);
end $$;
revoke all on function public.tp_customer_ai_catalog() from public,anon;
grant execute on function public.tp_customer_ai_catalog() to authenticated;
create or replace function public.tp_ai_access(action_ text default 'status', message_ text default '', target_ uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid();
 pilot public.tp_ai_pilot;
 period_start timestamptz:=date_trunc('month',now() at time zone 'Asia/Tashkent' - interval '14 days') at time zone 'Asia/Tashkent' + interval '14 days';
begin
 if exists(select from public.users where id=me and role='admin' and is_super_admin and not staff_disabled) then
  if action_='reply' and length(trim(message_)) between 1 and 1000 then
   update public.tp_ai_pilot set reply=trim(message_),waiting_since=null,question=null where user_id=target_ and waiting_since is not null;
   if not found then raise exception 'STALE'; end if;
  elsif action_ in ('enable','disable') then
   update public.tp_ai_pilot set enabled=action_='enable' where user_id=target_;
  elsif action_<>'status' then raise insufficient_privilege;
  end if;
  return jsonb_build_object('pilots',(select coalesce(jsonb_agg(jsonb_build_object('id',p.user_id,'name',u.full_name,'enabled',p.enabled,'question',p.question)),'[]') from public.tp_ai_pilot p join public.users u on u.id=p.user_id where u.role='test_customer' and not u.staff_disabled),
    'spent',(select coalesce(sum(units),0)/10000000.0 from public.tp_ai_meter where at_time>=period_start),
    'calls',(select count(*) from public.tp_ai_meter where at_time>=period_start));
 end if;
 if public.tp_customer_ai_self() then
  if action_<>'status' then raise insufficient_privilege;end if;
  return jsonb_build_object('allowed',true,'customer',true);
 end if;
 select p.* into pilot from public.tp_ai_pilot p join public.users u on u.id=p.user_id
 where p.user_id=me and p.enabled and u.role='test_customer' and not u.staff_disabled and public.is_test_customer() for update of p;
 if not found then raise insufficient_privilege; end if;
 if action_='handoff' and length(trim(message_)) between 1 and 1000 and pilot.waiting_since is null then
  update public.tp_ai_pilot set question=trim(message_),waiting_since=now(),reply=null where user_id=me returning * into pilot;
 elsif action_='resume' then
  update public.tp_ai_pilot set question=null,waiting_since=null,reply=null where user_id=me returning * into pilot;
 elsif action_<>'status' then raise insufficient_privilege;
 end if;
 return jsonb_build_object('allowed',true,'waiting',pilot.waiting_since is not null,'reply',pilot.reply);
end $$;

create or replace function public.tp_ai_charge(uid_ uuid, request_ uuid, input_ integer default null, output_ integer default null)
returns text language plpgsql security definer set search_path='' as $$
declare
 ts timestamptz;
 start_ timestamptz;
 cap_ bigint;
begin
 if input_ is not null and output_ is not null and input_>=0 and output_>=0 then
  update public.tp_ai_meter set input_tokens=input_,output_tokens=output_,units=input_::bigint+5::bigint*output_
    where request_id=request_ and uid=uid_ and input_tokens is null;
  if not found then raise exception 'INVALID_SETTLEMENT'; end if;
  return 'settled';
 end if;
 perform pg_advisory_xact_lock(22816045);
 ts:=clock_timestamp();
 start_ := (date_trunc('month',(ts at time zone 'Asia/Tashkent') - interval '14 days') + interval '14 days') at time zone 'Asia/Tashkent';
 cap_ := case when start_<'2027-01-15 00:00:00+05' then 550000000 else 950000000 end;
 if not public.tp_customer_ai_enabled(uid_) and not exists(select from public.tp_ai_pilot p join public.users u on u.id=p.user_id where p.user_id=uid_ and p.enabled and p.waiting_since is null and p.reply is null and u.role='test_customer' and not u.staff_disabled) then return 'denied'; end if;
 if exists(select from public.tp_ai_meter where request_id=request_) then return 'duplicate'; end if;
 if (select count(*) from public.tp_ai_meter where uid=uid_ and at_time>ts-interval '1 minute')>=6
 or (select count(*) from public.tp_ai_meter where uid=uid_ and at_time>ts-interval '24 hours')>=50 then return 'limit'; end if;
 if (select coalesce(sum(units),0) from public.tp_ai_meter where at_time>=start_)+50000>cap_ then return 'budget'; end if;
 insert into public.tp_ai_meter(request_id,uid,at_time) values(request_,uid_,ts);
 return 'reserved';
end $$;
