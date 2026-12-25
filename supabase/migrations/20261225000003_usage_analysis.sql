-- Existing views have no session or account snapshot. Do not infer their device.
alter table public.usage_views add column event_id bigint generated always as identity,
 add column owner_id uuid, add column session_key uuid;
alter table public.usage_views alter column session_key set default (auth.jwt()->>'session_id')::uuid;
alter table public.usage_sessions add column owner_id uuid;
create index usage_views_cursor on public.usage_views(uid,at desc,event_id desc);
create table public.usage_interest(
 id bigint generated always as identity primary key, uid uuid not null references public.users on delete cascade,
 owner_id uuid not null, session_key uuid not null, at timestamptz default now() not null,
 action text not null, product uuid not null
);
create index usage_interest_user on public.usage_interest(uid,at desc,id desc);
alter table public.usage_interest enable row level security;
revoke all on public.usage_interest from public,anon,authenticated;

create function public.usage_signal(action_name text, items uuid[]) returns void
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); sid uuid:=(auth.jwt()->>'session_id')::uuid; owner uuid;
begin
 select u.account_id into owner from public.users u join auth.sessions s on s.user_id=u.id
 where u.id=me and s.id=sid and not u.staff_disabled and u.role in ('customer','fin_customer');
 if owner is null or action_name not in ('view','favorite','cart','lookup') or cardinality(items)>100 then
 raise insufficient_privilege; end if;
 insert into public.usage_interest(uid,owner_id,session_key,action,product)
 select me,owner,sid,action_name,p.id from public.products p where p.id=any(items)
 and not exists(select from public.usage_interest i where i.uid=me and i.action=action_name and i.product=p.id and i.at>now()-interval '2 seconds');
end $$;
create or replace function public.record_usage(device_name text, view_name text default null)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); s uuid:=(auth.jwt()->>'session_id')::uuid; began timestamptz;
begin
 select created_at into began from auth.sessions where id=s and user_id=me;
 if began is null or not exists(select from public.users where id=me and role in ('customer','fin_customer') and not staff_disabled)
 then raise insufficient_privilege; end if;
 insert into public.usage_sessions(sid,uid,started,seen,device,owner_id)
 values(s,me,began,now(),left(coalesce(device_name,''),64),(select account_id from public.users where id=me))
 on conflict(sid) do update set seen=now() where usage_sessions.seen<now()-interval '2 seconds';
 if view_name in ('workspace','catalog','inventory','receipts','prices','checkout','orders','finance','chat','showroom','settings','product','notifications')
 and not exists(select from public.usage_views where uid=me and page=view_name and at>now()-interval '2 seconds') then
   insert into public.usage_views(uid,page,owner_id) values(me,view_name,(select account_id from public.users where id=me));
 end if;
end $$;

