import { expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'

const requests = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => {
      const pending = requests.query()
      const chain: any = {
        select: () => chain,
        eq: () => chain,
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
