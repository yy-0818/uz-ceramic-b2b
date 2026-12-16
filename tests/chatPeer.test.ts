import { it, expect } from 'vitest'
import { peerName, INTERNAL_ACCOUNT_ID } from '@/composables/chat/peer'
import { applyMessage } from '@/composables/chat/messageWindow'
import type { ChatMember, ChatConversation, ChatMessage } from '@/types/chat'
const buyer = { user_id: 'b', member_type: 'customer', user: { full_name: 'Buyer' } } as ChatMember
const operator = { user_id: 'a', member_type: 'staff', user: { full_name: 'Agent' } } as ChatMember
const peer = { user_id: 'p', member_type: 'staff', user: { full_name: 'Colleague' } } as ChatMember
const thread = {
  account_id: 'one',
  account: { account_name: 'Store' },
  assigned_to: 'a',
  assigned: { id: 'a', full_name: 'Agent' },
} as ChatConversation
it('chooses the opposite role and ignores the current user and departed members', () => {
  const members = [buyer, operator, peer]
  expect(peerName(thread, 'a', true, 'Support', members)).toBe('Store')
  expect(peerName(thread, 'b', false, 'Support', members)).toBe('Agent')
  expect(peerName({ ...thread, assigned: null }, 'b', false, 'Support', [buyer])).toBe('Support')
  expect(peerName({ ...thread, account_id: INTERNAL_ACCOUNT_ID }, 'a', true, 'Team', members)).toBe('Colleague')
  expect(
    peerName({ ...thread, account_id: INTERNAL_ACCOUNT_ID }, 'a', true, 'Team', [
      operator,
      { ...peer, left_at: 'yesterday' },
    ]),
  ).toBe('Team')
})
it('orders insertions, preserves joins across edits and applies withdrawals once', () => {
  const a = { id: 'a', created_at: '1', body: 'hello', sender: { full_name: 'A' } } as ChatMessage
  const b = { ...a, id: 'b', created_at: '2' }
  const c = { ...a, id: 'c', created_at: '3' }
  const rows = applyMessage([a, c], b)
  expect(rows.map((x) => x.id)).toEqual(['a', 'b', 'c'])
  expect(rows[0]).toBe(a)
  const edited = applyMessage(rows, { ...b, sender: undefined, edited_at: '4', body: 'new' })
  expect(edited[1].sender).toBe(a.sender)
  expect(applyMessage(edited, b)).toBe(edited)
  const removed = applyMessage(edited, { ...b, deleted_at: '5' })
  expect(removed).toEqual([a, c])
  expect(applyMessage(removed, { ...b, deleted_at: '5' })).toBe(removed)
})
