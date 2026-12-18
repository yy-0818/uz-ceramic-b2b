import type { Database } from '@/types/database'
import { supabase } from './supabase'

type Procedures = Database['public']['Functions']
export async function accountRpc<
  K extends
    | 'order_edit_catalog'
    | 'order_edit_history'
    | 'request_order_change'
    | 'ledger_order_status'
    | 'ledger_settings'
    | 'managed_accounts'
    | 'test_stock_catalog'
    | 'remove_managed_account'
    | 'set_test_scopes',
>(name: K, args: Procedures[K]['Args']): Promise<Procedures[K]['Returns']> {
  const { data, error } = await supabase.rpc(name, args as never)
  if (error) throw error
  return data as unknown as Procedures[K]['Returns']
}
