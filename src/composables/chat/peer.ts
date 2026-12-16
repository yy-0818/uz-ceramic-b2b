import type { ChatConversation, ChatMember } from '@/types/chat'

export const INTERNAL_ACCOUNT_ID = '00000000-0000-0000-0000-000000000000'

export function peerMember(c: ChatConversation, members: ChatMember[], self: string, staff: boolean) {
  const type = staff && c.account_id !== INTERNAL_ACCOUNT_ID ? 'customer' : 'staff'
  const others = members.filter((m) => m.user_id !== self && !m.left_at && m.member_type === type)
  return (
    others.find((m) => m.user_id === c.assigned_to) ??
    others.find((m) => m.user_id === c.last_message?.sender_id) ??
    others.find((m) => m.user?.full_name) ??
    others[0]
  )
}

export function peerName(
  c: ChatConversation,
  self: string,
  staff: boolean,
  fallback: string,
  members: ChatMember[] = [],
) {
  const member = peerMember(c, members, self, staff)
  if (staff && c.account_id !== INTERNAL_ACCOUNT_ID) {
    const name = c.account?.account_name
    return (name && name !== '—' ? name : member?.user?.full_name) || fallback
  }
  return (
    (c.assigned?.id !== self && c.assigned?.full_name?.trim()) ||
    c.peer_name ||
    member?.user?.full_name?.trim() ||
    fallback
  )
}
