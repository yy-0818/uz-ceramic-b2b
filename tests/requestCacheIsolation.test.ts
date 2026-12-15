import { describe, expect, it, vi } from 'vitest'

const requests = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: {
      invoke: async () => {
        const response = await requests.query()
        return { ...response, data: { accounts: response.data, retrieved_at: new Date().toISOString() } }
      },
    },
    from: () => {
      const pending = requests.query()
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        limit: () => chain,
        or: () => chain,
        maybeSingle: () => chain,
        then: (resolve: any, reject: any) => pending.then(resolve, reject),
      }
      return chain
    },
  },
}))

describe('singleton request isolation', () => {
  it.each(['orders', 'products', 'accountProducts', 'finance', 'accounts'])(
    'does not restore %s data from an old request after reset',
    async (resource) => {
      let finishOld!: (value: any) => void
      requests.query
        .mockReturnValueOnce(
          new Promise((resolve) => {
            finishOld = resolve
          }),
        )
        .mockResolvedValueOnce({ data: [{ id: 'new', parent_id: null }], error: null })
      let read: () => Promise<unknown>
      let reset: () => void
      let rows: { value: any[] }
      switch (resource) {
        case 'orders': {
          const { useOrders, resetOrders } = await import('@/composables/useOrders')
          const api = useOrders()
          read = api.fetchMine
          reset = resetOrders
          rows = api.items
          break
        }
        case 'products': {
          const { useProducts, resetProducts } = await import('@/composables/useProducts')
          const api = useProducts()
          read = api.fetchAll
          reset = resetProducts
          rows = api.items
          break
        }
        case 'accountProducts': {
          const { useAccountProducts, resetAccountProducts } = await import('@/composables/useAccountProducts')
          const api = useAccountProducts()
          read = api.fetchForCurrentAccount
          reset = resetAccountProducts
          rows = api.items
          break
        }
        case 'finance': {
          const { useFinance, resetFinance } = await import('@/composables/useFinance')
          const api = useFinance()
          read = () => api.fetchByAccount('account')
          reset = resetFinance
          rows = api.entries
          break
        }
        default: {
          const { useAccounts, resetAccounts } = await import('@/composables/useAccounts')
          const api = useAccounts()
          read = api.fetchTree
          reset = resetAccounts
          rows = api.items
        }
      }
      const old = read()
      reset()
      await read()
      finishOld({ data: [{ id: 'old', parent_id: null }], error: null })
      await old
      expect(rows.value.map((row) => row.id)).toEqual(['new'])
    },
  )
})

it('isolates a paged list from detail reads and clears failed finance results', async () => {
  const { useOrders } = await import('@/composables/useOrders')
  const { useFinance } = await import('@/composables/useFinance')
  const history = useOrders()
  const detail = history
  const rows = Array.from({ length: 51 }, (_, i) => ({ id: String(i), created_at: '2026-01-01' }))
  requests.query
    .mockResolvedValueOnce({ data: rows })
    .mockResolvedValueOnce({ data: rows[2] })
    .mockResolvedValueOnce({ data: rows.slice(50) })
  await Promise.all([history.fetchByStatus(undefined, 'first'), detail.fetchById('2')])
  expect(history.items.value).toHaveLength(50)
  expect(history.hasMore.value).toBe(true)
  await history.fetchByStatus(undefined, 'more')
  expect(history.items.value).toHaveLength(51)
  expect(history.hasMore.value).toBe(false)
  const finance = useFinance()
  requests.query
    .mockResolvedValueOnce({ data: [{ order_id: 'A' }] })
    .mockResolvedValueOnce({ error: { message: 'offline' } })
  await finance.fetchByOrder('A')
  expect(finance.entries.value).toHaveLength(1)
  await finance.fetchByOrder('B')
  expect(finance.entries.value).toEqual([])
  expect(finance.error.value).toBe('offline')
})
