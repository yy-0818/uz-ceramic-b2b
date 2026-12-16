import { INTERNAL_ACCOUNT_ID } from './peer'
import { supabase } from '@/lib/supabase'
import { getCurrentUser } from '../useSharedAuthUser'
import type { ChatConversation, ChatConversationStatus } from '@/types/chat'

export const CONV_SELECT = `
  id, account_id, subject_order_id, assigned_to, status,
  last_message_at, created_at, updated_at,
  account:accounts!chat_conversations_account_id_fkey(account_name, company_name),
  subject_order:orders!chat_conversations_subject_order_id_fkey(order_no, status),
  assigned:users!chat_conversations_assigned_to_fkey(id, full_name, role)
`

type PeerQuery = import('@/types/database').Database['public']['Functions']['rpc_chat_peer_names']
export async function fetchPeerNames(ids: string[]) {
  const args: PeerQuery['Args'] = { p_ids: ids }
  const { data, error } = await supabase.rpc('rpc_chat_peer_names', args as never)
  const peers: PeerQuery['Returns'] = error ? [] : (data ?? [])
  return new Map(peers.map((r) => [r.conversation_id, r.peer_name]))
}

async function withPeers(rows: ChatConversation[], staff: boolean) {
  const ids = rows
    .filter((c) => c.account_id === INTERNAL_ACCOUNT_ID || (!staff && !c.assigned?.full_name))
    .map((c) => c.id)
  if (!ids.length) return rows
  const names = await fetchPeerNames(ids)
  for (const c of rows) c.peer_name = names.get(c.id)
  return rows
}

export async function queryCustomerConversations(): Promise<ChatConversation[]> {
  // 1. 主表
  const { data, error } = await supabase
    .from('chat_conversations')
    .select(`${CONV_SELECT},preview:chat_messages(id,body,sender_id,created_at,message_type)`)
    .is('preview.deleted_at', null)
    .order('created_at', { referencedTable: 'preview', ascending: false })
    .order('id', { referencedTable: 'preview', ascending: false })
    .limit(1, { referencedTable: 'preview' })
    .order('last_message_at', { ascending: false, nullsFirst: false })
  if (error) throw error
  const rows = (data ?? []) as unknown as (ChatConversation & { preview?: ChatConversation['last_message'][] })[]

  // 2. 对每个会话, 拉最后一条消息 + 当前用户未读数
  if (rows.length === 0) return []
  const meId = (await getCurrentUser())?.id ?? null

  const ids = rows.map((r) => r.id)
  const unreadMap = new Map<string, number>()
  // 2.2 当前用户未读数
  if (meId) {
    // 用 RPC 一次拿所有未读数 (精确, 走 SQL 端 last_read_at 比较)
    // 兜底: 如果 RPC 不存在, 才走客户端拼接
    try {
      const { data: rpcUnread, error: rpcErr } = await (supabase as any).rpc('rpc_chat_unread_counts', {
        p_conversation_ids: ids,
      })
      if (!rpcErr && rpcUnread) {
        // RPC 返回 { conversation_id, unread_count } 数组
        for (const r of rpcUnread as any[]) {
          unreadMap.set(r.conversation_id, Number(r.unread_count ?? 0))
        }
      } else {
        throw rpcErr
      }
    } catch {
      const { data: mems } = await supabase
        .from('chat_conversation_members')
        .select('conversation_id, last_read_message_id, last_read_at, joined_at')
        .eq('user_id', meId)
        .is('left_at', null)
        .in('conversation_id', ids)
      const memMap = new Map<
        string,
        { last_read_message_id: string | null; last_read_at: string | null; joined_at: string }
      >()
      for (const m of (mems ?? []) as any[]) {
        memMap.set(m.conversation_id, {
          last_read_message_id: m.last_read_message_id,
          last_read_at: m.last_read_at,
          joined_at: m.joined_at,
        })
      }

      // 未读 = 对方发的 (按 created_at > joined_at AND > last_read_at) 且未删除
      // - 必须用 last_read_at 作为 cutoff: 用户 markRead 后这些消息不再算未读
      // - 关键 bug 修复: 不能只用 joined_at, 否则 markRead 后未读不归零
      // - last_read_at 缺失时 (历史数据), 用 last_read_message_id 找对应 created_at
      type MemRow = { last_read_at: string | null; last_read_message_id: string | null }
      const memsNeedingRef = ((mems ?? []) as MemRow[]).filter((m) => !m.last_read_at && m.last_read_message_id)
      const refCreatedMap = new Map<string, string>()
      if (memsNeedingRef.length > 0) {
        const refIds = memsNeedingRef.map((m) => m.last_read_message_id)
        const { data: refMsgs } = await supabase.from('chat_messages').select('id, created_at').in('id', refIds)
        for (const r of (refMsgs ?? []) as any[]) {
          refCreatedMap.set(r.id, r.created_at)
        }
      }

      // Fallback: 客户端拉 chat_messages 算未读
      // 限 1000 条避免拉爆 (一个会话历史超过 1000 条消息也只显示 1000 内未读,
      // 极端场景用户通过页面切换感知到, 不是数据库错误)
      const { data: unreadMsgs } = await supabase
        .from('chat_messages')
        .select('conversation_id, sender_id, created_at')
        .in('conversation_id', ids)
        .neq('sender_id', meId)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(1000)
      for (const u of (unreadMsgs ?? []) as any[]) {
        const mem = memMap.get(u.conversation_id)
        if (!mem) continue
        const msgAt = new Date(u.created_at).getTime()
        const joinedAt = new Date(mem.joined_at).getTime()
        if (msgAt <= joinedAt) continue
        // cutoff = max(joined_at, last_read_at || last_read_message_id 对应 created_at)
        let cutoff = joinedAt
        if (mem.last_read_at) {
          cutoff = Math.max(cutoff, new Date(mem.last_read_at).getTime())
        } else if (mem.last_read_message_id) {
          const refCreated = refCreatedMap.get(mem.last_read_message_id)
          if (refCreated) cutoff = Math.max(cutoff, new Date(refCreated).getTime())
        }
        if (msgAt > cutoff) {
          unreadMap.set(u.conversation_id, (unreadMap.get(u.conversation_id) ?? 0) + 1)
        }
      }
    }
  }

  for (const r of rows) {
    r.last_message = r.preview?.[0] ?? null
    delete r.preview
    r.unread_count = unreadMap.get(r.id) ?? 0
  }
  return withPeers(rows, false)
}

