import { translate as msgText } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import { getCurrentUser } from '../useSharedAuthUser'
import type { ChatConversation, ChatConversationStatus, ChatMemberType } from '@/types/chat'
import { ensureConversationInFlight } from './cache'
import { conversations, invalidateList } from './conversationList'
import { CONV_SELECT } from './conversationQueries'

function ensureConvKey(accountId: string, subjectOrderId: string | null): string {
  return `${accountId}|${subjectOrderId ?? ''}`
}

// 关闭/重开会话 (staff): 更新 chat_conversations.status
export const setConversationStatus = async (
  conversationId: string,
  nextStatus: ChatConversationStatus,
): Promise<void> => {
  const { error } = await (supabase.from('chat_conversations') as any)
    .update({ status: nextStatus })
    .eq('id', conversationId)
  if (error) throw error
  invalidateList()
}

// 指派 / 改变 assigned_to
export const assignConversation = async (conversationId: string, staffUserId: string | null): Promise<void> => {
  const { error } = await (supabase.from('chat_conversations') as any)
    .update({ assigned_to: staffUserId })
    .eq('id', conversationId)
  if (error) throw error
  invalidateList()
}

// 客服主动开启一个 account 的新会话 (一般咨询, 无 order)
export const ensureStaffConversation = async (
  accountId: string,
  subjectOrderId: string | null = null,
): Promise<ChatConversation> => {
  return await ensureConversation({
    account_id: accountId,
    subject_order_id: subjectOrderId,
  })
}

// 找/创建会话
//   - 客户模式: 传入 subject_order_id (可空), 自动用当前主账号
//   - staff 模式: 传入 account_id, 创建该客户主账号下的会话
// 如果 (account_id, subject_order_id) 已经存在 open 会话, 直接返回
export const ensureConversation = async (params: {
  account_id: string
  subject_order_id?: string | null
}): Promise<ChatConversation> => {
  const subject = params.subject_order_id ?? null
  const key = ensureConvKey(params.account_id, subject)

  // 0. in-flight dedup: 同 (account, subject) 并发调用复用同一 promise
  //    修复 ChatWindow + ChatPanel 同时 mount 导致的双 INSERT race
  const inflight = ensureConversationInFlight.get(key)
  if (inflight) return inflight

  const p = (async (): Promise<ChatConversation> => {
    // 1. 查是否已存在
    let q = supabase
      .from('chat_conversations')
      .select(CONV_SELECT)
      .eq('account_id', params.account_id)
      .eq('status', 'open')
    if (subject) {
      q = q.eq('subject_order_id', subject)
    } else {
      q = q.is('subject_order_id', null)
    }
    const { data: existing } = await q.maybeSingle()
    if (existing) return existing as ChatConversation

    // 2. 创建（带 race 兜底：23505 时说明另一个客户端刚插过，再查一次返回它的 row）
    const { data: created, error: cErr } = await supabase
      .from('chat_conversations')
      .insert({
        account_id: params.account_id,
        subject_order_id: subject,
        status: 'open',
      } as any)
      .select(CONV_SELECT)
      .single()
    if (cErr) {
      // 23505 (uq_chat_conv_order) — partial unique 触发了，说明 race 时另一个赢家刚 insert
      // 再读一次，用赢家的 row
      if (cErr.code === '23505') {
        const { data: raced } = await supabase
          .from('chat_conversations')
          .select(CONV_SELECT)
          .eq('account_id', params.account_id)
          .eq('status', 'open')
          .eq('subject_order_id', subject as any)
          .maybeSingle()
        if (raced) return raced as ChatConversation
      }
      throw cErr
    }

    // 3. 加入会话成员 (客户自己 + 当前 staff 员工)
    const me = await getCurrentUser()
    if (!me) throw new Error(msgText('interfaceText.login'))
    const { data: myRow } = (await supabase.from('users').select('role').eq('id', me.id).single()) as {
      data: { role: string } | null
    }
    const memberType: ChatMemberType =
      myRow?.role === 'customer' || myRow?.role === 'fin_customer' ? 'customer' : 'staff'

    // 注: 当前架构中'客户'的 auth.uid() 对应父账号的 user_id, 一个客户登录态
    // 全程只有 1 个 auth user (多人共享一个父账号登录). 客户自己不必再插
    // 'siblings'. staff 端会在 OrderDetailPage 调用 ensureConversation 时
    // 把当前 staff 也加入.
    //
    // 用 upsert + onConflict (conversation_id,user_id) where left_at is null 幂等：
    //   - 同 staff 切换账号后再次 ensure 同一 conv（已写过成员）→ 不报 23505
    //   - 同一 staff 两个 ChatPanel 并发跑 → 一个赢家插，另一个 upsert no-op
    const memberRows: { conversation_id: string; user_id: string; member_type: ChatMemberType }[] = [
      { conversation_id: (created as any).id, user_id: me.id, member_type: memberType },
    ]
    const { error: mErr } = await supabase
      .from('chat_conversation_members')
      .upsert(memberRows as any, { onConflict: 'conversation_id,user_id', ignoreDuplicates: true })
    // PostgREST cannot infer the partial unique index WHERE left_at IS NULL.
    if (mErr?.code === '42P10') {
      const { error } = await supabase.from('chat_conversation_members').insert(memberRows as any)
      if (error && error.code !== '23505') throw error
    } else if (mErr && mErr.code !== '23505') throw mErr

    invalidateList()
    return created as ChatConversation
  })()

  ensureConversationInFlight.set(key, p)
  try {
    return await p
  } finally {
    if (ensureConversationInFlight.get(key) === p) ensureConversationInFlight.delete(key)
  }
}

