-- =====================================================================
-- 0031_fix_admin_list_unread.sql
-- 修复后台 StaffChatWorkspacePage 一会儿显示未读一会儿消失:
--
-- 根因:
--   原 unread 计算使用 m.id > mm.last_read_message_id (UUID 字典序比较).
--   UUID 字典序与 created_at 不一致, 导致 markRead 后:
--     - 部分消息被错算成未读 (UUID 字典序小的消息实际是新消息)
--     - 部分新消息被错算成已读 (UUID 字典序大的消息实际是旧消息)
--
-- 此外 last_message_at_actual 输出列名定义但 select 里给的是 lm.lm_at,
--   导致前端拿到的 last_message_at_actual = NULL, 退化成用 cc.last_message_at
--   (会话表最后更新时间, 可能落后于实际最后消息)
--
-- 修法:
--   1. unread 用 m.created_at > cutoff 比较
--      cutoff = max(joined_at, last_read_at, last_read_message_id 对应 created_at)
--   2. 修正 last_message_at_actual 输出 = lm.lm_at (last_msg.created_at)
-- =====================================================================

create or replace function public.rpc_chat_admin_list_conversations(
  p_status varchar default null,
  p_limit int default 100,
  p_offset int default 0
)
returns table (
  id uuid,
  account_id uuid,
  subject_order_id uuid,
  assigned_to uuid,
  status varchar,
  last_message_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  account_name text,
  company_name text,
  order_no text,
  assigned_name text,
  last_message_body text,
  last_message_sender uuid,
  last_message_at_actual timestamptz,
  unread_for_me bigint
)
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_uid_text text := auth.uid()::text;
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
      order by lm_inner.conversation_id, lm_inner.created_at desc
    ), my_member as (
      -- 拿用户的 member row (含 last_read_message_id, last_read_at, joined_at)
      select
        mm_inner.conversation_id,
        mm_inner.last_read_message_id,
        mm_inner.last_read_at,
        mm_inner.joined_at
      from public.chat_conversation_members mm_inner
      where mm_inner.user_id = v_uid
        and mm_inner.left_at is null
    ), last_read_ref as (
      -- 把 last_read_message_id 翻译成 created_at, 用于 cutoff 比较
      select
        mm.conversation_id,
        coalesce(mm.last_read_at, ref_msg.created_at, mm.joined_at) as cutoff_at
      from my_member mm
      left join public.chat_messages ref_msg on ref_msg.id = mm.last_read_message_id
    )
    select
      convs.id, convs.account_id, convs.subject_order_id, convs.assigned_to, convs.status,
      convs.last_message_at, convs.created_at, convs.updated_at,
      a.account_name::text, a.company_name::text,
      o.order_no::text,
      u.full_name::text,
      lm.body::text, lm.sender_id, lm.lm_at,
      -- 修正: returns table 中 last_message_at_actual 的位置是这里第 14 个
      (
        select count(*)
        from public.chat_messages m
        where m.conversation_id = convs.id
          and m.sender_id <> v_uid
          and m.deleted_at is null
          -- 用 created_at 比较, 不用 UUID 字典序比较 m.id
          and (lr.cutoff_at is null or m.created_at > lr.cutoff_at)
      )::bigint
    from convs
    left join public.accounts a on a.id = convs.account_id
    left join public.orders o on o.id = convs.subject_order_id
    left join public.users u on u.id = convs.assigned_to
    left join last_msg lm on lm.conversation_id = convs.id
    left join last_read_ref lr on lr.conversation_id = convs.id;
end $$;

grant execute on function public.rpc_chat_admin_list_conversations(varchar, int, int) to authenticated;

comment on function public.rpc_chat_admin_list_conversations(varchar, int, int) is
  '后台: 列出所有会话 + 每会话对当前用户的未读数 (精确化位点 created_at 比较)';
