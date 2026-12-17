-- Only the delivery worker can read subscription credentials.
create table public.push_devices (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.users(id) on delete cascade,
 session_id uuid not null, endpoint text unique not null check(length(endpoint) between 24 and 1800),
 p256dh text not null, auth_key text not null, lang text not null,
 updated_at timestamptz not null default now()
);
create index push_devices_user on public.push_devices(user_id);
create table public.push_jobs (
 id uuid primary key default gen_random_uuid(),
 device uuid not null references public.push_devices on delete cascade,
 event_id uuid not null, kind text not null, link text not null,
 due timestamptz not null default now(), created_at timestamptz not null default now(),
 attempts int not null default 0, unique(device,kind,event_id)
);
create index push_due on public.push_jobs(due);
alter table public.push_devices enable row level security;
alter table public.push_jobs enable row level security;
revoke all on public.push_devices,public.push_jobs from public,anon,authenticated;
grant select,update,delete on public.push_devices,public.push_jobs to service_role;

create function public.push_register(url text, dh text, secret text, language_code text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); sid uuid:=(auth.jwt()->>'session_id')::uuid;
begin
 if actor is null or sid is null or public.current_user_role() is null
 or not exists(select from auth.sessions where id=sid and user_id=actor)
 or url !~ '^https://[a-z0-9.-]+/' or dh !~ '^[A-Za-z0-9_-]{87}$' or secret !~ '^[A-Za-z0-9_-]{22}$'
 or language_code not in ('zh','ru','uz','en') then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,1));
 if (select count(*) from public.push_devices where user_id=actor and endpoint<>url)>=12 then
   raise exception 'Device limit reached';
 end if;
 insert into public.push_devices(user_id,session_id,endpoint,p256dh,auth_key,lang)
 values(actor,sid,url,dh,secret,language_code)
 on conflict(endpoint) do update set session_id=sid,lang=language_code,updated_at=now()
 where push_devices.user_id=actor and push_devices.auth_key=secret and push_devices.p256dh=dh;
 if not found then raise insufficient_privilege; end if;
end $$;
create function public.push_unregister(url text) returns void language sql security definer set search_path='' as $$
 delete from public.push_devices where user_id=auth.uid() and endpoint=url
$$;
revoke all on function public.push_register(text,text,text,text),public.push_unregister(text) from public,anon;
grant execute on function public.push_register(text,text,text,text),public.push_unregister(text) to authenticated;

-- Reuse notification recipients, including stock access and parent review checks.
create function public.push_notification() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind in ('stock_receipt','order_status') and new.link is not null then
 insert into public.push_jobs(device,event_id,kind,link)
 select d.id,new.id,new.kind,new.link from public.push_devices d where d.user_id=new.user_id;
 end if;
 return new;
end $$;
create trigger push_notification after insert on public.notifications for each row execute function public.push_notification();

-- Use the review state itself, independent of translated notification titles.
create function public.push_review() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and old.parent_review is not distinct from new.parent_review then return new; end if;
 insert into public.push_jobs(device,event_id,kind,link)
 select d.id,new.id,case when u.role='admin' then 'staff_review'
 when new.parent_review='pending' then 'review' else new.parent_review end,'/orders/'||new.id
 from public.push_devices d join public.users u on u.id=d.user_id join public.accounts a on a.id=u.account_id
 where not u.staff_disabled and (
  (new.status='pending' and new.parent_review in ('not_required','approved') and u.role='admin' and u.id<>new.created_by)
  or (new.parent_review='pending' and u.role='customer' and a.id=new.account_id and a.user_id=u.id)
  or (new.parent_review in ('approved','rejected') and u.id=new.created_by and a.id=new.sub_account_id and a.user_id=u.id)
 ) on conflict do nothing;
 return new;
end $$;
revoke all on function public.push_review() from public,anon,authenticated;
create trigger push_review after insert or update of parent_review on public.orders for each row execute function public.push_review();

-- The support queue is shared. Supervision does not imply an unread message.
create function public.push_im() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.push_jobs(device,event_id,kind,link)
 select d.id,new.id,'chat','/chat?room='||new.room
 from public.push_devices d join public.users u on u.id=d.user_id
 join public.accounts a on a.id=u.account_id
 where u.id<>new.sender and not u.staff_disabled and (
 (new.room like 's:%' and ((not new.staff and u.role='admin')
 or (new.staff and u.role in ('customer','fin_customer') and a.user_id=u.id and new.room='s:'||a.id)))
 or (new.room like 'f:%' and u.role='customer' and a.user_id=u.id and a.id::text in (split_part(new.room,':',2),split_part(new.room,':',3)))
 or (new.room like 'd:%' and u.role='admin' and u.id::text in (split_part(new.room,':',2),split_part(new.room,':',3))));
 return new;
