import { translate as msgText } from '@/lib/i18n'
import { invalidatePages } from '@/lib/pageCache'
/**
 * 客户目录读取流水账，本地仅维护身份关联、登录邮箱和主联系选择。
 * 同时发起的目录请求合并，之后每次读取都重新请求外部来源。
 */
import { ref } from 'vue'
import { supabase } from '@/lib/supabase'
import {
  readCustomerDirectory,
  readCustomerDirectoryWithPricing,
  resetCustomerDirectory,
} from '@/lib/customerDirectory'
import type { Account } from '@/types/account'

export type { Account, AccountStatus, AccountType } from '@/types/account'
// 兼容历史导入路径，解析工具可直接从 lib/accountImport 使用。
export {
  parseExcelRow,
  parseUziErpCustomer,
  buildImportPreview,
  type ExcelRow,
  type UziErpCustomerRecord,
  type ImportPreview,
} from '@/lib/accountImport'

// Identity rows remain local; all customer master attributes come from ERP.
const items = ref<Account[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
let cacheRevision = 0
let treeRequest = 0

export function resetAccounts() {
  cacheRevision++
  treeRequest++
  items.value = []
  loading.value = false
  error.value = null
  resetCustomerDirectory()
}

export function useAccounts() {
  const fetchTree = async (includeArchived = false, sync = false, includePricing = false, reuse = false) => {
    const request = ++treeRequest
    loading.value = true
    error.value = null
    try {
      const snapshot = includePricing
        ? await readCustomerDirectoryWithPricing(includeArchived, sync, reuse)
        : {
            accounts: await readCustomerDirectory(includeArchived, sync, reuse),
            pricing: null,
            exchangeRate: null,
            exchangeRates: [],
          }
      const all = snapshot.accounts
      if (request !== treeRequest)
        return { parents: [], subs: [], pricing: null, exchangeRate: null, exchangeRates: [] }
      items.value = all
      return {
        pricing: snapshot.pricing ?? null,
        exchangeRate: snapshot.exchangeRate ?? null,
        exchangeRates: snapshot.exchangeRates ?? [],
        parents: all.filter((account) => account.parent_id === null),
        subs: all.filter((account) => account.parent_id !== null),
      }
    } catch (cause) {
      if (request === treeRequest)
        error.value = cause instanceof Error ? cause.message : msgText('clientErrors.directory')
      throw cause
    } finally {
      if (request === treeRequest) loading.value = false
    }
  }
  const fetchSubAccounts = async (parentId: string): Promise<Account[]> => {
    const version = cacheRevision
    const accounts = await readCustomerDirectory(false, false, true)
    if (version !== cacheRevision) return []
    return accounts
      .filter((account) => account.parent_id === parentId && account.status === 'active')
      .sort((a, b) => Number(b.is_main) - Number(a.is_main) || a.account_name.localeCompare(b.account_name))
  }
  const listParents = async (): Promise<Account[]> => {
    const version = cacheRevision
    const accounts = await readCustomerDirectory(false, false, true)
    if (version !== cacheRevision) return []
    return accounts
      .filter((account) => !account.parent_id && account.status === 'active')
      .sort((a, b) => a.account_name.localeCompare(b.account_name))
  }
  const updateParent = async (id: string, patch: { login_email?: string | null }) => {
    const { error: failure } = await supabase
      .from('accounts')
      .update({ login_email: patch.login_email } as never)
      .eq('id', id)
    if (failure) throw new Error(failure.message)
    invalidatePages('directory')
  }
  const setMain = async (parentId: string, subId: string) => {
    const { error: failure } = await supabase.rpc(
      'set_customer_main_contact' as never,
      {
        p_parent: parentId,
        p_sub: subId,
      } as never,
    )
    if (failure) throw new Error(failure.message)
    invalidatePages('directory')
  }
  return {
    items,
    loading,
    error,
    fetchTree,
    fetchSubAccounts,
    listParents,
    updateParent,
    setMain,
    $reset: resetAccounts,
  }
}
