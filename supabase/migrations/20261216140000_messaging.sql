-- Fixed room keys. The directory is also the authorization boundary. No join/claim step.
create table public.im_events (
  room text primary key, revision bigint not null default 1, edits bigint not null default 0
);
create table public.im_messages (
  seq bigint generated always as identity primary key,
  room text not null, id uuid not null unique default gen_random_uuid(),
  sender uuid not null, author text not null, staff boolean not null,
  body text not null, created_at timestamptz not null default clock_timestamp(),
  order_id uuid, image text, legacy uuid, reply uuid, removed boolean not null default false
);
create index im_timeline on public.im_messages(room,seq desc);
create table public.im_progress (
  room text, reader uuid, seen bigint not null default 0, received bigint not null default 0,
  primary key(room,reader)
);
create table public.im_legacy (
  conversation uuid primary key, room text not null, participants uuid[]
);
create table public.im_reactions (
  message uuid references public.im_messages(id), actor uuid, emoji text not null, primary key(message,actor)
);
alter table public.im_events enable row level security;
alter table public.im_messages enable row level security;
alter table public.im_progress enable row level security;
alter table public.im_legacy enable row level security;
alter table public.im_reactions enable row level security;
revoke all on public.im_events,public.im_messages,public.im_progress,public.im_legacy,public.im_reactions from public,anon,authenticated;

-- Run in the migration transaction. Freeze legacy writes until the import and switch are atomic.
lock table public.chat_messages in share row exclusive mode;
-- Keep old tables, IDs, timestamps, receipts, replies and attachment references intact.
-- Never grant a child a parent's general history. Keep ambiguous staff groups private.
insert into public.im_legacy
select c.id,case when c.account_id <> '00000000-0000-0000-0000-000000000000' then
 's:'||case when o.sub_account_id is not null and exists(
   select from public.chat_conversation_members cm join public.users u on u.id=cm.user_id
   where cm.conversation_id=c.id and u.account_id=o.sub_account_id and u.role='customer'
 ) then o.sub_account_id else c.account_id end
 when cardinality(p.ids)=2 and p.total=2 then 'd:'||p.ids[1]||':'||p.ids[2]
 else 'a:'||c.id end, p.ids
from public.chat_conversations c
left join public.orders o on o.id=c.subject_order_id and o.account_id=c.account_id
cross join lateral (
 select array_agg(distinct user_id order by user_id) filter(where left_at is null) ids,count(distinct user_id) total
 from public.chat_conversation_members where conversation_id=c.id
) p;

insert into public.im_messages(room,id,sender,author,staff,body,created_at,order_id,legacy,reply)
select l.room,m.id,m.sender_id,coalesce(u.full_name,''),u.role='admin',
 case when m.message_kind='order_card' then '' else coalesce(m.body,'') end,m.created_at,
 coalesce(o.id,c.subject_order_id),c.id,m.reply_to_id
from public.chat_messages m join public.im_legacy l on l.conversation=m.conversation_id
join public.chat_conversations c on c.id=l.conversation
join public.users u on u.id=m.sender_id
left join public.chat_message_metadata meta on meta.message_id=m.id
left join public.orders o on o.id::text=meta.payload->>'order_id' and o.account_id=c.account_id
where m.deleted_at is null order by m.created_at,m.id;

do $$ begin
 if (select count(*) from public.im_messages)<>(select count(*) from public.chat_messages where deleted_at is null)
 or (select count(*) from public.im_legacy)<>(select count(*) from public.chat_conversations)
 then raise exception 'Incomplete chat migration'; end if;
end $$;

-- Keep individual old reads when multiple timelines merge, without skipping older unread messages.
create table public.im_prior_reads(message uuid,reader uuid,primary key(message,reader));
alter table public.im_prior_reads enable row level security;
revoke all on public.im_prior_reads from public,anon,authenticated;
insert into public.im_prior_reads
select distinct m.id,cm.user_id from public.im_messages m
join public.chat_conversation_members cm on cm.conversation_id=m.legacy
join public.chat_messages ref on ref.id=cm.last_read_message_id and ref.conversation_id=m.legacy
where (m.created_at,m.id)<=(ref.created_at,ref.id);

