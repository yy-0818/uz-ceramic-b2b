-- Private per-login collections. No grants on base tables, even for platform staff.
create schema if not exists trade_private;
revoke all on schema trade_private from public,anon,authenticated;
grant usage on schema trade_private to anon,authenticated;
create table trade_private.books(
 owner_id uuid references public.users(id) on delete cascade,
 scope_id text not null, kind text check(kind in ('buy','sell')), rev int not null,
 body jsonb not null, primary key(owner_id,scope_id,kind));
create table trade_private.members(
 parent uuid references public.accounts(id) on delete cascade,
 child uuid references public.accounts(id) on delete cascade, primary key(parent,child));
create table trade_private.links(
 token uuid primary key default gen_random_uuid(), owner_id uuid references public.users(id) on delete cascade,
 scope_id text not null, doc uuid not null, version int not null, snapshot jsonb not null,
 expires timestamptz not null, stopped boolean not null default false, pin uuid,
 views int not null default 0, response text, replied timestamptz, unique(owner_id,scope_id,doc,version));
alter table trade_private.books enable row level security;
alter table trade_private.members enable row level security;
alter table trade_private.links enable row level security;
revoke all on all tables in schema trade_private from public,authenticated,anon;

create function trade_private.scope_for(who uuid,k text) returns text
language sql stable set search_path='' as $$
 select case when u.role='admin' then u.id::text else concat_ws(':',a.id,a.parent_id) end
 from public.users u left join public.accounts a on a.id=u.account_id
 left join public.accounts p on p.id=coalesce(a.parent_id,a.id)
 where u.id=who and not u.staff_disabled and k in ('buy','sell') and (
 (u.role='admin' and k='buy' and (u.is_super_admin or u.staff_permissions is null or u.staff_permissions @> array['catalog','checkout']))
 or (u.role in ('customer','fin_customer') and a.status='active' and p.status='active'
 and a.legacy_retired_at is null and p.legacy_retired_at is null and not a.uzi_erp_archived and not p.uzi_erp_archived
 and (k='buy' or a.parent_id is null or exists(select from trade_private.members m where m.child=a.id and m.parent=p.id))))
$$;

-- Rebuild every outward field, including individual line items. Never serve a saved book.
create function trade_private.project(s jsonb) returns jsonb language sql immutable set search_path='' as $$
select jsonb_build_object('scene',s->>'scene','shop',s->>'shop','contact',s->>'contact','logo',s->>'logo','title',s->>'title',
 'language',s->>'language','currency',s->>'currency','note',s->>'note','type',s->>'type','discount',s->>'discount',
 'delivery',s->>'delivery','date',s->>'date','until',s->>'until','number',s->>'number','theme',s->>'theme',
 'lines',(select jsonb_agg(jsonb_build_object('name',x->>'name','image',x->>'image','size',x->>'size',
 'grade',x->>'grade','shade',x->>'shade','qty',x->>'qty','area',x->>'area','price',x->>'price') order by n)
 from jsonb_array_elements(s->'lines') with ordinality as l(x,n)))
$$;

create function trade_private.manage(k text,op text,arg jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); scope text:=trade_private.scope_for(who,k);
 v int; d uuid; link trade_private.links; b jsonb; main boolean;
