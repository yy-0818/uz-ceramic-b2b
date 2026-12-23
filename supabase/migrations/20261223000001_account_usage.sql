-- One row per observed Auth session. Never expose session IDs to the dashboard.
create table public.usage_sessions(
 sid uuid primary key, uid uuid not null references public.users on delete cascade,
 started timestamptz not null, seen timestamptz not null, device text not null
);
create index usage_sessions_user on public.usage_sessions(uid,seen desc);
create index usage_sessions_history on public.usage_sessions(started desc);
create table public.usage_views(
 uid uuid not null references public.users on delete cascade,
 at timestamptz not null default now(), page text not null
);
create index usage_views_recent on public.usage_views(uid,at desc);
create index usage_events_actor on public.member_events(actor,at desc);
alter table public.usage_sessions enable row level security;
alter table public.usage_views enable row level security;
revoke all on public.usage_sessions,public.usage_views from public,anon,authenticated;

create function public.record_usage(device_name text, view_name text default null)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); s uuid:=(auth.jwt()->>'session_id')::uuid; began timestamptz;
begin
 select created_at into began from auth.sessions where id=s and user_id=me;
 if began is null or not exists(select from public.users where id=me and role in ('customer','fin_customer') and not staff_disabled)
 then raise insufficient_privilege; end if;
 insert into public.usage_sessions values(s,me,began,now(),left(coalesce(device_name,''),64))
 on conflict(sid) do update set seen=now() where usage_sessions.seen<now()-interval '2 seconds';
 if view_name in ('workspace','catalog','inventory','receipts','prices','checkout','orders','finance','chat','showroom','settings','product','notifications')
 and not exists(select from public.usage_views where uid=me and page=view_name and at>now()-interval '2 seconds') then
   insert into public.usage_views(uid,page) values(me,view_name);
 end if;
end $$;

create function public.account_usage(mode text default 'summary', target uuid default null, page_no integer default 0, scope_ids uuid[] default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'Asia/Tashkent')::date; result jsonb;
begin
 if public.is_admin() is not true or staff_access.permits(array['accounts']) is not true then raise insufficient_privilege; end if;
 if mode='history' then
   select coalesce(jsonb_agg(t),'[]') into result from (
    select s.uid,s.started,s.device from public.usage_sessions s join public.users u on u.id=s.uid
    where (scope_ids is null or s.uid=any(scope_ids)) and (target is null or s.uid=target) and u.role in ('customer','fin_customer')
    order by s.started desc,s.sid limit 50 offset greatest(page_no,0)*50)t;
   return result;
 end if;
 with members as (
 select u.id,u.account_id,h.email,coalesce(m.label,u.full_name) as name,u.created_at,
 u.staff_disabled or a.status<>'active' or p.status<>'active' as disabled,
 h.last_sign_in_at as login,m.seen as legacy
 from public.users u join auth.users h on h.id=u.id join public.accounts a on a.id=u.account_id
 join public.accounts p on p.id=coalesce(a.parent_id,a.id)
 left join public.member_activity m on m.uid=u.id
 where u.role in ('customer','fin_customer') and not a.uzi_erp_archived and not p.uzi_erp_archived
 and a.legacy_retired_at is null and p.legacy_retired_at is null
 and (target is null or u.id=target)
 and (not u.staff_disabled or (select event from public.member_events where subject=u.id and account=a.id
 and event in ('disable','enable','reset') order by id desc limit 1)='disable')
 ), events as (
 select v.uid,v.at,v.page from public.usage_views v join members m on m.id=v.uid where v.at>=now()-interval '31 days'
 union all
 select e.actor,e.at,case when event='submitted' then 'submitted' else 'changed' end
 from public.member_events e join members m on m.id=e.actor where e.at>=now()-interval '31 days'
 and e.event in ('submitted','approved','rejected','cancelled','edit','cancel')
 ), latest as (
 select distinct on(uid) uid,at,page from events order by uid,at desc
 ), daily as (
 select uid,today-(at at time zone 'Asia/Tashkent')::date as age,count(*) as n from events group by 1,2
 ), totals as (
 select uid,jsonb_object_agg(age,n) as days from daily where age between 0 and 29 group by uid
 )
 select coalesce(jsonb_agg(t),'[]') into result from (
 select m.*,greatest(s.seen,e.at,case when s.seen is null then m.legacy end) as seen,s.device,s.devices,s.first_login,s.logins,
 coalesce(d.days,'{}') as days,e.page,e.at,
 (select count(*) from public.orders o where o.created_by=m.id and o.created_at>=now()-interval '30 days') as orders,
 case when target is not null then (select jsonb_agg(z) from (select at,page from events where uid=m.id order by at desc limit 30)z) end as recent
 from members m left join totals d on d.uid=m.id
 left join lateral (select max(seen) seen,(array_agg(device order by seen desc))[1] device,
 count(*) filter(where seen>now()-interval '1 minute') devices,min(started) first_login,
 count(*) filter(where started>=now()-interval '30 days') logins from public.usage_sessions where uid=m.id)s on true
 left join latest e on e.uid=m.id
 )t;
 return result;
end $$;
revoke all on function public.record_usage(text,text),public.account_usage(text,uuid,integer,uuid[]) from public,anon;
grant execute on function public.record_usage(text,text),public.account_usage(text,uuid,integer,uuid[]) to authenticated;
