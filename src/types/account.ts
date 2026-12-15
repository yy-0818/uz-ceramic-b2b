import type { Database } from './database'

export type { AccountType, AccountStatus } from './database'

export interface Activity {
  as_of: string
  sale_days: number
  sales_usd: number
  receipts_usd: number
  last_sale: string | null
}

type AccountRow = Database['public']['Tables']['accounts']['Row']
type DirectoryFields = 'uzi_erp_archived' | 'uzi_erp_category_key'

/** 客户目录按可见范围返回本地身份字段，并补充流水账实时属性。 */
export interface Account extends Omit<AccountRow, DirectoryFields>, Partial<Pick<AccountRow, DirectoryFields>> {
  contract_company?: string | null
  source?: 'ledger' | 'uzi_erp' | 'unavailable'
  last_ship?: string | null
  activity?: Activity
  can_view_balance?: boolean
  can_view_prices?: boolean
  ledger_customer_id?: number
  balance_currency?: 'USD' | 'UZS'
  login_email?: string | null
  user_id?: string | null
}
