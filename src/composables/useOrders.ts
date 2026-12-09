/**
 * useOrders —— 订单 composable
 *
 * 核心能力：
 *  - 客户：拉自己的订单 + 提交新订单（生成 order_no）
 *  - 审核/财务/仓库：按状态筛选订单
 *  - 状态机更新（pending → audited → accounted → shipped）
 *
 * 状态提升到模块单例：同一页面多次进入 / 页面间共享时，数据只从 Supabase 拉取一次。
 */
import { ref, computed } from 'vue'
import { supabase } from '@/lib/supabase'
import { quotedTotal, type PriceSnapshot } from '@/lib/orderPricing'
import { invokeCustomerService } from '@/lib/customerDirectory'

export type OrderStatus = 'pending' | 'audited' | 'accounted' | 'shipped' | 'cancelled'

// Module-level singleton state
const items = ref<OrderRow[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
const fetched = ref(false)
let requestRevision = 0

/** 清除所有缓存（切换账号时调用） */
export function resetOrders() {
  requestRevision++
  items.value = []
  loading.value = false
  error.value = null
  fetched.value = false
}

export interface OrderRow {
  id: string
  order_no: string
  account_id: string
  sub_account_id: string | null
  status: OrderStatus
  remark: string | null
  created_at: string
  audited_at: string | null
  accounted_at: string | null
  shipped_at: string | null
  account?: { account_name: string; company_name: string }
  sub_account?: { id: string; account_name: string; inn: string }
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

export function useOrders() {
  const totalAmount = computed(() => items.value.reduce((s, o) => s + (o.total_amount ?? 0), 0))

  /** 客户：拉自己的订单（含子账户信息） — 委托给 fetchByStatus。
   *  fetchMine 没有 status 过滤（不像 fetchByStatus 接受 status 参数），
   *  RLS 自己决定可见范围（customer 只见自己的 account_id，admin 走 staff_all 见全部）。
   *  保留这个名字是为了不破坏现有调用点。 */
  const fetchMine = async () => fetchByStatus(undefined)

  /** 员工：按状态拉所有订单 */
  const fetchByStatus = async (status?: OrderStatus) => {
    const revision = ++requestRevision
    loading.value = true
    error.value = null
    let q = supabase
      .from('orders')
      .select(
        '*, account:accounts!orders_account_id_fkey(account_name, company_name), sub_account:accounts!orders_sub_account_id_fkey(id, account_name, inn), items:order_items(*, product:products(model, category, conversion_rate))',
      )
      .order('created_at', { ascending: false })
    if (status) q = q.eq('status', status)
    const { data, error: e } = await q
    if (revision !== requestRevision) return []
    loading.value = false
    if (e) {
      // 错误也要标 fetched=true — 否则 UI 会一直卡在 skeleton
      // 错误原因在 error.value 里，下游可以渲染
      error.value = e.message
      fetched.value = true
      return []
    }
    items.value = (data ?? []).map(decorateOrder)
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
    const revision = ++requestRevision
    loading.value = true
    error.value = null
    const { data, error: e } = await supabase
      .from('orders')
      .select(
        '*, account:accounts!orders_account_id_fkey(account_name, company_name), sub_account:accounts!orders_sub_account_id_fkey(id, account_name, inn), items:order_items(*, product:products(model, category, conversion_rate))',
      )
      .eq('id', id)
      .maybeSingle()
    if (revision !== requestRevision) return null
    loading.value = false
    if (e) {
      error.value = e.message
      fetched.value = true
      return null
    }
    fetched.value = true
    if (!data) return null
    return decorateOrder(data)
  }

  /** 计算总金额 + 装入 OrderRow */
  const decorateOrder = (o: any): OrderRow => ({
    ...o,
    account: o.customer_snapshot?.account ?? o.account,
    sub_account: o.customer_snapshot?.sub_account ?? o.sub_account,
    total_amount: quotedTotal(o.items),
  })

  /** 外部客户服务重新校验客户状态，并在数据库事务内创建订单、明细与客户快照。 */
  const submit = async (
    accountId: string,
    cartItems: CartItemForSubmit[],
    remark: string | null = null,
    subAccountId: string | null = null,
    country = '',
  ): Promise<OrderRow> => {
    if (cartItems.length === 0) throw new Error('购物车为空')

    const { order } = await invokeCustomerService<{ order: OrderRow }>({
      action: 'create-order',
      accountId,
      subAccountId,
      country,
      items: cartItems.map((item) => ({
        product_id: item.product_id,
        boxes: item.boxes,
        stock_level: item.stock_level ?? 1,
        color_code: item.color_code ?? null,
      })),
      remark,
    })
    return decorateOrder(order)
  }

  /**
   * 状态机转移
   * 由数据库触发器负责校验合法性 + 写入日志 + 扣减库存
   */
  const transition = async (orderId: string, to: OrderStatus, note?: string) => {
    const patch: any = { status: to }
    // 标记执行人
    if (to === 'audited') patch.audited_by = (await supabase.auth.getUser()).data.user?.id
    if (to === 'accounted') patch.accounted_by = (await supabase.auth.getUser()).data.user?.id
    if (to === 'shipped') patch.shipped_by = (await supabase.auth.getUser()).data.user?.id

    // Supabase v2 类型在 Update 含可选字段时与 Partial<Row> 兼容性有限，此处做一次明确断言

    const { error: e } = await (supabase.from('orders') as any).update(patch).eq('id', orderId)
    if (e) throw e
  }

  /** 审核员改价（更新 order_items.unit_price） */
  const updateItemPrice = async (itemId: string, unitPrice: number) => {
    const { error: e } = await (supabase.from('order_items') as any).update({ unit_price: unitPrice }).eq('id', itemId)
    if (e) throw e
  }

  /** 审核员改量（更新 order_items.boxes） */
  const updateItemBoxes = async (itemId: string, boxes: number) => {
    if (boxes <= 0) throw new Error('箱数必须 > 0')

    const { error: e } = await (supabase.from('order_items') as any).update({ boxes }).eq('id', itemId)
    if (e) throw e
  }

  return {
    items,
    loading,
    error,
    totalAmount,
    fetched,
    fetchMine,
    fetchByStatus,
    fetchById,
    submit,
    transition,
    updateItemPrice,
    updateItemBoxes,
    $reset: resetOrders,
  }
}
