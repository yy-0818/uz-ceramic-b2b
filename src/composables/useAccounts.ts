/**
 * 客户目录读取流水账，本地仅维护身份关联、登录邮箱和主联系选择。
 * 同时发起的目录请求合并，之后每次读取都重新请求外部来源。
 * 历史导入解析器仅保留为纯数据转换工具；身份关联仅由管理员显式同步。
 */
import { ref } from 'vue'
import { supabase } from '@/lib/supabase'
import {
  readCustomerDirectory,
  readCustomerDirectoryWithPricing,
  resetCustomerDirectory,
} from '@/lib/customerDirectory'

export type AccountType = '1_public' | '2_cash' | '3_export'
export type AccountStatus = 'active' | 'inactive'

export interface Account {
  id: string
  parent_id: string | null
  account_type: AccountType
  account_name: string
  company_name: string
  address: string
  bank: string
  bank_account: string
  mfo: string
  inn: string
  director: string
  contract_company?: string | null
  contract_no: string | null
  contract_date: string | null
  uzi_erp_customer_id: string | null
  uzi_erp_archived?: boolean
  uzi_erp_category_key?: string | null
  source?: 'ledger' | 'uzi_erp' | 'unavailable'
  last_ship?: string | null
  activity?: import('@/lib/categoryActivity').Activity
  ledger_customer_id?: number
  balance_currency?: 'USD' | 'UZS'
  balance: number
  status: AccountStatus
  is_main: boolean
  login_email?: string | null // 客户登录邮箱（迁移 0006 加）
  user_id?: string | null // 关联到 auth.users.id（迁移 0006 加）
  created_at: string
  updated_at: string
}

export interface ExcelRow {
  category: string // 类别（如 "贾汉"）
  inn: string // 税号（如 "202021513"，'-'/'0' 视为空）
  name: string // 客户名称（如 "1账户 I客户 ASM"）
  type: AccountType // 解析后已是 AccountType
  status: AccountStatus // 解析后已是 AccountStatus
  uziErpCustomerId?: string // UziERP contract_customers.id；Excel 导入时为空
}

export interface UziErpCustomerRecord {
  id: string
  category: string
  tax_number: string
  customer_name: string
  account_level: number
  is_active: boolean
}

export interface ImportPreview {
  parents: Array<{ category: string; type: AccountType; rowCount: number; existing?: boolean }>
  subs: Array<{
    category: string
    name: string
    inn: string
    type: AccountType
    status: AccountStatus
    uziErpCustomerId?: string
  }>
  groupMappings: Array<{ category: string }>
}

/** 将 UziERP contract_customers 字段映射成 B2B 子账户导入行。 */
export function parseUziErpCustomer(raw: Partial<UziErpCustomerRecord> | null | undefined): ExcelRow | null {
  if (!raw) return null
  const id = String(raw.id ?? '').trim()
  const category = String(raw.category ?? '').trim()
  const name = String(raw.customer_name ?? '').trim()
  const level = Number(raw.account_level)
  if (!id || !category || !name || ![1, 2, 3].includes(level) || typeof raw.is_active !== 'boolean') return null

  const levelType: Record<number, AccountType> = {
    1: '1_public',
    2: '2_cash',
    3: '3_export',
  }
  const taxNumber = String(raw.tax_number ?? '').trim()
  return {
    category,
    inn: ['', '-', '0', '无'].includes(taxNumber.toLowerCase()) ? '' : taxNumber,
    name,
    type: levelType[level],
    status: raw.is_active ? 'active' : 'inactive',
    uziErpCustomerId: id,
  }
}

const TYPE_MAP: Record<string, AccountType> = {
  '1账户': '1_public',
  '2账户': '2_cash',
  '3账户': '3_export',
}

/** 把 Excel 单行映射成结构化数据；不合法行返回 null */
export function parseExcelRow(raw: any): ExcelRow | null {
  const cat = String(raw['类别'] ?? raw['category'] ?? '').trim()
  const inn = String(raw['税号'] ?? raw['inn'] ?? '').trim()
  const name = String(raw['客户名称'] ?? raw['name'] ?? '').trim()
  // 兼容两种列名：「账户」 / 「账户类型」 / 「type」
  const typ = String(raw['账户类型'] ?? raw['账户'] ?? raw['type'] ?? '').trim()
  const st = String(raw['状态'] ?? raw['status'] ?? '可用').trim()
  if (!cat || !name) return null
  if (!TYPE_MAP[typ]) return null
  return {
    category: cat,
    inn: inn === '-' || inn === '0' ? '' : inn,
    name,
    type: TYPE_MAP[typ],
    status: st === '停用' ? 'inactive' : 'active',
  }
}

/** 父账号的 type = 该类别下出现最多的子类型；混合类按 1_public 兜底 */
function pickParentType(rows: ExcelRow[]): AccountType {
  const counts: Record<AccountType, number> = { '1_public': 0, '2_cash': 0, '3_export': 0 }
  for (const r of rows) {
    if (r.type in counts) counts[r.type]++
  }
  const order: AccountType[] = ['1_public', '2_cash', '3_export']
  let best: AccountType = '1_public'
  let bestN = -1
  for (const t of order) {
    if (counts[t] > bestN) {
      best = t
      bestN = counts[t]
    }
  }
  return best
}

/** 把解析后的行折叠成"父 + 子 + 映射"预览 */
export function buildImportPreview(rows: ExcelRow[]): ImportPreview {
  const byCat = new Map<string, ExcelRow[]>()
  for (const r of rows) {
    if (!byCat.has(r.category)) byCat.set(r.category, [])
    byCat.get(r.category)!.push(r)
  }
  const parents = Array.from(byCat.entries()).map(([category, rs]) => ({
    category,
    type: pickParentType(rs),
    rowCount: rs.length,
  }))
  const subs: ImportPreview['subs'] = rows.map((r) => ({
    category: r.category,
    name: r.name,
    inn: r.inn,
    type: r.type,
    status: r.status,
    uziErpCustomerId: r.uziErpCustomerId,
  }))
  const groupMappings = parents.map((p) => ({ category: p.category }))
  return { parents, subs, groupMappings }
}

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
  const fetchTree = async (includeArchived = false, sync = false, includePricing = false) => {
    const request = ++treeRequest
    loading.value = true
    error.value = null
    try {
      const snapshot = includePricing
        ? await readCustomerDirectoryWithPricing(includeArchived, sync)
        : {
            accounts: await readCustomerDirectory(includeArchived, sync),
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
      if (request === treeRequest) error.value = cause instanceof Error ? cause.message : '无法读取外部客户资料'
      throw cause
    } finally {
      if (request === treeRequest) loading.value = false
    }
  }
  const fetchSubAccounts = async (parentId: string): Promise<Account[]> => {
    const version = cacheRevision
    const accounts = await readCustomerDirectory()
    if (version !== cacheRevision) return []
    return accounts
      .filter((account) => account.parent_id === parentId && account.status === 'active')
      .sort((a, b) => Number(b.is_main) - Number(a.is_main) || a.account_name.localeCompare(b.account_name))
  }
  const listParents = async (): Promise<Account[]> => {
    const version = cacheRevision
    const accounts = await readCustomerDirectory()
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