insert into public.im_reactions(message,actor,emoji)
select distinct on (m.id,u.id) m.id,u.id,r.item->>'emoji'
from public.im_messages m join public.chat_message_metadata meta on meta.message_id=m.id
cross join lateral jsonb_array_elements(case when jsonb_typeof(meta.payload->'reactions')='array' then meta.payload->'reactions' else '[]' end) r(item)
join public.users u on (r.item->'user_ids') ? u.id::text
where nullif(r.item->>'emoji','') is not null order by m.id,u.id,r.item->>'emoji';

create index im_legacy_room on public.im_legacy(room);
create index im_images_path on public.im_messages(image) where image is not null;
create function public.im_directory(filter_room text default null)
returns table(room text, category text, title text, company text, supervised boolean)
language sql stable security definer set search_path='' as $$
 with me as (
  select u.id,u.account_id aid,a.parent_id parent,u.role,public.is_chat_staff() staff
  from public.users u join public.accounts a on a.id=u.account_id
  where u.id=auth.uid() and public.current_user_role() in ('admin','customer','fin_customer')
  and not public.staff_catalog_only() and not u.staff_disabled and (public.is_chat_staff() or a.user_id=u.id)
  and a.status='active' and not a.uzi_erp_archived and a.legacy_retired_at is null
 ), contacts as (
  select a.id,a.parent_id,a.account_name::text label,p.account_name::text parent_name
  from public.accounts a left join public.accounts p on p.id=a.parent_id
  where a.status='active' and not a.uzi_erp_archived and a.legacy_retired_at is null
  and (a.parent_id is null or (p.status='active' and not p.uzi_erp_archived and p.legacy_retired_at is null))
  and exists(select from public.users u where u.account_id=a.id and u.id=a.user_id and u.role in ('customer','fin_customer') and not u.staff_disabled)
 ), rooms as (
  select 's:'||c.id k,case when not m.staff and m.aid<>c.id then 'audit' else 'support' end cat,
    case when m.staff or m.aid<>c.id then c.label else '' end label,c.parent_name company,c.parent_id is not null supervised
  from me m join contacts c on m.staff or m.aid=c.id or (m.role='customer' and m.parent is null and m.aid=c.parent_id)
  union all
  select 'f:'||p.id||':'||c.id,'family',case when m.aid=c.id then p.label else c.label end,null,false
  from contacts c join contacts p on p.id=c.parent_id join me m on m.role='customer' and m.aid in (c.id,p.id)
  union all
  select 'd:'||least(m.id,u.id)||':'||greatest(m.id,u.id),'dm',u.full_name,null,false
  from me m join public.users u on m.staff and u.role='admin' and u.id<>m.id and not u.staff_disabled
  join public.accounts a on a.id=u.account_id and a.legacy_retired_at is null
  union all
  select l.room,'archive',null,null,false from me m join public.im_legacy l on m.staff and m.id=any(l.participants) and l.room like 'a:%'
 )
 select * from rooms where filter_room is null or k=filter_room
$$;
create policy im_event_access on public.im_events for select to authenticated
using(exists(select from public.im_directory(room)));
grant select on public.im_events to authenticated;
alter publication supabase_realtime add table public.im_events;

create function public.im_inbox(target text default null)
returns table(room text,category text,title text,company text,supervised boolean,preview text,stamp timestamptz,
 latest bigint,unread bigint,waiting boolean,seen bigint,received bigint,aliases uuid[],edits bigint)
language sql stable security definer set search_path='' as $$
 select d.*,case when last.removed then '' when last.image is not null then '📷' when last.order_id is not null then '📦 '||last.body else last.body end,
 last.created_at,coalesce(last.seq,0),case when d.category='audit' then 0 else (
 select count(*) from public.im_messages m where m.room=d.room and m.seq>coalesce(mine.seen,0)
 and not m.removed and m.sender<>auth.uid() and not (d.category='support' and m.staff and public.is_chat_staff())
 and not exists(select from public.im_prior_reads r where r.message=m.id and r.reader=auth.uid())
 ) end,coalesce(d.category='support' and public.is_chat_staff() and not last.staff,false),
 coalesce(peer.seen,0),coalesce(peer.received,0),array(select l.conversation from public.im_legacy l where l.room=d.room),coalesce((select e.edits from public.im_events e where e.room=d.room),0)
 from public.im_directory(target) d
 left join lateral (select * from public.im_messages m where m.room=d.room order by seq desc limit 1) last on true
 left join public.im_progress mine on mine.room=d.room and mine.reader=auth.uid()
 left join lateral (
 select max(p.seen) seen,max(p.received) received from public.im_progress p join public.users u on u.id=p.reader
 where p.room=d.room and p.reader<>auth.uid() and
 case when d.category in ('support','audit') then
  case when public.is_chat_staff() then 's:'||u.account_id=d.room else u.role='admin' end
 else true end
 ) peer on true order by last.seq desc nulls last,d.title
