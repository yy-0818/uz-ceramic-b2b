import { shallowRef } from 'vue'
import { supabase } from '@/lib/supabase'
import type { Account } from '@/composables/useAccounts'

export const customerDirectory = shallowRef<Account[]>([])
export const customerDirectoryUpdatedAt = shallowRef<string | null>(null)
let revision = 0
let requestSequence = 0
let appliedSequence = 0
const pending = new Map<string, Promise<Account[]>>()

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
export function readCustomerDirectory(includeArchived = false, sync = false): Promise<Account[]> {
  const key = `${includeArchived}:${sync}`
  const existing = pending.get(key)
  if (existing) return existing
  const version = revision
  const sequence = ++requestSequence
  const request = invokeCustomerService<{ accounts: Account[]; retrieved_at: string }>({
    action: sync ? 'sync' : 'list',
    includeArchived,
  })
    .then((data) => {
      if (version !== revision) return []
      if (!Array.isArray(data?.accounts)) throw new Error('外部客户资料格式错误')
      if (sequence >= appliedSequence) {
        appliedSequence = sequence
        customerDirectory.value = data.accounts
        customerDirectoryUpdatedAt.value = data.retrieved_at
      }
      return data.accounts
    })
    .finally(() => {
      if (pending.get(key) === request) pending.delete(key)
    })
  pending.set(key, request)
  return request
}
