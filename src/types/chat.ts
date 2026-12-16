export type ChatConversationStatus = 'open' | 'closed' | 'archived'
export type ChatMemberType = 'customer' | 'staff'
export type ChatMessageType = 'text' | 'system'
export type ChatPresenceStatus = 'online' | 'away' | 'offline'

export interface ChatConversation {
  peer_name?: string
  id: string
  account_id: string
  subject_order_id: string | null
  assigned_to: string | null
  status: ChatConversationStatus
  last_message_at: string | null
  created_at: string
  updated_at: string
  // joined
  account?: { account_name: string; company_name: string }
  subject_order?: { order_no: string; status: string } | null
  assigned?: { id: string; full_name: string | null; role: string } | null
  last_message?: {
    id?: string
    body: string
    sender_id: string
    created_at: string
    message_type: ChatMessageType
  } | null
  unread_count?: number
}

export interface ChatMember {
  id: string
  conversation_id: string
  user_id: string
  member_type: ChatMemberType
  last_read_message_id: string | null
  last_read_at: string | null
  joined_at: string
  left_at: string | null
  // joined
  user?: { id: string; full_name: string | null; role: string; account_id: string }
}

export interface ChatMessage {
  id: string
  conversation_id: string
  sender_id: string
  message_type: ChatMessageType
  message_kind: 'text' | 'image' | 'order_card'
  body: string
  client_message_id: string
  reply_to_id: string | null
  created_at: string
  edited_at: string | null
  deleted_at: string | null
  // joined
  sender?: { id: string; full_name: string | null; role: string }
}

export interface ChatMessageAttachment {
  id: string
  message_id: string
  storage_path: string
  mime: string
  size_bytes: number
  width: number | null
  height: number | null
}

export interface ChatMessageReaction {
  emoji: string
  user_ids: string[]
}

export interface ChatMessageMetadata {
  message_id: string
  payload: {
    order_id?: string
    order_no?: string
    status?: string
    total_amount?: number
    reactions?: ChatMessageReaction[]
    [key: string]: unknown
  }
  updated_at: string
}

export interface ChatSearchHit {
  message_id: string
  conversation_id: string
  sender_id: string
  sender_name: string | null
  body: string
  message_kind: 'text' | 'image' | 'order_card'
  created_at: string
  account_id: string
  account_name: string | null
  order_no: string | null
}

export interface ChatPresence {
  user_id: string
  device_id: string
  status: ChatPresenceStatus
  last_seen_at: string
  updated_at: string
  // joined
  user?: { id: string; full_name: string | null; role: string; account_id: string }
}
