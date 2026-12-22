-- Serialize identical purchases within the customer, after caller authorization and replay checks.
create function public.purchase_lines(lines jsonb) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_agg(to_jsonb(s) order by product,grade,shade) from (
 select x->>'product_id' product,coalesce(x->>'stock_level','1') grade,coalesce(x->>'color_code','') shade,sum((x->>'boxes')::bigint) qty
 from jsonb_array_elements(lines) x group by 1,2,3) s
$$;
create index if not exists recent_order_requests on public.order_requests(created_at desc);
do $$
declare s text:=pg_get_functiondef('public.submit_customer_order(uuid,uuid,uuid,jsonb,text,jsonb,jsonb,uuid,text,jsonb)'::regprocedure);
begin
 if strpos(s,'result := public.create_live_customer_order')=0 then raise exception 'checkout changed'; end if;
 execute replace(s,'result := public.create_live_customer_order',$body$
 if exists(select from public.users where id=p_caller and account_id=p_account and role='customer' and not staff_disabled) then
   perform pg_advisory_xact_lock(hashtextextended('checkout:'||p_account::text,0));
   select r.* into prior from public.order_requests r join public.orders o on o.id=r.order_id
   where r.created_at>=statement_timestamp()-interval '5 minutes' and r.caller<>p_caller
    and o.account_id=p_account and o.sub_account_id is not distinct from p_sub and o.status<>'cancelled'
    and public.purchase_lines(r.payload->2)=public.purchase_lines(p_items)
   order by r.created_at desc,r.order_id limit 1;
   if found and (p_snapshot->>'duplicateOf') is distinct from prior.order_id::text then
     raise exception 'DUPLICATE_ORDER:%:%',prior.order_id,(select order_no from public.orders where id=prior.order_id);
   end if;
 end if;
 p_snapshot:=p_snapshot-'duplicateOf';
 result := public.create_live_customer_order$body$);
end $$;

create table public.member_activity(
 uid uuid primary key references public.users on delete cascade, seen timestamptz,
 editing uuid references public.orders on delete set null, edit_seen timestamptz,
 label text, muted text[] not null default '{}'
);
create table public.member_events(
 id bigint generated always as identity primary key, at timestamptz default now(),
 actor uuid, label text, account uuid, subject uuid, event text, details jsonb
);
alter table public.member_activity enable row level security;
alter table public.member_events enable row level security;
revoke all on public.member_activity,public.member_events from public,anon,authenticated;
create index member_events_account on public.member_events(account,at desc);
create function public.member_control(op text, target uuid default null, member uuid default null, settings jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); aid uuid:=public.current_account_id(); a public.accounts; alias_name text; replacement uuid;
begin
 if me is null then raise insufficient_privilege; end if;
 if op in ('list','disable','enable','audit') then
   if public.is_admin() is not true or staff_access.permits(array['accounts']) is not true then raise insufficient_privilege; end if;
   select * into strict a from public.accounts where id=target and parent_id is null and not uzi_erp_archived and legacy_retired_at is null for update;
   if op='audit' then return (select coalesce(jsonb_agg(t),'[]') from (select at,label,event,subject,actor,details from public.member_events where account=target order by id desc limit 50)t); end if;
   if op='list' then return (select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'name',coalesce(m.label,u.full_name),'email',h.email,
    'disabled',u.staff_disabled,'online',not u.staff_disabled and m.seen>now()-interval '100 seconds','seen',m.seen) order by u.id),'[]')
    from public.users u join auth.users h on h.id=u.id left join public.member_activity m on m.uid=u.id
    where u.account_id=target and u.role='customer' and (not u.staff_disabled or exists(select from public.member_events e where e.subject=u.id and e.event='disable' and e.account=target and e.id=(select max(z.id) from public.member_events z where z.subject=u.id and z.event in ('enable','disable','reset'))))); end if;
   perform from public.users where id=member and account_id=target and role='customer' and staff_disabled=(op='enable') for update;
   if not found then raise exception 'MEMBER_CHANGED';end if;
   if op='enable' and (select event from public.member_events where subject=member and account=target and event in ('enable','disable','reset') order by id desc limit 1) is distinct from 'disable' then raise insufficient_privilege; end if;
   update public.users set staff_disabled=op='disable',is_main=false where id=member;
   update auth.users set banned_until=case when op='disable' then now()+interval '100 years' end where id=member;
   delete from auth.sessions where user_id=member;
   delete from public.push_devices where user_id=member;
   update public.member_activity set seen=null,editing=null where uid=member;
   if a.user_id=member or a.user_id is null then
    select id into replacement from public.users where account_id=target and role='customer' and not staff_disabled order by id limit 1;
    perform set_config('tileport.disabling','yes',true);
    update public.accounts set user_id=replacement,login_email=(select email from auth.users where id=replacement) where id=target;
    perform set_config('tileport.disabling','no',true);
    update public.users set is_main=true where id=replacement;
   end if;
   insert into public.member_events(actor,label,account,subject,event) select me,full_name,target,member,op from public.users where id=me;
   return 'true';
 end if;
 if public.current_user_role() is distinct from 'customer' or not exists(select from public.accounts where id=aid and parent_id is null and status='active' and not uzi_erp_archived and legacy_retired_at is null) then raise insufficient_privilege; end if;
 if op='version' then
   return (select to_jsonb(coalesce(max(id),0)::text) from public.member_events where account=aid and (target is null or subject=target)
    and event not in ('save','permission','enable','disable','password','reset'));
 end if;
 if op='save' then
   alias_name:=nullif(trim(settings->>'name'),'');
   if alias_name is null or length(alias_name)>50 then raise exception 'INVALID_NAME'; end if;
   insert into public.member_activity(uid,label,muted) values(me,alias_name,array(select jsonb_array_elements_text(settings->'muted')))
    on conflict(uid) do update set label=excluded.label,muted=excluded.muted;
   insert into public.member_events(actor,label,account,subject,event,details) values(me,alias_name,aid,me,op,settings);
 elsif op='seen' then
   insert into public.member_activity(uid,seen) values(me,now()) on conflict(uid) do update set seen=now();
 elsif op in ('edit','view','leave') then
   if not exists(select from public.orders where id=target and account_id=aid) then raise insufficient_privilege; end if;
   if op='edit' then
    insert into public.member_activity(uid,editing,edit_seen) values(me,target,now()) on conflict(uid) do update set editing=target,edit_seen=now();
   elsif op='leave' then update public.member_activity set editing=null where uid=me and editing=target; end if;
   return (select coalesce(jsonb_agg(coalesce(m.label,'#'||left(u.id::text,8))),'[]') from public.member_activity m join public.users u on u.id=m.uid
     where m.editing=target and m.uid<>me and u.account_id=aid and not u.staff_disabled and m.edit_seen>now()-interval '40 seconds');
 elsif op<>'get' then raise insufficient_privilege;end if;
 return coalesce((select jsonb_build_object('name',label,'muted',muted) from public.member_activity where uid=me),'{}');
