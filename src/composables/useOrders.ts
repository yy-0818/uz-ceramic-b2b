import { translate as msgText } from '@/lib/i18n'
import { historyFilter } from '@/lib/orderProgress'
import { pageRead, invalidatePages } from '@/lib/pageCache'
/**
 * useOrders —— 订单 composable
 *
 * 核心能力：
 *  - 客户：拉自己的订单 + 提交新订单（生成 order_no）
 *  - 财务/仓库：按状态筛选订单
 *  - 状态机更新（pending → accounted → shipped）
 *
 * 各页面独立查询，账号切换统一失效。
 */
import { ref, computed, watch, getCurrentScope } from 'vue'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import { quotedTotal, type PriceSnapshot } from '@/lib/orderPricing'
import { invokeCustomerService } from '@/lib/customerDirectory'
import type { DeskRefreshBatch } from './useDeskRefresh'

/** audited 仅用于读取历史订单，新流程不再生成。 */
export type OrderStatus = 'pending' | 'audited' | 'accounted' | 'shipped' | 'cancelled'

const epoch = ref(0)
export function resetOrders() {
  invalidatePages('orders')
  epoch.value++
}

export interface OrderRow {
  id: string
  parent_review?: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'not_required'
  truck_no?: string | null
  customer_snapshot?: { truck_no?: string; ledger_customer_id?: number }
  order_no: string
  account_id: string
  sub_account_id: string | null
  ledger_progress?: {
    status: OrderStatus
    revision: number
    review?: string
    number?: string
    doc?: string
    invoice?: 'invoicing' | 'signing' | 'signed'
    accounted_at?: string
    shipped_at?: string
    cancelled_by?: string
  }
  status: OrderStatus
  remark: string | null
  created_at: string
  accounted_at: string | null
  shipped_at: string | null
  account?: { account_name: string; company_name: string; inn?: string }
  sub_account?: { id: string; account_name: string; inn: string; company_name?: string | null }
  items?: OrderItemRow[]
  total_amount?: number | null
  currency?: 'USD' | 'UZS'
}

export interface OrderItemRow {
  id: string
  product_id: string
  boxes: number
  m2_per_box: number
  m2_total: number
  unit_price: number | null
  line_total: number | null
  price_basis?: 'm2' | 'box'
  price_snapshot?: PriceSnapshot | null
  color_code?: string | null
  stock_level: 1 | 2
  remark: string | null
  product?: { model: string; category: string; conversion_rate: number }
}

export interface CartItemForSubmit {
  product_id: string
  model: string
  boxes: number
  conversion_rate: number
  /** 1 表示从 stock_level_1 扣，2 表示从 stock_level_2 扣；默认 1 */
  stock_level?: 1 | 2
  /** 色号（可选；前端按 (product, color, level) 行存储时必传） */
  color_code?: string
}