end $$;
create trigger push_im after insert on public.im_messages for each row when (new.legacy is null) execute function public.push_im();

-- The old trigger referenced accounts.owner_id, which no longer exists.
create or replace function public.fn_order_status_notify() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.status is not distinct from new.status then return new; end if;
 insert into public.notifications(user_id,kind,title,body,link,payload)
 select distinct u.id,'order_status','Order #'||new.order_no,'Status: '||new.status,'/orders/'||new.id,
 jsonb_build_object('kind_key','order_status','order_id',new.id,'order_no',new.order_no,
 'from_status',old.status,'to_status',new.status,'status_key',new.status)
 from public.users u join public.accounts a on a.id=u.account_id
 where not u.staff_disabled and a.status='active' and not a.uzi_erp_archived and a.legacy_retired_at is null and (
 (u.role in ('customer','fin_customer') and a.user_id=u.id and
 (a.id=new.account_id or (a.id=new.sub_account_id and a.parent_id=new.account_id and u.id=new.created_by and new.parent_review<>'rejected')))
 or (u.role='admin' and new.parent_review in ('approved','not_required') and exists(
 select from public.chat_conversations c join public.chat_conversation_members m on m.conversation_id=c.id
 where c.subject_order_id=new.id and m.user_id=u.id and m.left_at is null)));
 return new;
end $$;

create function public.push_claim() returns table(job uuid,device_id uuid,endpoint text,p256dh text,auth_key text,lang text,kind text,link text)
language sql security definer set search_path='' as $$
 with batch as (
 select j.id from public.push_jobs j where j.due<=now() and j.attempts<6 and j.created_at>now()-interval '12 hours'
 order by j.due limit 40 for update skip locked
 ), leased as (
 update public.push_jobs j set attempts=attempts+1,due=now()+interval '60 seconds' * (1<<attempts)
 from batch b where j.id=b.id returning j.*
 )
 select l.id,d.id,d.endpoint,d.p256dh,d.auth_key,d.lang,l.kind,l.link
 from leased l join public.push_devices d on d.id=l.device
 join auth.sessions s on s.id=d.session_id and s.user_id=d.user_id
 join public.users u on u.id=d.user_id join public.accounts a on a.id=u.account_id
 where not u.staff_disabled and a.status='active' and not a.uzi_erp_archived and a.legacy_retired_at is null
 and (u.role='admin' or (u.role in ('customer','fin_customer') and a.user_id=u.id))
 and (case when l.kind='chat' then exists(
 select from public.im_messages m where m.id=l.event_id and not m.removed and not exists(
 select from public.im_progress p where p.reader=u.id and p.room=m.room and p.seen>=m.seq))
 when l.kind in ('review','staff_review','approved','rejected') then exists(
 select from public.orders o where o.id=l.event_id and (
 (l.kind='staff_review' and u.role='admin' and o.status='pending' and o.parent_review in ('not_required','approved'))
 or (l.kind='review' and o.parent_review='pending' and o.account_id=a.id and u.role='customer')
 or (l.kind in ('approved','rejected') and o.parent_review=l.kind and o.created_by=u.id and o.sub_account_id=a.id)))
 else exists(select from public.notifications n where n.id=l.event_id and n.user_id=u.id and n.read_at is null) end)
$$;
revoke all on function public.push_claim(),public.push_im(),public.push_notification() from public,anon,authenticated;
grant execute on function public.push_claim() to service_role;

-- Scheduler (Supabase). The dispatcher key never appears in cron commands.
create extension if not exists pg_net;
create extension if not exists pg_cron;
create function public.push_dispatch() returns void language plpgsql security definer set search_path='' as $$
declare address text; token text;
begin
 if not exists(select from public.push_jobs where due<=now() and attempts<6 and created_at>now()-interval '12 hours') then return; end if;
 select decrypted_secret into address from vault.decrypted_secrets where name='push_worker_url';
 select decrypted_secret into token from vault.decrypted_secrets where name='push_worker_token';
 if address is null or token is null then return; end if;
 perform net.http_post(url:=address,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token),
 body:='{}'::jsonb,timeout_milliseconds:=45000);
end $$;
revoke all on function public.push_dispatch() from public,anon,authenticated;
select cron.schedule('web-push-send','10 seconds','select public.push_dispatch()');
select cron.schedule('web-push-clean','17 * * * *',$job$
 delete from public.push_jobs where created_at<now()-interval '12 hours' or attempts>=6;
 delete from public.push_devices d where not exists(select from auth.sessions s where s.id=d.session_id and s.user_id=d.user_id);
$job$);
