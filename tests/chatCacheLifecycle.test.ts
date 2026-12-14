import { beforeEach, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'

const requests = vi.hoisted(() => ({ query: vi.fn(), rpc: vi.fn() }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: requests.rpc,
    from: () => {
      const pending = requests.query()
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        is: () => chain,
        order: () => chain,
        limit: () => chain,
        then: (resolve: any, reject: any) => pending.then(resolve, reject),
      }
      return chain
    },
  },
}))
import { useChat, resetChat, peekMessagesCache } from '@/composables/useChat'

beforeEach(() => {
  resetChat()
  requests.query.mockReset()
  requests.rpc.mockReset()
})

it('shares attachment batches and keeps all attachments and empty results on a second visit', async () => {
  const chat = useChat()
  const files = [
    { id: 'first', message_id: 'a' },
    { id: 'second', message_id: 'a' },
  ]
  requests.query.mockResolvedValueOnce({ data: files, error: null })
  const [first, concurrent] = await Promise.all([
    chat.fetchAttachments(['a', 'b']),
    useChat().fetchAttachments(['b', 'a']),
  ])
  expect(first).toEqual({ a: files, b: [] })
  expect(concurrent).toEqual(first)
  expect(await chat.fetchAttachments(['a', 'b'])).toEqual(first)
  expect(requests.query).toHaveBeenCalledTimes(1)
})

it('coalesces concurrent staff queries and ignores a late response after a filter change', async () => {
  const chat = useChat()
  let finish!: (result: unknown) => void
  requests.rpc
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    .mockResolvedValueOnce({ data: [{ id: 'closed', status: 'closed' }], error: null })
  const first = chat.listAdminConversations('open')
  const duplicate = useChat().listAdminConversations('open')
  expect(requests.rpc).toHaveBeenCalledTimes(1)
  await chat.listAdminConversations('closed')
  finish({ data: [{ id: 'open', status: 'open' }], error: null })
  await Promise.all([first, duplicate])
  expect(chat.conversations.value.map((row) => row.id)).toEqual(['closed'])
  expect(chat.loadingList.value).toBe(false)
  await chat.listAdminConversations('open')
  expect(chat.conversations.value.map((row) => row.id)).toEqual(['open'])
  expect(requests.rpc).toHaveBeenCalledTimes(2)
})

it('discards old metadata when signing out during a request', async () => {
  const chat = useChat()
  let finish!: (result: unknown) => void
  requests.query
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    .mockResolvedValueOnce({ data: [], error: null })
  const first = chat.fetchMetadata(['same-id'])
  resetChat()
  const current = await chat.fetchMetadata(['same-id'])
  finish({ data: [{ message_id: 'same-id', payload: { order_id: 'previous' } }], error: null })
  expect(await first).toEqual({})
  expect(current['same-id'].payload).toEqual({})
  expect(await chat.fetchMetadata(['same-id'])).toEqual(current)
  expect(requests.query).toHaveBeenCalledTimes(2)
})

it('clears message snapshots on reset and ignores an old request finishing afterward', async () => {
  const chat = useChat()
  let finishOld!: (value: any) => void
  requests.query
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finishOld = resolve
      }),
    )
    .mockResolvedValueOnce({ data: [{ id: 'new' }], error: null })
  const old = chat.fetchMessages('conversation')
  resetChat()
  expect(peekMessagesCache('conversation')).toBeUndefined()
  await chat.fetchMessages('conversation')
  finishOld({ data: [{ id: 'old' }], error: null })
  await old
  await flushPromises()
  expect(peekMessagesCache('conversation')?.map((message) => message.id)).toEqual(['new'])
  resetChat()
  expect(peekMessagesCache('conversation')).toBeUndefined()
})
