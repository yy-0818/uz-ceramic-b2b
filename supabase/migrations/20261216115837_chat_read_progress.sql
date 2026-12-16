-- The cursor is the message creation time. Receipt read_at remains wall-clock time.
-- Serialize concurrent devices and use the same tie-break as the message timeline.
create or replace function public.rpc_chat_mark_read(p_conversation uuid, p_message_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
declare
  uid_ uuid := auth.uid();
  cursor_ public.chat_conversation_members%rowtype;
  target_at timestamptz;
  previous_at timestamptz;
begin
  if uid_ is null or public.current_user_role() is null or public.staff_catalog_only() then
    raise insufficient_privilege using message = 'Chat access required';
  end if;
  select * into cursor_ from public.chat_conversation_members
    where conversation_id=p_conversation and user_id=uid_ and left_at is null for update;
  if not found then raise insufficient_privilege using message='Active membership required'; end if;

  select created_at into target_at from public.chat_messages
    where id=p_message_id and conversation_id=p_conversation and deleted_at is null;
  if not found then raise exception 'Message unavailable in this conversation'; end if;

  select created_at into previous_at from public.chat_messages
    where id=cursor_.last_read_message_id and conversation_id=p_conversation;
  if (previous_at is not null and (target_at,p_message_id) > (previous_at,cursor_.last_read_message_id))
     or (previous_at is null and (cursor_.last_read_at is null or target_at >= cursor_.last_read_at)) then
    update public.chat_conversation_members
       set last_read_message_id=p_message_id, last_read_at=target_at
     where id=cursor_.id;
  end if;

  insert into public.chat_message_recipients(message_id,user_id,read_at)
  values(p_message_id,uid_,clock_timestamp()) on conflict(message_id,user_id) do nothing;

  update public.notifications n set read_at=clock_timestamp()
    from public.chat_messages m
    where n.user_id=uid_ and n.kind='chat_message' and n.read_at is null
      and n.payload->>'conversation_id'=p_conversation::text
      and n.payload->>'message_id'=m.id::text and m.conversation_id=p_conversation
      and (m.created_at,m.id) <= (target_at,p_message_id);
end;
$function$;

create or replace function public.rpc_chat_unread_counts(p_conversation_ids uuid[])
returns table(conversation_id uuid, unread_count bigint)
language plpgsql stable security definer set search_path = '' as $function$
declare
  uid_ uuid := auth.uid();
begin
  if uid_ is null or public.current_user_role() is null or public.staff_catalog_only() then
    raise insufficient_privilege using message='Chat access required';
  end if;
  return query
    select cm.conversation_id,count(m.id)
    from public.chat_conversation_members cm
    left join public.chat_messages ref on ref.id=cm.last_read_message_id and ref.conversation_id=cm.conversation_id
    left join public.chat_messages m on m.conversation_id=cm.conversation_id
      and m.sender_id<>uid_ and m.deleted_at is null and m.created_at>cm.joined_at
      and case when ref.id is not null then (m.created_at,m.id)>(ref.created_at,ref.id)
               else m.created_at>coalesce(cm.last_read_at,cm.joined_at) end
    where cm.user_id=uid_ and cm.left_at is null and cm.conversation_id=any(p_conversation_ids)
    group by cm.conversation_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_chat_admin_list_conversations(p_status character varying DEFAULT NULL::character varying, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, account_id uuid, subject_order_id uuid, assigned_to uuid, status character varying, last_message_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone, account_name text, company_name text, order_no text, assigned_name text, last_message_body text, last_message_sender uuid, last_message_at_actual timestamp with time zone, unread_for_me bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
begin
  if not public.is_chat_staff() then
    raise exception 'staff only';
  end if;

  return query
    with convs as (
      select
        cc.id, cc.account_id, cc.subject_order_id, cc.assigned_to, cc.status,
        cc.last_message_at, cc.created_at, cc.updated_at
      from public.chat_conversations cc
      where (p_status is null or cc.status = p_status)
      order by cc.last_message_at desc nulls last
      limit p_limit offset p_offset
    ), last_msg as (
      select distinct on (lm_inner.conversation_id)
        lm_inner.conversation_id,
        lm_inner.body,
        lm_inner.sender_id,
        lm_inner.created_at as lm_at
      from public.chat_messages lm_inner
      where lm_inner.conversation_id in (select convs.id from convs)
        and lm_inner.deleted_at is null
      order by lm_inner.conversation_id, lm_inner.created_at desc, lm_inner.id desc
    ), counts as (
      select * from public.rpc_chat_unread_counts(array(select convs.id from convs))
    )
    select
      convs.id, convs.account_id, convs.subject_order_id, convs.assigned_to, convs.status,
      convs.last_message_at, convs.created_at, convs.updated_at,
      a.account_name::text, a.company_name::text,
      o.order_no::text,
      u.full_name::text,
      lm.body::text, lm.sender_id, lm.lm_at,
      -- Unjoined staff still see incoming requests in their queue.
      coalesce(counts.unread_count, (
        select count(*) from public.chat_messages m
        where m.conversation_id=convs.id and m.sender_id<>v_uid and m.deleted_at is null
      ))
    from convs
    left join public.accounts       a  on a.id = convs.account_id
    left join public.orders         o  on o.id = convs.subject_order_id
    left join public.users          u  on u.id = convs.assigned_to
    left join last_msg              lm on lm.conversation_id = convs.id
    left join counts on counts.conversation_id = convs.id
    order by convs.last_message_at desc nulls last, convs.id;
end;
$function$;

-- Repair only positions evidenced by an existing cursor or a recorded read receipt.
with latest as (
  select cm.id, msg.id as message_id, msg.created_at
  from public.chat_conversation_members cm
  cross join lateral (
    select m.id,m.created_at from public.chat_messages m
    where m.conversation_id=cm.conversation_id and
      (m.id=cm.last_read_message_id or exists (
        select 1 from public.chat_message_recipients r
        where r.message_id=m.id and r.user_id=cm.user_id and r.read_at>=cm.joined_at
      ))
    order by m.created_at desc,m.id desc limit 1
  ) msg
  where cm.left_at is null
)
update public.chat_conversation_members cm
  set last_read_message_id=l.message_id,last_read_at=l.created_at
  from latest l where cm.id=l.id and
  (cm.last_read_message_id,cm.last_read_at) is distinct from (l.message_id,l.created_at);

update public.notifications n set read_at=clock_timestamp()
from public.chat_conversation_members cm
join public.chat_messages ref on ref.id=cm.last_read_message_id and ref.conversation_id=cm.conversation_id
join public.chat_messages m on m.conversation_id=cm.conversation_id and (m.created_at,m.id)<=(ref.created_at,ref.id)
where n.kind='chat_message' and n.read_at is null and n.user_id=cm.user_id and cm.left_at is null
  and n.payload->>'conversation_id'=cm.conversation_id::text and n.payload->>'message_id'=m.id::text;
