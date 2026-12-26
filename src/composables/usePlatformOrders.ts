import { onScopeDispose, ref, watch } from 'vue'
import { supabase } from '@/lib/supabase'
import { oc, lane } from '@/lib/orderCenter'
import { historyStatus } from '@/lib/orderProgress'
import { useOrders, type OrderRow } from './useOrders'
import { useAuth } from './useAuth'

type Filters = { p_query: string; p_start: string | null; p_end: string | null; p_lane: string; p_status: string }
type Page = { ids: string[]; total: number; counts: { review: number; follow: number; ship: number } }
const emptyCounts = () => ({ review: 0, follow: 0, ship: 0 })

export function usePlatformOrders(filters: () => Filters | null) {
  const login = useAuth()
  const api = useOrders(() => login.role.value === 'customer' && !!login.account.value?.parent_id)
  const { items, fetched, hasMore, loading, error } = api
  const total = ref(0)
  const counts = ref(emptyCounts())
  const delayed = ref(false)
  const exporting = ref(false)
  const exported = ref(0)
  let revision = 0
  let searchTimer: ReturnType<typeof setTimeout>
  let slowTimer: ReturnType<typeof setTimeout>

  function invalidate() {
    clearTimeout(searchTimer)
    clearTimeout(slowTimer)
    delayed.value = false
    revision++
  }
  onScopeDispose(invalidate)

  async function readPage(query: Filters, cursor: OrderRow | undefined, limit: number, token: number) {
    const result = await supabase.rpc(
      'platform_order_page' as never,
      {
        ...query,
        p_before: cursor?.created_at ?? null,
        p_id: cursor?.id ?? null,
        p_limit: limit,
      } as never,
    )
    if (token !== revision) throw Error('Stale order page')
    // During staggered rollouts only a missing RPC permits the previous RLS-scoped reader.
    if (result.error?.code === 'PGRST202' && result.error.message.includes('platform_order_page')) {
      const legacy = useOrders(() => login.role.value === 'customer' && !!login.account.value?.parent_id)
      const rows: OrderRow[] = []
      const counts = emptyCounts()
      const term = query.p_query.toLowerCase()
      const compact = term.replaceAll('-', '')
      const dates = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' })
      let total = 0
      let after = !cursor
      do {
        await legacy.fetchByStatus(undefined, legacy.items.value.length ? 'more' : 'first', false, true)
        if (legacy.error.value || token !== revision) throw Error('Unavailable order page')
      } while (legacy.hasMore.value)
      for (const row of legacy.items.value) {
        const day = dates.format(new Date(row.created_at))
        if ((query.p_start && day < query.p_start) || (query.p_end && day > query.p_end)) continue
        const stage = historyStatus(row)
        if (query.p_status !== 'all' && query.p_status !== (stage === 'audited' ? 'pending' : stage)) continue
        const progress = row.ledger_progress
        if (
          term &&
          !(compact && row.order_no.toLowerCase().replaceAll('-', '').includes(compact)) &&
          ![
            row.order_no,
            row.truck_no,
            row.customer_snapshot?.truck_no,
            progress?.number,
            progress?.doc,
            progress?.status ?? row.status,
            row.account?.account_name,
            row.account?.company_name,
            row.account?.inn,
            row.sub_account?.account_name,
            row.sub_account?.company_name,
            row.sub_account?.inn,
            ...(row.items ?? []).map((item) => item.product?.model),
          ].some((v) => v?.toLowerCase().includes(term))
        )
          continue
        const queue = lane(row)
        if (queue === 'review' || queue === 'follow' || queue === 'ship') counts[queue]++
        if (query.p_lane && query.p_lane !== queue) continue
        total++
        if (after && rows.length < limit) rows.push(row)
        if (row.id === cursor?.id) after = true
      }
      if (!after) throw Error('Order selection changed')
      return { rows, counts, total, ids: rows.map((row) => row.id) }
    }
    const page = result.data as Page | null
    if (
      token !== revision ||
      result.error ||
      !page?.counts ||
      !Number.isSafeInteger(page.total) ||
      page.total < 0 ||
      !Array.isArray(page.ids) ||
      page.ids.length > limit ||
      new Set(page.ids).size !== page.ids.length
    )
      throw Error('Unavailable order page')
    const rows = await api.fetchSelection(page.ids)
    if (
      token !== revision ||
      rows.some((row) => {
        const stage = historyStatus(row)
        return (
          (query.p_status !== 'all' && query.p_status !== (stage === 'audited' ? 'pending' : stage)) ||
          (query.p_lane && query.p_lane !== lane(row))
        )
      })
    )
      throw Error('Order filters changed')
    return { ...page, rows }
  }

  async function refresh(more = false) {
    const query = filters()
    if (!query || (more && (!hasMore.value || loading.value))) return
    invalidate()
    const token = revision
    error.value = null
    if (query.p_start && query.p_end && query.p_start > query.p_end) {
      error.value = oc('dates')
      loading.value = false
      return
    }
    loading.value = true
    slowTimer = setTimeout(() => {
      delayed.value = true
    }, 8000)
    try {
      const previous = more ? items.value : []
      const page = await readPage(query, previous.at(-1), 50, token)
      if (token !== revision) return
      if (
        (more && page.total !== total.value) ||
        page.rows.length !== Math.min(50, page.total - previous.length) ||
        previous.some((row) => page.ids.includes(row.id))
      )
        throw Error('Page changed')
      items.value = [...previous, ...page.rows]
      total.value = page.total
      counts.value = page.counts
      hasMore.value = items.value.length < total.value
    } catch {
      if (token === revision) error.value = oc('failed')
    } finally {
      if (token === revision) {
        clearTimeout(slowTimer)
        delayed.value = false
        fetched.value = true
        loading.value = false
      }
    }
  }

  watch(
    [filters, () => login.appUser.value, () => login.account.value],
    ([query], [previous]) => {
      invalidate()
      items.value = []
      total.value = 0
      counts.value = emptyCounts()
      fetched.value = hasMore.value = false
      error.value = null
      loading.value = !!query
      if (!query) return
      if (query.p_query && query.p_query !== previous?.p_query) searchTimer = setTimeout(refresh, 220)
      else void refresh()
    },
    { flush: 'sync' },
  )

  async function collectCsv(format: (rows: OrderRow[]) => string) {
    const token = revision
    const query = filters()
    if (exporting.value || !query || loading.value || error.value || !total.value) return
    exporting.value = true
    exported.value = 0
    const expected = total.value
    const seen = new Set<string>()
    const chunks: string[] = []
    let cursor: OrderRow | undefined
    try {
      while (seen.size < expected) {
        const page = await readPage(query, cursor, 100, token)
        if (token !== revision || page.total !== expected || page.rows.length !== Math.min(100, expected - seen.size))
          throw Error('Export changed')
        for (const id of page.ids) {
          if (seen.has(id)) throw Error('Duplicate order')
          seen.add(id)
        }
        chunks.push(format(page.rows))
        exported.value = seen.size
        cursor = page.rows.at(-1)
      }
      return chunks
    } finally {
      exporting.value = false
    }
  }
  return { items, loading, error, hasMore, fetched, total, counts, delayed, refresh, collectCsv, exporting, exported }
}
