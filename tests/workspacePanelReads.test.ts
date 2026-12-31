import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { provideDeskRefresh } from '@/composables/useDeskRefresh'
import { resetOrders, useOrders } from '@/composables/useOrders'
import { resetProducts, useProducts } from '@/composables/useProducts'
import WorkspaceOrders from '@/views/WorkspaceOrders.vue'

const db = vi.hoisted(() => ({ from: vi.fn(), orders: vi.fn(), products: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: { from: db.from } }))
vi.mock('@/lib/customerDirectory', () => ({ invokeCustomerService: vi.fn() }))
vi.mock('@/views/workspace/BuyAgain.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/ui/pageSection', () => ({
  pageSection: () => ({ template: '<div />', setup: () => ({ stockReady: true, stockUpdated: async () => true }) }),
}))
vi.mock('@/lib/i18n', () => ({
  translate: (key: string) => key,
  useI18n: () => ({ t: (key: string) => key, locale: 'en' }),
}))

const rows = Array.from({ length: 51 }, (_, i) => ({
  id: 'id' + i,
  order_no: 'NO-' + i,
  created_at: '2026-01-01T12:00:00Z',
  status: 'pending',
  account: { account_name: 'Current' },
  customer_snapshot: i === 0 ? { account: { account_name: 'Snapshot' } } : null,
  ledger_progress: i === 0 ? { doc: 'S-1' } : null,
  items: [{ product_id: 'tile', boxes: 2 }],
}))
beforeEach(() => {
  db.orders.mockImplementation((_table, columns: string, limit: number) => {
    const page = rows.slice(0, limit)
    return { data: columns.includes('order_items') || columns === '*' ? page : page.map(({ items: _, ...r }) => r) }
  })
  db.from.mockImplementation((table: string) => ({
    columns: '',
    sort: [] as string[],
    select(columns: string) {
      this.columns = columns
      return this
    },
    order(column: string, { ascending }: { ascending: boolean }) {
      this.sort.push(column + (ascending ? ':asc' : ':desc'))
      return this
    },
    neq() {
      return this
    },
    limit(n: number) {
      return db.orders(table, this.columns, n, this.sort)
    },
    in(column: string, ids: string[]) {
      return db.products(ids, table, this.columns, column)
    },
  }))
})
afterEach(() => {
  resetOrders()
  resetProducts()
  vi.resetAllMocks()
})

it('shares a forced customer read within one gesture only and keeps child sessions separate', async () => {
  const a = useOrders()
  const b = useOrders()
  const child = useOrders(() => true)
  const desk = { batch: new Map(), adminRecent: false }
  const refresh = (api: ReturnType<typeof useOrders>) => api.fetchByStatus(undefined, 'first', false, true, desk)
  await Promise.all([refresh(a), refresh(b), refresh(child)])
  expect(db.orders.mock.calls.map(([table]) => table)).toEqual(['orders', 'child_orders'])
  expect(a.items.value).toHaveLength(50)
  expect(b.items.value[0].items).toEqual(rows[0].items)
  expect(a.hasMore.value).toBe(true)
  await a.fetchByStatus(undefined, 'first', false, true, { ...desk, batch: new Map() })
  await a.fetchByStatus(undefined, 'first', false, true)
  resetOrders()
  await refresh(b)
  expect(db.orders).toHaveBeenCalledTimes(5)
})

it('reports a shared failure to both panels and retries on the next refresh', async () => {
  let desk!: ReturnType<typeof provideDeskRefresh>
  const host = defineComponent({
    setup() {
      desk = provideDeskRefresh(ref(true))
      const common = { admin: false, child: false, compact: false, count: 3, tick: 0 }
      return () => [h(WorkspaceOrders, common), h(WorkspaceOrders, { ...common, analysis: true })]
    },
  })
  const wrapper = mount(host, { global: { stubs: { RouterLink: true } } })
  await flushPromises()
  db.orders.mockClear().mockReturnValueOnce({ error: Error('offline') })
  expect(await desk.refreshPanels()).toBe(false)
  expect(wrapper.findAll('[role="alert"]')).toHaveLength(2)
  expect(await desk.refreshPanels()).toBe(true)
  expect(wrapper.findAll('[role="alert"]')).toHaveLength(0)
  expect(db.orders).toHaveBeenCalledTimes(2)
  expect(db.orders.mock.calls[1][1]).toContain('order_items')
  wrapper.unmount()
})

