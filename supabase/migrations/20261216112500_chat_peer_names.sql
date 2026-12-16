-- Resolve a single display name per chat without granting customers SELECT on staff profiles.
create schema if not exists chat_private;
revoke all on schema chat_private from public, anon;
grant usage on schema chat_private to authenticated;

create function chat_private.peer_names(p_ids uuid[])
returns table(conversation_id uuid, peer_name text)
language sql stable security definer set search_path = '' as $$
  select c.id, peer.display_name
  from public.chat_conversations c
  cross join lateral (
    select nullif(btrim(u.full_name), '') as display_name
    from public.chat_conversation_members m
    join public.users u on u.id = m.user_id
    left join lateral (
      select max(msg.created_at) as last_sent
      from public.chat_messages msg
      where msg.conversation_id = c.id and msg.sender_id = u.id
        and msg.deleted_at is null and msg.message_type = 'text'
    ) recent on true
    where m.conversation_id = c.id and m.left_at is null and m.member_type = 'staff'
      and u.id <> auth.uid() and u.role in ('admin','checker','finance','warehouse')
      and not u.staff_disabled and nullif(btrim(u.full_name), '') is not null
      and position('@' in u.full_name) = 0
      and (c.assigned_to = u.id or recent.last_sent is not null or public.is_chat_staff())
    order by (u.id = c.assigned_to) desc nulls last, recent.last_sent desc nulls last, u.id
    limit 1
  ) peer
  where auth.uid() is not null and c.id = any(p_ids)
    and public.is_chat_member_of(c.id)
    and (
      (public.current_user_role() in ('customer','fin_customer') and c.account_id = (select coalesce(a.parent_id,a.id) from public.accounts a where a.id = public.current_account_id()))
      or (public.is_chat_staff() and c.account_id = '00000000-0000-0000-0000-000000000000'::uuid)
    );
$$;
revoke all on function chat_private.peer_names(uuid[]) from public, anon;
grant execute on function chat_private.peer_names(uuid[]) to authenticated;

create function public.rpc_chat_peer_names(p_ids uuid[])
returns table(conversation_id uuid, peer_name text)
language sql stable security invoker set search_path = '' as $$
  select * from chat_private.peer_names(p_ids);
$$;
revoke all on function public.rpc_chat_peer_names(uuid[]) from public, anon;
grant execute on function public.rpc_chat_peer_names(uuid[]) to authenticated;
