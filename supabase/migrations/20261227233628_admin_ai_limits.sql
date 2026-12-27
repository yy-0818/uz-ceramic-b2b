-- One source for chat authorization and quota reservations. No access to
-- management actions or pilot conversations is implied by assistant access.
create function public.tp_ai_actor(who uuid) returns text
language sql stable security definer set search_path='' as $$
 select case
   when public.tp_customer_ai_enabled(who) then 'customer'
   when exists (
     select from public.users u join public.accounts a on a.id=u.account_id
     where u.id=who and u.role='admin' and not u.is_clerk and not u.staff_disabled
       and a.legacy_retired_at is null and a.status='active'
       and (u.is_super_admin or u.staff_permissions is null or
         ('chat'=any(u.staff_permissions) and u.staff_permissions && array['catalog','inventory']))
   ) then 'admin'
   when exists (
     select from public.tp_ai_pilot p join public.users u on u.id=p.user_id
     where p.user_id=who and p.enabled and p.waiting_since is null and p.reply is null
       and u.role='test_customer' and not u.staff_disabled
   ) then 'test'
 end
$$;
revoke all on function public.tp_ai_actor(uuid) from public,anon,authenticated;

-- Never accept a caller-selected role or account. Return no profile or dashboard data.
create function public.tp_ai_session() returns text
language sql stable security definer set search_path='' as $$
 select public.tp_ai_actor(auth.uid())
$$;
revoke all on function public.tp_ai_session() from public,anon;
grant execute on function public.tp_ai_session() to authenticated;

create policy admin_visible_tile_tags on public.tp_tile_visual for select to authenticated using (
 (select public.tp_ai_session())='admin'
 and product_id in (select p.id from public.products p)
);

-- Use the staff member's existing inventory view with caller RLS. No customer
-- identifiers, prices, account settings or order data are part of this response.
create function public.tp_admin_ai_catalog() returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
 if public.tp_ai_session() is distinct from 'admin' then raise insufficient_privilege; end if;
 return (select jsonb_build_object('demo',false,'models',coalesce(jsonb_agg(jsonb_build_object(
   'model',p.model,'category',p.category,'conversion_rate',p.conversion_rate,
   'conversion_rate_level2',p.conversion_rate_level2,'image_url',coalesce(p.image_url,p.image_urls[1]),
   'visual',v.tags||v.overrides,'colors',lots.colors) order by p.model),'[]'))
 from public.v_products_with_colors p
 cross join lateral (
   select jsonb_agg(jsonb_build_object('stock_level',c.stock_level,'color_code',c.color_code,'boxes',c.boxes)) colors
   from json_to_recordset(p.colors) c(stock_level int,color_code text,boxes int)
   where c.boxes>0 and c.stock_level in (1,2)
 ) lots
 left join public.tp_tile_visual v on v.product_id=p.product_id
   and v.photo is not distinct from p.image_url and v.gallery is not distinct from p.image_urls
 where lots.colors is not null);
end $$;
revoke all on function public.tp_admin_ai_catalog() from public,anon;
grant execute on function public.tp_admin_ai_catalog() to authenticated;

create index tp_ai_meter_user_time on public.tp_ai_meter(uid, at_time);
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
 if public.tp_ai_actor(uid_) is null then return 'denied'; end if;
 if exists(select from public.tp_ai_meter where request_id=request_) then return 'duplicate'; end if;
 if (select count(*) from public.tp_ai_meter where uid=uid_ and at_time>ts-interval '1 minute')>=12
 or (select count(*) from public.tp_ai_meter where uid=uid_ and at_time>ts-interval '24 hours')>=150 then return 'limit'; end if;
 if (select coalesce(sum(units),0) from public.tp_ai_meter where at_time>=start_)+50000>cap_ then return 'budget'; end if;
 insert into public.tp_ai_meter(request_id,uid,at_time) values(request_,uid_,ts);
 return 'reserved';
end $$;
