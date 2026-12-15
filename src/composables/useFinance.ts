import { invalidatePages } from '@/lib/pageCache'
/**
 * useFinance —— 财务记账流水（伪资金流）
 *
 * 业务（仅"登记"，不接真实通道）：
 *  - 财务对 待记账状态的订单，登记 debit（客户欠款）
 *  - 收款后登记 credit（实际到账）
 *  - 所有流水写入 finance_ledger
 *
 * 状态提升到模块单例：entries 只从后端拉取一次。
 */
import { orderRpc } from '@/lib/orderRpc'
import { operationId } from '@/lib/orderIntent'
import { ref } from 'vue'
import { supabase } from '@/lib/supabase'

export interface LedgerEntry {
  id: string
  order_id: string
  account_id: string
  direction: 'debit' | 'credit'
  amount: number
  currency: string
  memo: string | null
  recorded_by: string | null
  recorded_at: string
  order?: { order_no: string; status: string }
}

// Module-level singleton state
const entries = ref<LedgerEntry[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
const fetched = ref(false)
let requestRevision = 0

/** 清除所有缓存（切换账号时调用） */
export function resetFinance() {
  requestRevision++
  entries.value = []
  loading.value = false
  error.value = null
  fetched.value = false
}

export function useFinance() {
  /** 拉某订单的流水 */
  const fetchByOrder = async (orderId: string) => {
    const revision = ++requestRevision
    error.value = null
    entries.value = []
    loading.value = true
    const { data, error: e } = await supabase
      .from('finance_ledger')
      .select('*, order:orders(order_no, status)')
      .eq('order_id', orderId)
      .order('recorded_at', { ascending: false })
    if (revision !== requestRevision) return []
    if (e) {
      error.value = e.message
      loading.value = false
      return []
    }
    entries.value = (data ?? []) as LedgerEntry[]
    loading.value = false
    fetched.value = true
    return entries.value
  }

  /** 拉某账户的流水 */
  const fetchByAccount = async (accountId: string) => {
    const revision = ++requestRevision
    error.value = null
    entries.value = []
    loading.value = true
    const { data, error: e } = await supabase
      .from('finance_ledger')
      .select('*, order:orders(order_no, status)')
      .eq('account_id', accountId)
      .order('recorded_at', { ascending: false })
    if (revision !== requestRevision) return []
    if (e) {
      error.value = e.message
      loading.value = false
      return []
    }
    entries.value = (data ?? []) as LedgerEntry[]
    loading.value = false
    fetched.value = true
    return entries.value
  }

  /** 登记一笔流水 */
  const record = async (input: {
    order_id: string
    account_id: string
    direction: 'debit' | 'credit'
    amount: number
    currency?: string
    memo?: string | null
  }) => {
    const { data: user, error } = await supabase.auth.getUser()
    if (error || !user.user) throw error ?? Error('AUTH_REQUIRED')
    const key = 'finance:' + (await operationId('entry', user.user.id, input))
    const id = sessionStorage.getItem(key) ?? crypto.randomUUID()
    sessionStorage.setItem(key, id)
    const { data, error: failure } = await orderRpc.rpc('record_order_entry', {
      p_id: id,
      p_order: input.order_id,
      p_account: input.account_id,
      p_direction: input.direction,
      p_amount: input.amount,
      p_currency: input.currency ?? 'UZS',
      p_memo: input.memo ?? null,
    })
    if (failure || data !== id) throw failure ?? Error('ENTRY_UNCONFIRMED')
    invalidatePages('balances', 'orders')
    sessionStorage.removeItem(key)
  }

  /** 计算订单净收支 */
  const netAmount = (orderId: string) =>
    entries.value
      .filter((x) => x.order_id === orderId)
      .reduce((s, x) => s + (x.direction === 'credit' ? x.amount : -x.amount), 0)

  return { entries, loading, error, fetched, fetchByOrder, fetchByAccount, record, netAmount, $reset: resetFinance }
}