end $$;
revoke all on function public.member_control(text,uuid,uuid,jsonb) from public,anon;
grant execute on function public.member_control(text,uuid,uuid,jsonb) to authenticated;

create function public.member_push_filter() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.push_devices d join public.member_activity m on m.uid=d.user_id where d.id=new.device and new.kind=any(m.muted)) then return null;end if;
 return new;
end $$;
create trigger member_push_filter before insert on public.push_jobs for each row execute function public.member_push_filter();

create function public.checked_permissions(targets uuid[], permission text, enabled boolean) returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 perform from public.accounts where id=any(targets) and parent_id=public.current_account_id() order by id for update;
 select count(*) into n from jsonb_array_elements(public.customer_children()) c where (c->>'id')::uuid=any(targets) and (c->>permission)::boolean=not enabled;
 if n<>cardinality(targets) then raise exception 'PERMISSION_CHANGED'; end if;
 n:=public.set_child_permissions(targets,permission,enabled);
 if n<>cardinality(targets) then raise exception 'PERMISSION_CHANGED'; end if;
 insert into public.member_events(actor,label,account,subject,event,details)
 select auth.uid(),(select label from public.member_activity where uid=auth.uid()),public.current_account_id(),x,'permission',jsonb_build_object(permission,enabled) from unnest(targets)x;
 return n;
end $$;
revoke all on function public.checked_permissions(uuid[],text,boolean) from public,anon;
grant execute on function public.checked_permissions(uuid[],text,boolean) to authenticated;

create function public.member_audit() returns trigger language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); aid uuid; obj uuid; what text; meta jsonb:='{}';
begin
 if tg_table_name='order_changes' then
   who:=new.actor;obj:=new.order_id;what:=new.request->>'action';meta:=jsonb_build_object('revision',new.request->'revision','outcome',new.outcome);
   select account_id into aid from public.orders where id=obj;
 elsif tg_table_name='orders' then
   aid:=new.account_id;obj:=new.id;
   if tg_op='INSERT' then who:=new.created_by;what:='submitted';
   elsif old.parent_review is distinct from new.parent_review then what:=new.parent_review;
   elsif old.status is distinct from new.status then what:=new.status;
   else return new;end if;
   meta:=jsonb_build_object('number',new.order_no);
 elsif tg_table_name='accounts' then
   if new.user_id is null and new.parent_id is null and current_setting('tileport.disabling',true) is distinct from 'yes' then
     insert into public.member_events(actor,account,subject,event) select who,new.id,u.id,'reset' from public.users u where u.account_id=new.id and u.staff_disabled and u.role='customer';
   end if;
   return new;
 end if;
 insert into public.member_events(actor,label,account,subject,event,details) values(who,
  coalesce((select label from public.member_activity where uid=who),'#'||left(who::text,8)),aid,obj,coalesce(what,'update'),meta);
 return new;
end $$;
create trigger audit_member_order after insert or update of status,parent_review on public.orders for each row execute function public.member_audit();
create trigger audit_member_change after insert or update of outcome on public.order_changes for each row execute function public.member_audit();
create trigger audit_member_reset after update of user_id on public.accounts for each row execute function public.member_audit();

do $$
declare s text:=pg_get_functiondef('public.order_edit_history(uuid)'::regprocedure);
begin
 if strpos(s,'then a.account_name end')=0 then raise exception 'history changed'; end if;
 execute replace(s,'then a.account_name end',$sql$then concat_ws(' · ',a.account_name,
 case when a.parent_id is null then coalesce((select m.label from public.member_events m where m.actor=u.id and m.subject=o.id and m.event=e.action and m.at>=e.at order by m.at limit 1),
 (select label from public.member_activity where uid=u.id),'#'||left(u.id::text,8)) end) end$sql$);
end $$;
create function public.member_password_changed(operator uuid,member uuid,target uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.role() is distinct from 'service_role' or not exists(select from public.users where id=member and account_id=target and role in ('customer','fin_customer')) then raise insufficient_privilege;end if;
 delete from auth.sessions where user_id=member;
 delete from public.push_devices where user_id=member;
 update public.member_activity set seen=null,editing=null where uid=member;
 insert into public.member_events(actor,label,account,subject,event) select operator,full_name,target,member,'password' from public.users where id=operator;
end $$;
revoke all on function public.member_password_changed(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.member_password_changed(uuid,uuid,uuid) to service_role;
