import { expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { usePlatformOrders } from '@/composables/usePlatformOrders'
const { rpc, read } = vi.hoisted(() => ({ rpc: vi.fn(), read: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }))
vi.mock('@/composables/useAuth', () => ({
  useAuth: () => ({ role: ref('customer'), account: ref({ parent_id: 'parent' }), appUser: ref({}) }),
}))
vi.mock('@/lib/orderCenter', () => ({ oc: (s: string) => s, lane: () => 'follow' }))
vi.mock('@/composables/useOrders', () => ({
  useOrders: (child: () => boolean) => {
    const items = ref<unknown[]>([])
    return {
      items,
      loading: ref(false),
      error: ref(null),
      hasMore: ref(false),
      fetched: ref(false),
      fetchByStatus: async () => {
        read(child())
        items.value = [{ id: 'a', order_no: 'TP-1', created_at: '2026-12-25T21:00:00Z', status: 'pending' }]
      },
    }
  },
}))
it('preserves child scope on missing RPC and never falls back on permission errors', async () => {
  const scope = effectScope()
  const api = scope.run(() =>
    usePlatformOrders(() => ({
      p_query: 'tp1',
      p_start: '2026-12-26',
      p_end: null,
      p_lane: 'follow',
      p_status: 'all',
    })),
  )!
  rpc.mockResolvedValueOnce({ error: { code: 'PGRST202', message: 'platform_order_page' } })
  await api.refresh()
  expect(api.total.value).toBe(1)
  expect(read).toHaveBeenCalledWith(true)
  rpc.mockResolvedValueOnce({ error: { code: '42501' } })
  await api.refresh()
  expect(api.error.value).toBe('failed')
  expect(read).toHaveBeenCalledTimes(1)
  scope.stop()
})
