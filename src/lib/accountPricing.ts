export interface AccountPriceAssignment {
  id: number
  grade: string
  country: string
  table_id: number
  valid_from: string
}

export interface AccountPricing {
  customers: { account_id: string; check_mode: string | null; assignments: AccountPriceAssignment[] }[]
  codes: { code: string; grp: string }[]
  tables: { id: number; no: string }[]
  prices: { table_id: number; product: string; kind: string; value: number | string }[]
}

export interface UsdExchangeRate {
  uzsPerUsd: number
  effectiveDate: string
  fetchedAt: string
}

export interface ExchangeRate {
  currency: string
  uzsPerUnit: number
  change: number | null
  effectiveDate: string
}
