import { FunctionRegion } from '@supabase/supabase-js'
import { pageRead, invalidatePages } from '@/lib/pageCache'
import { shallowRef } from 'vue'
import { supabase } from '@/lib/supabase'
import type { AccountPricing, ExchangeRate, UsdExchangeRate } from '@/lib/accountPricing'
import type { Account } from '@/types/account'

export const customerDirectory = shallowRef<Account[]>([])
export const customerDirectoryUpdatedAt = shallowRef<string | null>(null)
let revision = 0
let requestSequence = 0
let appliedSequence = 0
interface DirectorySnapshot {
  accounts: Account[]
  retrieved_at: string
  pricing?: AccountPricing | null
  exchangeRates?: ExchangeRate[]
  exchangeRate?: UsdExchangeRate | null
}
const pending = new Map<string, { snapshot: Promise<DirectorySnapshot>; accounts: Promise<Account[]> }>()

export function resetCustomerDirectory() {
  invalidatePages('directory')
  revision++
  pending.clear()
  customerDirectory.value = []
  customerDirectoryUpdatedAt.value = null
}
export async function invokeCustomerService<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('uzi-erp-customers', {
    body,
    ...(body.action === 'login-hint' || (body.action === 'list' && body.loginOnly === true)
      ? { region: FunctionRegion.EuCentral1 }
      : {}),
  })
  if (error) {
    if (error.name === 'FunctionsFetchError') {
      throw new Error(
        body.action === 'create-order'
          ? '未收到订单提交结果，请先在订单列表中核对，避免重复提交。'
          : '未收到客户服务响应，请检查网络连接后重试。',
      )
    }
    const response = (error as { context?: Response }).context
    const detail =
      response instanceof Response
        ? await response
            .clone()
            .json()
            .catch(() => null)
        : null
    const message = detail?.error ?? error.message ?? '无法读取外部客户资料'
    // Older deployed functions use this legacy message for every unknown action.
    // A new pricing page cannot fix that server mismatch by refreshing itself.
    if (
      ['quote', 'price-config', 'save-price-links'].includes(String(body.action)) &&
      message === '客户资料已改为外部读取，请刷新页面使用最新版本'
    ) {
      throw new Error(
        '价格后台尚未更新：当前服务不支持价格查询或映射。需要应用价格数据库迁移并部署 uzi-erp-customers；刷新页面无法解决。客户资料仍由外部系统读取。',
      )
    }
    throw new Error(message)
  }
  return data as T
}

/** Auth and explicit refreshes always read Ledger. Navigation can reuse a recent snapshot. */
export function readCustomerDirectory(includeArchived = false, sync = false, reuse = false): Promise<Account[]> {
  return requestCustomerDirectory(includeArchived, sync, false, reuse).accounts
}

export function readCustomerDirectoryWithPricing(includeArchived: boolean, sync: boolean, reuse = false) {
  return requestCustomerDirectory(includeArchived, sync, true, reuse).snapshot
}

function requestCustomerDirectory(includeArchived: boolean, sync: boolean, includePricing: boolean, reuse: boolean) {
  const key = `${includeArchived}:${sync}:${includePricing}`
  const existing = pending.get(key)
  if (existing) return existing
  const version = revision
  const sequence = ++requestSequence
  if (sync) invalidatePages('directory', 'prices', 'balances', 'children')
  else if (!reuse) invalidatePages('directory')
  const request = pageRead(
    'directory:' + includeArchived + ':' + includePricing,
    120000,
    async () => {
      const response = await invokeCustomerService<DirectorySnapshot>({
        action: sync ? 'sync' : 'list',
        includeArchived,
        ...(includePricing ? { includePricing } : {}),
      })
      if (!Array.isArray(response?.accounts)) throw new Error('外部客户资料格式错误')
      return response
    },
    sync || !reuse,
  )
    .then((data) => {
      if (version !== revision) return { accounts: [], retrieved_at: '' }
      if (sequence >= appliedSequence) {
        appliedSequence = sequence
        customerDirectory.value = data.accounts
        customerDirectoryUpdatedAt.value = data.retrieved_at
      }
      return data
    })
    .finally(() => {
      if (pending.get(key) === entry) pending.delete(key)
    })
  const entry = {
    snapshot: request,
    get accounts() {
      return (accountsRequest ??= request.then((data) => data.accounts))
    },
  }
  let accountsRequest: Promise<Account[]> | undefined
  pending.set(key, entry)
  return entry
}
