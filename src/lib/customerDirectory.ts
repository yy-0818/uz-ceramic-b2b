import { shallowRef } from 'vue'
import { supabase } from '@/lib/supabase'
import type { Account } from '@/composables/useAccounts'

export const customerDirectory = shallowRef<Account[]>([])
export const customerDirectoryUpdatedAt = shallowRef<string | null>(null)
let revision = 0
const pending = new Map<boolean, Promise<Account[]>>()

export function resetCustomerDirectory() {
  revision++
  pending.clear()
  customerDirectory.value = []
  customerDirectoryUpdatedAt.value = null
}
export async function invokeCustomerService<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('uzi-erp-customers', { body })
  if (error) {
    const response = (error as { context?: Response }).context
    const detail =
      response instanceof Response
        ? await response
            .clone()
            .json()
            .catch(() => null)
        : null
    throw new Error(detail?.error ?? error.message ?? '无法读取外部客户资料')
  }
  return data as T
}

/** Coalesce simultaneous requests only; each later read goes back to UziERP. */
export function readCustomerDirectory(includeArchived = false): Promise<Account[]> {
  const existing = pending.get(includeArchived)
  if (existing) return existing
  const version = revision
  const request = invokeCustomerService<{ accounts: Account[]; retrieved_at: string }>({
    action: 'list',
    includeArchived,
  })
    .then((data) => {
      if (version !== revision) return []
      if (!Array.isArray(data?.accounts)) throw new Error('外部客户资料格式错误')
      customerDirectory.value = data.accounts
      customerDirectoryUpdatedAt.value = data.retrieved_at
      return data.accounts
    })
    .finally(() => {
      if (pending.get(includeArchived) === request) pending.delete(includeArchived)
    })
  pending.set(includeArchived, request)
  return request
}