export function useOrders(childSession: () => boolean = () => false) {
  const readOrders = () =>
    childSession()
      ? (supabase.from('child_orders' as never).select('*') as unknown as ReturnType<typeof normalOrders>)
      : normalOrders()
  const normalOrders = () =>
    supabase
      .from('orders')
      .select(
        '*, account:accounts!orders_account_id_fkey(account_name, company_name, inn), sub_account:accounts!orders_sub_account_id_fkey(id, account_name, inn), items:order_items(*, product:products(model, category, conversion_rate))',
      )
  const items = ref<OrderRow[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const fetched = ref(false)
  const hasMore = ref(false)
  let requestRevision = 0
  let detailRevision = 0
  const detailLoading = ref(false)
  const detailError = ref<string | null>(null)

  if (getCurrentScope())
    watch(
      epoch,
      () => {
        requestRevision++
        detailRevision++
        detailLoading.value = false
        detailError.value = null
        items.value = []
        loading.value = false
        hasMore.value = false
        fetched.value = false
        error.value = null
      },
      { flush: 'sync' },
    )

  const totalAmount = computed(() => items.value.reduce((s, o) => s + (o.total_amount ?? 0), 0))

  /** 客户：拉自己的订单（含子账户信息） — 委托给 fetchByStatus。
   *  fetchMine 没有 status 过滤（不像 fetchByStatus 接受 status 参数），
   *  RLS 自己决定可见范围（customer 只见自己的 account_id，admin 走 staff_all 见全部）。
   *  保留这个名字是为了不破坏现有调用点。 */
  const fetchMine = async () => fetchByStatus(undefined)

  /** 员工：按状态拉所有订单 */
  const fetchByStatus = async (
    status?: OrderStatus | 'issued' | readonly OrderStatus[],
    page?: 'first' | 'more',
    reviewedOnly = false,
    force = false,
    workspace?: { batch?: DeskRefreshBatch; adminRecent: boolean },
  ) => {
    const session = epoch.value
    const revision = ++requestRevision
    loading.value = true
    error.value = null
    if (page === 'first' && !force) {
      items.value = []
      fetched.value = false
      hasMore.value = false
    }
    const child = childSession()
    const summary = workspace?.adminRecent && !child && force && page === 'first' && !status && !reviewedOnly
    const key = 'orders:' + JSON.stringify([child, status, page, reviewedOnly])
    const read = async () => {
      // The admin card displays at most ten orders. Keep snapshots and ledger overrides for its labels.
      const source = summary
        ? supabase
            .from('orders')
            .select(
              'id, order_no, created_at, status, parent_review, ledger_progress, accounted_at, shipped_at, customer_snapshot, account:accounts!orders_account_id_fkey(account_name)',
            )
        : readOrders()
      let q = source.order('created_at', { ascending: false })
      if (reviewedOnly) q = q.neq('parent_review', 'pending')
      if (page) {
        const cursor = page === 'more' ? items.value.at(-1) : undefined
        if (cursor)
          q = q.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
        q = q.order('id', { ascending: false }).limit(summary ? 10 : 51)
      }
      if (status) {
        const values = (typeof status === 'string' ? [status] : status).join(',')
        q = q.or(
          page
            ? historyFilter(values)
            : `ledger_progress->>status.in.(${values}),and(ledger_progress.is.null,status.in.(${values}))`,
        )
      }
      const result = await q
      if (result.error) throw result.error
      return result.data
    }
    const request = () => {
      if (page === 'more') return read()
      const scope = key + (summary ? ':admin-recent' : ':full')
      const batch = force && page === 'first' ? workspace?.batch : undefined
      const batchKey = session + ':' + scope
      const shared = batch?.get(batchKey)
      if (shared) return shared as ReturnType<typeof read>
      // A refreshed summary cannot satisfy a later full list read or leave its old page cached.
      if (summary) invalidatePages(key)
      const pending = pageRead(scope, 30000, read, force)
      batch?.set(batchKey, pending)
      return pending
    }
    const { data, error: e } = await request()
      .then((data) => ({ data, error: null }))
      .catch((error: Error) => ({ data: null, error }))
    if (session !== epoch.value || revision !== requestRevision) return []
    loading.value = false
    if (e) {
      // 错误也要标 fetched=true — 否则 UI 会一直卡在 skeleton
      // 错误原因在 error.value 里，下游可以渲染
      error.value = e.message
      fetched.value = true
      return []
    }
    const rows = data ?? []
    hasMore.value = !!page && rows.length > 50
    const incoming = (page ? rows.slice(0, 50) : rows).map(decorateOrder)
    items.value = page === 'more' ? [...items.value, ...incoming] : incoming
    fetched.value = true
    return items.value
  }

  /**
   * 按 ID 拉取单个订单（含 account / sub_account / items / product）
   * - 不依赖 items 单例，避免「跳详情页时 items 没装」导致的
   *   "订单不存在"
   * - 返回 OrderRow 或 null（RLS 拒绝时也是 null）
   * - 不会覆盖 items 单例（详情页只关心自己）
   */
  const fetchById = async (id: string): Promise<OrderRow | null> => {
    const session = epoch.value
    const revision = ++detailRevision
    detailLoading.value = true
    detailError.value = null
    const { data, error: e } = await readOrders().eq('id', id).maybeSingle()
    if (session !== epoch.value || revision !== detailRevision) return null
    detailLoading.value = false
    if (e) {
      detailError.value = e.message
      return null
    }
    if (!data) return null
    return decorateOrder(data)
  }

  /** 计算总金额 + 装入 OrderRow */
  const decorateOrder = (o: any): OrderRow => ({
    ...o,
    ...(o.ledger_progress
      ? {
          parent_review: o.ledger_progress.cancelled_by ? 'cancelled' : (o.ledger_progress.review ?? o.parent_review),
          status: o.status === 'cancelled' ? 'cancelled' : (o.ledger_progress.status ?? o.status),
          accounted_at: o.ledger_progress.accounted_at ?? null,
          shipped_at: o.ledger_progress.shipped_at ?? o.shipped_at,
        }
      : {}),
    account: o.customer_snapshot?.account ? { ...o.account, ...o.customer_snapshot.account } : o.account,
    sub_account: o.customer_snapshot?.sub_account ?? o.sub_account,
    total_amount: quotedTotal(o.items),
  })

  async function fetchSelection(ids: string[]): Promise<OrderRow[]> {
    if (!ids.length) return []
    const session = epoch.value
    const { data, error } = await readOrders().in('id', ids)
    if (session !== epoch.value || error || !data) throw Error('Order selection unavailable')
    const rows = new Map(data.map(decorateOrder).map((row) => [row.id, row] as const))
    return ids.map((id) => {
      const order = rows.get(id)
      if (!order) throw Error('Order selection changed')
      return order
    })
  }

  /** 外部客户服务重新校验客户状态，并在数据库事务内创建订单、明细与客户快照。 */
  const submit = async (
    accountId: string,
    cartItems: CartItemForSubmit[],
    remark: string | null = null,
    subAccountId: string | null = null,
    country = '',
    confirmation?: {
      duplicateOf?: string
      truckNo: string
      operationId: string
      expected: unknown[]
      sitePrice?: boolean
    },
  ): Promise<OrderRow> => {
    if (cartItems.length === 0) throw new Error(msgText('clientErrors.emptyCart'))

    const { order } = await invokeCustomerService<{ order: OrderRow }>({
      action: 'create-order',
      ...confirmation,
      accountId,
      subAccountId,
      country,
      items: cartItems.map((item) => ({
        product_id: item.product_id,
        boxes: item.boxes,
        stock_level: item.stock_level ?? 1,
        color_code: item.color_code || null,
      })),
      remark,
    })
    invalidatePages('orders', 'inventory', 'balances')
    return decorateOrder(order)
  }

  /**
   * 状态机转移
   * 由数据库触发器负责校验合法性 + 写入日志 + 扣减库存
   */
  const transition = async (orderId: string, to: Exclude<OrderStatus, 'audited'>) => {
    const patch: { status: OrderStatus; accounted_by?: string; shipped_by?: string } = { status: to }
    const { t } = useI18n()
    if (to === 'accounted' || to === 'shipped') {
      const { data, error } = await supabase.auth.getUser()
      if (error || !data.user) throw Error(t('feedback.failed'))
      if (to === 'accounted') patch.accounted_by = data.user.id
      else patch.shipped_by = data.user.id
    }
    const expected = to === 'shipped' ? ['accounted'] : ['pending', 'audited']
    const { data, error: e } = await (supabase.from('orders') as any)
      .update(patch)
      .eq('id', orderId)
      .in('status', expected)
      .select('id')
      .maybeSingle()
    if (e) {
      const code = String(e.message).split(' ')[0]
      if (code === 'RECEIVABLE_MISMATCH') throw Error(t('finance.mismatch'))
      if (code === 'STOCK_SHORTAGE') throw Error(t('warehouse.shortage'))
      if (code === 'STOCK_UNKNOWN') throw Error(t('warehouse.unknown'))
      if (code === 'SHIPPING_SCOPE_REQUIRED') throw Error(t('warehouse.scope'))
      throw e
    }
    invalidatePages('orders', 'inventory', 'balances')
    if (!data) throw Error(t('warehouse.stale'))
  }

  return {
    items,
    loading,
    error,
    totalAmount,
    hasMore,
    fetched,
    fetchMine,
    fetchSelection,
    fetchByStatus,
    fetchById,
    detailLoading,
    detailError,
    submit,
    transition,
    $reset: resetOrders,
  }
}