export async function queryStaffConversations(status: ChatConversationStatus | 'all'): Promise<ChatConversation[]> {
  try {
    const statusArg = status === 'all' ? null : status
    // 1. 优先走 RPC (一次拿完 + 计算 unread_for_me)
    const { data, error } = await (supabase as any).rpc('rpc_chat_admin_list_conversations', {
      p_status: statusArg,
      p_limit: 200,
      p_offset: 0,
    })
    if (error) throw error
    const rows = (data ?? []) as any[]
    return withPeers(
      rows.map((r) => ({
        id: r.id,
        account_id: r.account_id,
        subject_order_id: r.subject_order_id,
        assigned_to: r.assigned_to,
        status: r.status,
        last_message_at: r.last_message_at_actual ?? r.last_message_at,
        created_at: r.created_at,
        updated_at: r.updated_at,
        account: { account_name: r.account_name ?? '—', company_name: r.company_name ?? '' },
        subject_order: r.order_no ? { order_no: r.order_no, status: '' } : null,
        assigned: r.assigned_to ? { id: r.assigned_to, full_name: r.assigned_name ?? null, role: '' } : null,
        last_message: r.last_message_body
          ? {
              body: r.last_message_body,
              sender_id: r.last_message_sender,
              created_at: r.last_message_at_actual ?? r.last_message_at,
              message_type: 'text' as const,
            }
          : null,
        unread_count: Number(r.unread_for_me ?? 0),
      })),
      true,
    )
  } catch (rpcErr: any) {
    // -------- Fallback: 直接 from().select() 走 RLS --------
    //   触发条件: RPC 因为 PostgREST 12.x 已知问题 / 上游 schema cache
    //   stale / 函数 schema mismatch 返回 400 (raise exception 透传)
    //   行为: 走 chat_conversations RLS — admin 看所有 / staff 看成员;
    //   缺失的 last_message / unread_count 用 null 兜底 (UI 仍可读)
    //   - 标记 _usedFallback=true 让前端 header 提示
    if (typeof console !== 'undefined') {
      console.warn('[chat] listAdminConversations RPC failed, falling back to direct select', rpcErr?.message)
    }
    try {
      let q = (supabase as any)
        .from('chat_conversations')
        .select(CONV_SELECT)
        .order('last_message_at', { ascending: false, nullsFirst: false })
        .limit(200)
      if (status !== 'all') q = q.eq('status', status)
      const { data: rows, error: selectErr } = await q
      if (selectErr) throw selectErr
      return withPeers(
        (rows ?? []).map((r: any) => ({
          id: r.id,
          account_id: r.account_id,
          subject_order_id: r.subject_order_id,
          assigned_to: r.assigned_to,
          status: r.status,
          last_message_at: r.last_message_at,
          created_at: r.created_at,
          updated_at: r.updated_at,
          account: {
            account_name: r.account?.account_name ?? '—',
            company_name: r.account?.company_name ?? '',
          },
          subject_order: r.subject_order
            ? { order_no: r.subject_order.order_no, status: r.subject_order.status ?? '' }
            : null,
          assigned: r.assigned
            ? { id: r.assigned.id, full_name: r.assigned.full_name, role: r.assigned.role ?? '' }
            : null,
          last_message: null,
          unread_count: 0,
          _usedFallback: true,
        })) as ChatConversation[],
        true,
      )
    } catch (fallbackErr: any) {
      throw new Error(`${rpcErr?.message ?? 'RPC failed'} → ${fallbackErr?.message ?? 'fallback failed'}`, {
        cause: fallbackErr,
      })
    }
  }
}