$$;

create function public.im_page(target text,older bigint default null,newer bigint default null,needle text default '')
returns table(seq bigint,id uuid,sender uuid,author text,staff boolean,body text,created_at timestamptz,
 order_id uuid,order_no text,images text[],reply uuid,previously_read boolean,reactions jsonb,removed boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select from public.im_directory(target)) then raise insufficient_privilege; end if;
 return query select m.seq,m.id,m.sender,m.author,m.staff,case when m.removed then '' else m.body end,m.created_at,
 o.id,o.order_no::text,case when m.removed then '{}'::text[] when m.image is not null then array[m.image]
 else array(select a.storage_path::text from public.chat_message_attachments a where a.message_id=m.id) end,
 m.reply,exists(
 select from public.im_prior_reads prior join public.users u on u.id=prior.reader
 where prior.message=m.id and prior.reader<>m.sender and
 case when m.room like 's:%' then (case when m.staff then m.room='s:'||u.account_id else u.role='admin' end)
 else true end
 ),coalesce((select jsonb_object_agg(r.emoji,r.n) from (select x.emoji,count(*) n from public.im_reactions x where x.message=m.id group by x.emoji) r),'{}'),m.removed
 from public.im_messages m left join public.orders o on o.id=m.order_id and not m.removed and
 (case when public.is_chat_staff() then o.parent_review in ('not_required','approved') else public.current_account_id() in (o.account_id,o.sub_account_id) end)
 where m.room=target and (older is null or m.seq<older) and (newer is null or m.seq>newer)
 and (needle='' or (not m.removed and position(lower(needle) in lower(m.body||' '||coalesce(o.order_no,'')))>0))
 order by case when newer is not null then m.seq end asc,m.seq desc limit 60;
end $$;

create function public.im_signal(target text) returns void language sql security definer set search_path='' as $$
 insert into public.im_events(room) values(target) on conflict(room) do update set revision=public.im_events.revision+1
$$;
revoke all on function public.im_signal(text) from public,anon,authenticated;

create function public.im_send(target text,nonce uuid,content text,card uuid default null,picture text default null,quoted uuid default null)
returns bigint language plpgsql security definer set search_path='' as $$
declare result bigint;
begin
 if not exists(select from public.im_directory(target) where category<>'archive') then raise insufficient_privilege; end if;
 if card is not null and not exists(select from public.orders o where o.id=card
   and (target='s:'||o.account_id or target='s:'||o.sub_account_id or target='f:'||o.account_id||':'||o.sub_account_id)
   and (target like 'f:%' or o.parent_review in ('not_required','approved'))
   and (public.is_chat_staff() or public.current_account_id() in(o.account_id,o.sub_account_id)))
 then raise insufficient_privilege; end if;
 if picture is not null and picture<>auth.uid()||'/'||nonce then raise insufficient_privilege; end if;
 if quoted is not null and not exists(select from public.im_messages where room=target and id=quoted and not removed) then raise insufficient_privilege; end if;
 if length(content)>8000 or (nullif(trim(content),'') is null and card is null and picture is null) then raise exception 'Invalid message'; end if;
 perform pg_advisory_xact_lock(hashtextextended(target,0));
 insert into public.im_messages(room,id,sender,author,staff,body,order_id,image,reply)
 select target,nonce,u.id,coalesce(u.full_name,''),public.is_chat_staff(),content,card,picture,quoted from public.users u where u.id=auth.uid()
 on conflict(id) do nothing returning seq into result;
 if result is null then
 select seq into strict result from public.im_messages where room=target and sender=auth.uid() and id=nonce;
 else perform public.im_signal(target); end if;
 return result;
end $$;