// 批量关闭 / 重开
export const batchSetStatus = async (conversationIds: string[], nextStatus: ChatConversationStatus): Promise<void> => {
  if (conversationIds.length === 0) return
  const { error } = await (supabase.from('chat_conversations') as any)
    .update({ status: nextStatus })
    .in('id', conversationIds)
  if (error) throw error
  invalidateList()
}

export const batchReassign = async (conversationIds: string[], staffUserId: string | null): Promise<void> => {
  if (conversationIds.length === 0) return
  const { error } = await (supabase.from('chat_conversations') as any)
    .update({ assigned_to: staffUserId })
    .in('id', conversationIds)
  if (error) throw error
  invalidateList()
}

// 标记已读 (RPC: 精确化位点 + 写 per-message read punct)
export const markRead = async (conversationId: string, messageId: string): Promise<void> => {
  const { error } = await (supabase as any).rpc('rpc_chat_mark_read', {
    p_conversation: conversationId,
    p_message_id: messageId,
  })
  if (error) {
    // 兜底: 走老逻辑, 不阻塞 UI
    const me = await getCurrentUser()
    if (!me) return
    await (supabase.from('chat_conversation_members') as any)
      .update({
        last_read_message_id: messageId,
        last_read_at: new Date().toISOString(),
      })
      .eq('conversation_id', conversationId)
      .eq('user_id', me.id)
      .is('left_at', null)
  }
  // 乐观更新列表: 把当前会话的 unread_count 设为 0
  // - 避免 invalidateList 触发新一次 DB 查询 (侧边栏重复加载的根因)
  // - 6 秒轮询会合 naturally 与 RPC 返回值一致
  const idx = conversations.value.findIndex((c) => c.id === conversationId)
  if (idx >= 0) {
    const cur = conversations.value[idx]
    if (cur.unread_count !== 0) {
      // 替换为新对象以保持 reactive 触发
      conversations.value[idx] = { ...cur, unread_count: 0 }
    }
  }
}

// 客服接管 / 转接
export const joinConversation = async (conversationId: string): Promise<void> => {
  const { error } = await (supabase as any).rpc('rpc_chat_join_conversation', {
    p_conversation: conversationId,
  })
  if (error) throw error
}

export const transferConversation = async (conversationId: string, toStaffId: string | null): Promise<void> => {
  const { error } = await (supabase as any).rpc('rpc_chat_transfer_conversation', {
    p_conversation: conversationId,
    p_to_staff_id: toStaffId,
  })
  if (error) throw error
  invalidateList()
}

// 系统消息 (staff 手动 / 自动)
export const postSystemMessage = async (
  conversationId: string,
  body: string,
  meta?: Record<string, any> | null,
): Promise<string> => {
  const { data, error } = await (supabase as any).rpc('rpc_chat_post_system_message', {
    p_conversation: conversationId,
    p_body: body,
    p_meta: meta ?? null,
  })
  if (error) throw error
  invalidateList()
  return data as string
}