begin
 if who is null or scope is null then raise exception 'DENIED'; end if;
 select exists(select from public.accounts a where a.id::text=scope and a.parent_id is null and k='sell') into main;
 if op='summary' then
 return jsonb_build_object('active',(select count(*) from trade_private.books b cross join lateral jsonb_array_elements(b.body->'docs') x where b.owner_id=who and b.scope_id=scope and b.kind=k and x->>'archived'='false'),
 'feedback',(select count(*) from trade_private.links where k='sell' and owner_id=who and scope_id=scope and not stopped and expires>now() and response is not null));
 end if;
 if op='access' then return 'true'; end if;
 if op='read' then
 select jsonb_build_object('rev',rev,'body',body) into b from trade_private.books where owner_id=who and scope_id=scope and kind=k;
 return coalesce(b,'{"rev":0}'::jsonb)||jsonb_build_object('scope',scope,'main',main,
 'children',case when main then (select jsonb_agg(jsonb_build_object('id',a.id,'name',a.account_name,'allowed',m.child is not null))
 from public.accounts a left join trade_private.members m on m.child=a.id and m.parent::text=scope
 where a.parent_id::text=scope and a.status='active' and not a.uzi_erp_archived and a.legacy_retired_at is null) end,
 'links',case when k='sell' then (select jsonb_agg(to_jsonb(l)-'snapshot'-'owner_id'-'scope_id' order by l.expires desc)
 from trade_private.links l where l.owner_id=who and l.scope_id=scope) end);
 end if;
 if (arg->>'scope') is distinct from scope then raise exception 'DENIED'; end if;
 if op='save' then
 if jsonb_typeof(arg->'body') is distinct from 'object' or octet_length((arg->'body')::text)>4000000 then raise exception 'LIMIT'; end if;
 if (arg->>'rev')::int=0 then
 insert into trade_private.books values(who,scope,k,1,arg->'body') on conflict do nothing returning rev into v;
 else
 update trade_private.books set body=arg->'body',rev=rev+1 where owner_id=who and scope_id=scope and kind=k and rev=(arg->>'rev')::int returning rev into v;
 end if;
 if v is null then raise exception 'CONFLICT'; end if;
 return to_jsonb(v);
 end if;
 if k<>'sell' then raise exception 'DENIED'; end if;
 if op='grant' and main then
 d:=(arg->>'child')::uuid;
 if not exists(select from public.accounts a where a.id=d and a.parent_id::text=scope) then raise exception 'DENIED'; end if;
 if (arg->>'allow')::boolean then insert into trade_private.members values(scope::uuid,d) on conflict do nothing;
 else delete from trade_private.members where parent::text=scope and child=d;
 update trade_private.links set stopped=true where scope_id=concat_ws(':',d,scope) and not stopped;
 end if;
 return 'true';
 end if;
 d:=(arg->>'doc')::uuid;
 if op='stop' then
 update trade_private.links set stopped=true where owner_id=who and scope_id=scope and token=(arg->>'token')::uuid;
 return 'true';
 elsif op='publish' then
 perform 1 from trade_private.books where owner_id=who and scope_id=scope and kind=k and rev=(arg->>'rev')::int for update;
 if not found then raise exception 'CONFLICT'; end if;
 b:=trade_private.project(arg->'snapshot');
 if coalesce(jsonb_array_length(b->'lines'),0) not between 1 and 100 or octet_length(b::text)>600000 or
 (arg->>'days')::int not in (1,3,7,30) then raise exception 'LIMIT'; end if;
 update trade_private.links set stopped=true where owner_id=who and scope_id=scope and doc=d and not stopped;
 select coalesce(max(version),0)+1 into v from trade_private.links where owner_id=who and scope_id=scope and doc=d;
 insert into trade_private.links(owner_id,scope_id,doc,version,snapshot,expires,pin)
 values(who,scope,d,v,b,now()+make_interval(days=>(arg->>'days')::int),case when (arg->>'protect')::boolean then gen_random_uuid() end) returning * into link;
 return to_jsonb(link)-'snapshot'-'owner_id'-'scope_id';
 end if;
 raise exception 'DENIED';
end $$;
create function trade_private.visit(t uuid,code uuid,reply text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare l trade_private.links;
begin
 select * into l from trade_private.links where token=t and not stopped and expires>now() for update;
 if not found or trade_private.scope_for(l.owner_id,'sell') is distinct from l.scope_id then return null; end if;
 if l.pin is not null and l.pin is distinct from code then return '{"locked":true}'; end if;
 if reply is null then
 update trade_private.links set views=least(views,99999999)+1 where token=t;
 elsif reply in ('interest','change') and (l.replied is null or l.replied<now()-interval '30 seconds') then
 update trade_private.links set response=reply,replied=now() where token=t;
 else raise exception 'RETRY'; end if;
 return l.snapshot||jsonb_build_object('version',l.version,'until',l.expires);
end $$;
revoke all on all functions in schema trade_private from public,anon,authenticated;
grant execute on function trade_private.manage(text,text,jsonb) to authenticated;
grant execute on function trade_private.visit(uuid,uuid,text) to anon,authenticated;
create function public.trade_book(k text,op text,arg jsonb) returns jsonb language sql security invoker set search_path='' as $$
 select trade_private.manage(k,op,arg)
$$;
create function public.trade_view(t uuid,code uuid default null,reply text default null) returns jsonb language sql security invoker set search_path='' as $$
 select trade_private.visit(t,code,reply)
$$;
revoke all on function public.trade_book(text,text,jsonb),public.trade_view(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.trade_book(text,text,jsonb) to authenticated;
grant execute on function public.trade_view(uuid,uuid,text) to anon,authenticated;