it('limits only admin recent rows, keeps snapshot and ledger labels, and invalidates only the matching full page', async () => {
  const full = useOrders()
  await full.fetchByStatus(undefined, 'first')
  await full.fetchByStatus(undefined, 'first', true)
  const wrapper = mount(WorkspaceOrders, {
    props: { admin: true, child: false, compact: false, count: 3, tick: 0 },
    global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
  })
  await flushPromises()
  const [, columns, limit, sort] = db.orders.mock.calls[2]
  expect(columns).not.toMatch(/order_items|products|\*/)
  expect(columns).toContain('account:accounts!orders_account_id_fkey(account_name)')
  for (const column of ['ledger_progress', 'customer_snapshot', 'parent_review', 'shipped_at'])
    expect(columns).toContain(column)
  expect(limit).toBe(10)
  expect(sort).toEqual(['created_at:desc', 'id:desc'])
  expect(wrapper.findAll('.recent-row')).toHaveLength(3)
  expect(wrapper.get('.recent-row').text()).toContain('Snapshot')
  expect(wrapper.get('.recent-row').text()).toContain('trade.issued')
  await wrapper.setProps({ count: 10 })
  expect(wrapper.findAll('.recent-row')).toHaveLength(10)
  wrapper.unmount()
  await full.fetchByStatus(undefined, 'first', true)
  expect(db.orders).toHaveBeenCalledTimes(3)
  await full.fetchByStatus(undefined, 'first')
  expect(db.orders).toHaveBeenCalledTimes(4)
  expect(full.items.value).toHaveLength(50)
  expect(full.items.value[0].items).toEqual(rows[0].items)
})

const ids = Array.from({ length: 241 }, (_, i) => 'id' + i)
it('keeps bookmark lookups bounded and ordered when the second page finishes first', async () => {
  let finish!: () => void
  const page = (ids: string[]) => ({ data: ids.map((product_id) => ({ product_id })) })
  db.products.mockImplementation(page).mockImplementationOnce(
    (ids: string[]) =>
      new Promise((resolve) => {
        finish = () => resolve(page(ids))
      }),
  )
  const read = useProducts().fetchCatalogDetails(ids, 2)
  await flushPromises()
  expect(db.products).toHaveBeenCalledTimes(2)
  finish()
  expect((await read).map((p) => p.product_id)).toEqual(ids)
  expect(db.products.mock.calls.map(([page]) => page.length)).toEqual([80, 80, 80, 1])
  for (const [, table, columns, column] of db.products.mock.calls)
    expect([table, columns, column]).toEqual(['v_products_with_colors', '*', 'product_id'])
})

it('stops after a failed pair or session change, leaving ordinary detail reads serial', async () => {
  const { fetchCatalogDetails } = useProducts()
  db.products.mockReturnValue({ data: [] }).mockReturnValueOnce({ error: Error('offline') })
  await expect(fetchCatalogDetails(ids, 2)).rejects.toThrow('offline')
  expect(db.products).toHaveBeenCalledTimes(2)
  db.products.mockClear()
  const stale = fetchCatalogDetails(ids, 2)
  resetProducts()
  await expect(stale).rejects.toThrow('Inventory session changed')
  expect(db.products).toHaveBeenCalledTimes(2)
  db.products.mockClear().mockRejectedValueOnce(Error('timeout'))
  await expect(fetchCatalogDetails(ids)).rejects.toThrow('timeout')
  expect(db.products).toHaveBeenCalledTimes(1)
})