create function public.im_ack(target text,position_ bigint,opened boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.im_directory(target)) or not exists(select from public.im_messages where seq=position_ and room=target)
 then raise insufficient_privilege; end if;
 insert into public.im_progress as p values(target,auth.uid(),case when opened then position_ else 0 end,position_)
 on conflict(room,reader) do update set seen=greatest(p.seen,excluded.seen),received=greatest(p.received,excluded.received)
 where p.seen<excluded.seen or p.received<excluded.received;
 if found then perform public.im_signal(target); end if;
 if opened then
 update public.notifications n set read_at=clock_timestamp() from public.im_messages m
 where m.room=target and m.seq<=position_ and m.legacy is not null and n.user_id=auth.uid()
 and n.kind='chat_message' and n.read_at is null and n.payload->>'message_id'=m.id::text;
 end if;
end $$;

create function public.im_change(target text,msg uuid,action text,value_ text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.im_directory(target) where category<>'archive') or
 not exists(select from public.im_messages where room=target and id=msg and not removed) then raise insufficient_privilege; end if;
 if action='react' and value_ in ('👍','❤️','😂','🎉','🙏') then
 insert into public.im_reactions values(msg,auth.uid(),value_) on conflict(message,actor) do update set emoji=excluded.emoji;
 elsif action='clear' then delete from public.im_reactions where message=msg and actor=auth.uid();
 elsif action='remove' or (action='edit' and length(trim(value_)) between 1 and 8000) then
 update public.im_messages set removed=action='remove',body=case when action='edit' then value_ else '' end
 where id=msg and sender=auth.uid() and room=target;
 if not found then raise insufficient_privilege; end if;
 else raise exception 'Invalid action'; end if;
 insert into public.im_events(room,edits) values(target,1) on conflict(room)
 do update set revision=public.im_events.revision+1,edits=public.im_events.edits+1;
end $$;
-- Only the explicitly granted endpoints are callable by signed-in users.
do $$
declare fn regprocedure;
begin
 for fn in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in ('im_directory','im_send','im_page','im_inbox','im_ack','im_change') loop
 execute format('revoke all on function %s from public,anon',fn);
 execute format('grant execute on function %s to authenticated',fn);
 end loop;
end $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('im-images','im-images',false,10485760,array['image/jpeg','image/png','image/webp','image/heic']);
create policy im_upload on storage.objects for insert to authenticated
with check(bucket_id='im-images' and split_part(name,'/',1)=auth.uid()::text);
create function public.im_image_allowed(path text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.im_messages m where m.image=path and not m.removed and exists(select from public.im_directory(m.room)))
$$;
revoke all on function public.im_image_allowed(text) from public,anon;
grant execute on function public.im_image_allowed(text) to authenticated;
create policy im_download on storage.objects for select to authenticated using(bucket_id='im-images' and public.im_image_allowed(name));

-- Old attachments retain their private paths. Check the exact legacy reference and mapped room.
create function public.im_legacy_download(path text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.im_messages m join public.chat_message_attachments a on a.message_id=m.id
 join public.chat_conversations c on c.id=m.legacy where a.storage_path=path and not m.removed
 and split_part(path,'/',1)=c.account_id::text and split_part(path,'/',2)=c.id::text
 and exists(select from public.im_directory(m.room)))
$$;
revoke all on function public.im_legacy_download(text) from public,anon;
grant execute on function public.im_legacy_download(text) to authenticated;
create policy im_old_download on storage.objects for select to authenticated
using(bucket_id='chat-attachments' and public.im_legacy_download(name));

-- Stale clients must reload rather than confirming a send into a retired timeline.
-- Existing order-status triggers may still post system events.
create function public.im_legacy_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare dest text;
begin
 if new.message_type='system' and tg_op='INSERT' and pg_trigger_depth()>1 then
 select room into dest from public.im_legacy where conversation=new.conversation_id and room like 's:%';
 if dest is not null then
 perform pg_advisory_xact_lock(hashtextextended(dest,0));
 insert into public.im_messages(room,id,sender,author,staff,body,created_at,legacy,order_id)
 select dest,new.id,new.sender_id,'ZP',true,new.body,new.created_at,c.id,c.subject_order_id
 from public.chat_conversations c where c.id=new.conversation_id;
 perform public.im_signal(dest);
 end if;
 return new;
 end if;
 raise exception 'Chat upgraded. Reload the application before sending.';
end $$;
revoke all on function public.im_legacy_guard() from public,anon,authenticated;
create trigger im_retire_legacy before insert or update of body,deleted_at on public.chat_messages
for each row execute function public.im_legacy_guard();
