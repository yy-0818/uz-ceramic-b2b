-- Keep the attachment path tied to sender and message; .voice distinguishes recordings.
update storage.buckets set allowed_mime_types = allowed_mime_types || array['audio/webm','audio/mp4','audio/ogg']
where id='im-images';

create or replace function public.im_send(target text,nonce uuid,content text,card uuid default null,picture text default null,quoted uuid default null)
returns bigint language plpgsql security definer set search_path='' as $$
declare result bigint;
begin
 if not exists(select from public.im_directory(target) where category<>'archive') then raise insufficient_privilege; end if;
 if card is not null and not exists(select from public.orders o where o.id=card
   and (target='s:'||o.account_id or target='s:'||o.sub_account_id or target='f:'||o.account_id||':'||o.sub_account_id)
   and (target like 'f:%' or o.parent_review in ('not_required','approved'))
   and (public.is_chat_staff() or public.current_account_id() in(o.account_id,o.sub_account_id)))
 then raise insufficient_privilege; end if;
 if picture is not null and picture not in (auth.uid()||'/'||nonce,auth.uid()||'/'||nonce||'.voice') then raise insufficient_privilege; end if;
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

create or replace function public.im_inbox(target text default null)
returns table(room text,category text,title text,company text,supervised boolean,preview text,stamp timestamptz,
 latest bigint,unread bigint,waiting boolean,seen bigint,received bigint,aliases uuid[],edits bigint)
language sql stable security definer set search_path='' as $$
 with customers as (
   select distinct on (item->>'id') item->>'id' id, item->>'category' category, nullif(trim(item->>'customer_name'),'') label
   from public.account_directory_cache cache
   cross join lateral jsonb_array_elements(case when cache.source='erp' then cache.payload else '[]' end) item
   where cache.source='erp' and public.is_chat_staff()
 )
 select d.room,d.category,
 case when a.id is null then d.title else coalesce(c.label,nullif(trim(a.uzi_erp_category_key),''),
   case when a.account_name !~* '^ERP (category|customer) ' then a.account_name end,
   nullif(trim(contact.full_name),''),'#'||right(a.id::text,8)) end,
 case when p.id is null then d.company else coalesce(nullif(trim(p.uzi_erp_category_key),''),
   case when p.account_name !~* '^ERP category ' then p.account_name end) end,
 d.supervised,case when last.removed then '' when right(last.image,6)='.voice' then '🎙️' when last.image is not null then '📷' when last.order_id is not null then '📦 '||last.body else last.body end,
 last.created_at,coalesce(last.seq,0),case when d.category='audit' then 0 else (
 select count(*) from public.im_messages m where m.room=d.room and m.seq>coalesce(mine.seen,0)
 and not m.removed and m.sender<>auth.uid() and not (d.category='support' and m.staff and public.is_chat_staff())
 and not exists(select from public.im_prior_reads r where r.message=m.id and r.reader=auth.uid())
 ) end,coalesce(d.category='support' and public.is_chat_staff() and not last.staff,false),
 coalesce(peer.seen,0),coalesce(peer.received,0),array(select l.conversation from public.im_legacy l where l.room=d.room),coalesce((select e.edits from public.im_events e where e.room=d.room),0)
 from public.im_directory(target) d
 left join public.accounts a on public.is_chat_staff() and d.category='support' and d.room='s:'||a.id
 left join public.accounts p on p.id=a.parent_id
 left join public.users contact on contact.id=a.user_id
 left join customers c on c.id=a.uzi_erp_customer_id::text and c.category=p.uzi_erp_category_key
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
