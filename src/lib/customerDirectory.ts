import { translate as msgText } from '@/lib/i18n'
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
export async function invokeCustomerService<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const started = body.salesGrid && typeof performance !== 'undefined' ? performance.now() : undefined
  const {
    data,
    error,
    response: raw,
  } = await supabase.functions.invoke('uzi-erp-customers', {
    body,
    ...(signal ? { signal } : {}),
    ...(body.action === 'list' && body.loginOnly === true ? { region: FunctionRegion.EuCentral1 } : {}),
  })
  if (started !== undefined && raw?.headers && typeof performance.measure === 'function') {
    // Numeric spans only. No document numbers, customer IDs or query values in the timeline.
    const stages = Object.fromEntries(
      Array.from((raw.headers.get('Server-Timing') ?? '').matchAll(/(\w+);dur=(\d+)/g), (m) => [m[1], Number(m[2])]),
    )
    const end = performance.now()
    if (stages.handler != null) {
      try {
        performance.clearMeasures('tileport.sales.grid')
        performance.measure('tileport.sales.grid', {
          start: started,
          end,
          detail: { ...stages, outsideHandlerMs: Math.max(0, end - started - stages.handler) },
        })
      } catch {
        /* Older browsers lack User Timing Level 3. */
      }
    }
  }
  if (error) {
    if (error.name === 'FunctionsFetchError') {
      throw new Error(
        body.action === 'create-order' ? msgText('clientErrors.unknownOrder') : msgText('clientErrors.connection'),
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
    const message = detail?.error ?? error.message ?? msgText('clientErrors.directory')
    // Older deployed functions use this legacy message for every unknown action.
    // A new pricing page cannot fix that server mismatch by refreshing itself.
    if (
      ['quote', 'price-config', 'save-price-links'].includes(String(body.action)) &&
      message === '客户资料已改为外部读取，请刷新页面使用最新版本'
    ) {
      throw new Error(msgText('clientErrors.pricing'))
    }
    throw Object.assign(new Error(message), { code: detail?.code })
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
      if (!Array.isArray(response?.accounts)) throw new Error(msgText('clientErrors.invalid'))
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