create function public.usage_analysis(target uuid, since date, until_day date, section text default 'overview',
 module_name text default '', keyword text default '', client text default '', after_at timestamptz default null,
 after_key text default '', take integer default 50, whole_group boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 lo timestamptz:=since::timestamp at time zone 'Asia/Tashkent';
 hi timestamptz:=(until_day+1)::timestamp at time zone 'Asia/Tashkent';
 root uuid; sensitive boolean:=public.is_super_admin() is true; result jsonb;
begin
 if public.is_admin() is not true or staff_access.permits(array['accounts']) is not true
 or not exists(select from public.users where id=auth.uid() and role='admin' and not staff_disabled)
 or (section='interest' and not sensitive) then raise insufficient_privilege; end if;
 if lo is null or hi is null or until_day-since not between 0 and 89 or take is null or take not between 1 and 100
 or section not in ('overview','activity','interest','devices','business') then raise invalid_parameter_value; end if;
 select coalesce(a.parent_id,a.id) into root from public.users u join public.accounts a on a.id=u.account_id
 join public.accounts p on p.id=coalesce(a.parent_id,a.id)
 where u.id=target and (not u.staff_disabled or (select event from public.member_events where subject=u.id and account=a.id
 and event in ('disable','enable','reset') order by id desc limit 1)='disable') and u.role in ('customer','fin_customer') and not a.uzi_erp_archived and not p.uzi_erp_archived
 and a.legacy_retired_at is null and p.legacy_retired_at is null;
 if root is null then raise insufficient_privilege; end if;
 with members as materialized (
 select u.id,u.account_id from public.users u join public.accounts a on a.id=u.account_id
 where (not u.staff_disabled or (select event from public.member_events where subject=u.id and account=a.id
 and event in ('disable','enable','reset') order by id desc limit 1)='disable')
 and coalesce(a.parent_id,a.id)=root and (whole_group or u.id=target) and u.role in ('customer','fin_customer')
 and not a.uzi_erp_archived and a.legacy_retired_at is null
 ), purchases as (
 select o.id,o.created_by uid,o.created_at at,o.order_no from public.orders o join members m on m.id=o.created_by
 where o.created_at>=lo and o.created_at<hi and o.account_id=root and m.account_id in (o.account_id,o.sub_account_id)
 ), signals as (
 select i.* from public.usage_interest i join members m on m.id=i.uid and m.account_id=i.owner_id
 where sensitive and i.at>=lo and i.at<hi
 ), feed as (
 select v.uid,v.at,'v'||v.event_id k,v.page kind,'' subject,s.device,
 case when s.sid is not null then md5(s.sid::text||v.uid::text) end visit
 from public.usage_views v join members m on m.id=v.uid and (v.owner_id is null or v.owner_id=m.account_id)
 left join public.usage_sessions s on s.sid=v.session_key and s.uid=v.uid
 where v.at>=lo and v.at<hi and section in ('overview','activity')
 union all select e.actor,e.at,'e'||e.id,case when e.event='submitted' then 'submitted' else 'changed' end,
 case when sensitive then coalesce(o.order_no,'') else '' end,null,null
 from public.member_events e join members m on m.id=e.actor
 left join public.orders o on o.id=e.subject and o.account_id=root
 where e.account in (root,m.account_id) and e.at>=lo and e.at<hi and (e.event in ('approved','rejected','cancelled','edit','cancel')
 or (e.event='submitted' and not exists(select from purchases p where p.id=e.subject and p.uid=e.actor)))
 and section in ('overview','activity','business')
 union all select uid,at,'o'||id,'submitted',case when sensitive then order_no else '' end,null,null from purchases
 where section in ('overview','activity','business')
 union all select s.uid,s.started,'s'||md5(s.sid::text||s.uid::text),'history','',s.device,null from public.usage_sessions s
 join members m on s.uid=m.id and (s.owner_id is null or s.owner_id=m.account_id) where s.started>=lo and s.started<hi and section='devices'
 union all select i.uid,i.at,'i'||i.id,i.action,p.model,s.device,md5(i.session_key::text||i.uid::text)
 from signals i join public.products p on p.id=i.product left join public.usage_sessions s on s.sid=i.session_key and s.uid=i.uid
 where section='activity'
 ), filtered as not materialized (
 select * from feed where (module_name='' or kind=module_name)
 and position(lower(keyword) in lower(coalesce(subject,'')))>0
 and position(lower(client) in lower(coalesce(device,'')))>0
 ), daily as (
 select (at at time zone 'Asia/Tashkent')::date as d,kind,count(*) n from filtered
 where section='overview' group by 1,2
 ), page as (
 select * from filtered where after_at is null or (at,k)<(after_at,after_key) order by at desc,k desc limit take+1
 ), order_lines as (
 select distinct oi.product_id product,o.at,o.uid,o.id from purchases o join public.order_items oi on oi.order_id=o.id
 where sensitive and section='interest'
 ), first_view as (
 select product,uid,min(at) first_at from signals where action='view' group by 1,2
 ), products as (
 select p.model subject,p.category, max(t.at) at,'p'||p.id k,count(*) filter(where action='view') views,
 count(*) filter(where action='lookup') lookups,count(*) filter(where action='favorite') favorites,
 count(*) filter(where action='cart') carts,count(*) filter(where action='ordered') ordered
 from (select product,at,action from signals union all
 select product,at,'ordered' from order_lines) t
 join public.products p on p.id=t.product where section='interest' and position(lower(keyword) in lower(p.model))>0
 group by p.model,p.category,p.id
 ), product_page as (
 select * from products where after_at is null or (at,k)<(after_at,after_key) order by at desc,k desc limit take+1
 )
 select jsonb_build_object('sensitive',sensitive,'rows',case when section='interest' then
 (select jsonb_agg(t order by at desc,k desc) from product_page t) else
 (select jsonb_agg(t order by at desc,k desc) from page t) end,
 'conversion',case when section='interest' then (
 select jsonb_build_object('viewed',count(*),'converted',count(*) filter(where last_at>=first_at))
 from first_view left join (select product,uid,max(at) last_at from order_lines group by 1,2) o using(product,uid)) end,
 'stats',case when section='overview' then jsonb_build_object(
 'days',(select jsonb_object_agg(d,n) from (select d,sum(n) n from daily group by d)t),
 'modules',(select jsonb_object_agg(kind,n) from (select kind,sum(n) n from daily group by kind)t),
 'sessions',(select count(*) from public.usage_sessions s join members m on m.id=s.uid and (s.owner_id is null or s.owner_id=m.account_id) where started>=lo and started<hi),
 'models',(select count(distinct product) from signals where action='view'),
 'ordered',(select count(*) from purchases)) end) into result;
 return result;
end $$;
revoke all on function public.usage_signal(text,uuid[]),public.usage_analysis(uuid,date,date,text,text,text,text,timestamptz,text,integer,boolean) from public,anon;
grant execute on function public.usage_signal(text,uuid[]),public.usage_analysis(uuid,date,date,text,text,text,text,timestamptz,text,integer,boolean) to authenticated;
