-- AI metadata is independent from product master data. Replacing photos invalidates derived tags.
create table public.tp_tile_visual (
 product_id uuid primary key references public.products(id) on delete cascade,
 photo text, gallery text[], tags jsonb not null, overrides jsonb not null default '{}',
 updated_at timestamptz not null default now()
);
create table public.tp_tile_test_orders (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id),
 lines jsonb not null, created_at timestamptz not null default now(), confirmed_at timestamptz
);
alter table public.tp_tile_visual enable row level security;
alter table public.tp_tile_test_orders enable row level security;
revoke all on public.tp_tile_visual, public.tp_tile_test_orders from public,anon,authenticated;
grant select,insert,update on public.tp_tile_visual to service_role;

create function public.tp_tile_allowed() returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid()='13674a05-5c1a-4f58-be17-727ee6afcd1d'::uuid and public.is_test_customer() and exists(
 select from public.tp_ai_pilot p join public.users u on u.id=p.user_id
 where p.user_id=auth.uid() and p.enabled and not u.staff_disabled and u.role='test_customer'
 and p.waiting_since is null and p.reply is null)
$$;
create function public.tp_tile_catalog() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d jsonb;
begin
 if public.tp_tile_allowed() is not true then raise insufficient_privilege; end if;
 d:=public.test_stock_catalog()::jsonb;
 if d->>'demo'='true' then return d; end if;
 return jsonb_build_object('demo',false,'models',coalesce((select jsonb_agg(
 (m-'image_urls'-'remark') || jsonb_build_object('visual',v.tags||v.overrides,'image_url',coalesce(v.photo,v.gallery[1],m->>'image_url')))
 from jsonb_array_elements(d->'models') m left join public.tp_tile_visual v on v.product_id=(m->>'product_id')::uuid
 and v.photo is not distinct from (m->>'image_url') and coalesce(to_jsonb(v.gallery),'null')=m->'image_urls'),'[]'));
end $$;

-- Confirmation can only convert an unexpired, server-generated draft. No Ledger writes or holds.
create function public.tp_tile_checkout(action_ text, items_ jsonb default null, draft_ uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); existing public.tp_tile_test_orders; d jsonb; item jsonb; line jsonb; result jsonb:='[]'; qty int;
begin
 if public.tp_tile_allowed() is not true then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(71342200);
 if action_='history' then
 return coalesce((select jsonb_agg(to_jsonb(t)) from (select id,lines,confirmed_at from public.tp_tile_test_orders where user_id=me and confirmed_at is not null order by confirmed_at desc limit 20)t),'[]');
 elsif action_='confirm' then
 select * into strict existing from public.tp_tile_test_orders where id=draft_ and user_id=me for update;
 if existing.confirmed_at is not null then return to_jsonb(existing); end if;
 if existing.created_at<now()-interval '10 minutes' then raise exception 'expired';end if;
 items_:=existing.lines;
 elsif action_='draft' then
 if (select count(*) from public.tp_tile_test_orders where user_id=me and created_at>now()-interval '1 hour')>=60 then raise exception 'limit';end if;
 else raise insufficient_privilege; end if;
 if items_ is null or jsonb_typeof(items_)<>'array' or jsonb_array_length(items_) not between 1 and 20 then raise exception 'invalid';end if;
 d:=public.test_stock_catalog()::jsonb;
 for item in select value from jsonb_array_elements(items_) loop
 if coalesce(item->>'qty','') !~ '^[1-9][0-9]{0,5}$' then raise exception 'quantity';end if;
 qty:=(item->>'qty')::int;
 select jsonb_build_object('product',m->>'product_id','model',m->>'model','grade',c->'stock_level','shade',c->>'color_code','qty',qty,
 'area',round(qty*case when c->>'stock_level'='2' then coalesce((m->>'conversion_rate_level2')::numeric,(m->>'conversion_rate')::numeric) else (m->>'conversion_rate')::numeric end,4))
 into strict line from jsonb_array_elements(d->'models') m,jsonb_array_elements(m->'colors') c
 where m->>'model'=item->>'model' and c->>'stock_level'=item->>'grade' and c->>'color_code'=item->>'shade' and (c->>'boxes')::numeric>=qty;
 if coalesce((line->>'area')::numeric,0)<=0 or exists(select from jsonb_array_elements(result) l where l-'qty'-'area'=line-'qty'-'area') then raise exception 'invalid lot';end if;
 result:=result||jsonb_build_array(line);
 end loop;
 if action_='draft' then
 insert into public.tp_tile_test_orders(user_id,lines) values(me,result) returning * into existing;
 else
 if existing.lines<>result then raise exception 'changed';end if;
 update public.tp_tile_test_orders set confirmed_at=now() where id=draft_ returning * into existing;
 end if;
 return to_jsonb(existing);
end $$;
revoke all on function public.tp_tile_allowed(),public.tp_tile_catalog(),public.tp_tile_checkout(text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.tp_tile_catalog(),public.tp_tile_checkout(text,jsonb,uuid) to authenticated;
