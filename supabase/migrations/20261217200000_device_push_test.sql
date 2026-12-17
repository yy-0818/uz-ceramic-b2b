alter table public.push_devices add column last_test timestamptz;

-- A delayed check must go through the same queue as business events.
create function public.push_test(url text) returns boolean
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 update public.push_devices set last_test=now()
 where endpoint=url and user_id=auth.uid() and session_id=(auth.jwt()->>'session_id')::uuid
 and (last_test is null or last_test<now()-interval '1 minute')
 returning id into target;
 if target is null then return false; end if;
 insert into public.push_jobs(device,event_id,kind,link,due)
 values(target,gen_random_uuid(),'device_test','/notifications',now()+interval '20 seconds');
 return true;
end $$;
revoke all on function public.push_test(text) from public,anon;
grant execute on function public.push_test(text) to authenticated;

create or replace function public.push_claim() returns table(job uuid,device_id uuid,endpoint text,p256dh text,auth_key text,lang text,kind text,link text)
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
 and (case when l.kind='device_test' then l.created_at>now()-interval '5 minutes' when l.kind='chat' then exists(
 select from public.im_messages m where m.id=l.event_id and not m.removed and not exists(
 select from public.im_progress p where p.reader=u.id and p.room=m.room and p.seen>=m.seq))
 when l.kind in ('review','staff_review','approved','rejected') then exists(
 select from public.orders o where o.id=l.event_id and (
 (l.kind='staff_review' and u.role='admin' and o.status='pending' and o.parent_review in ('not_required','approved'))
 or (l.kind='review' and o.parent_review='pending' and o.account_id=a.id and u.role='customer')
 or (l.kind in ('approved','rejected') and o.parent_review=l.kind and o.created_by=u.id and o.sub_account_id=a.id)))
 else exists(select from public.notifications n where n.id=l.event_id and n.user_id=u.id and n.read_at is null) end)
$$;
