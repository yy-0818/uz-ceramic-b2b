import type { Database } from '@/types/database'
import { supabase } from './supabase'

// The hand-maintained Supabase schema omits Relationships on legacy tables.
// Limit the adapter to the two new explicitly typed public procedures.
type Procedures = Pick<Database['public']['Functions'], 'record_order_entry' | 'order_request_result'>
type OrderClient = {
  rpc<K extends keyof Procedures>(
    name: K,
    args: Procedures[K]['Args'],
  ): PromiseLike<{
    data: Procedures[K]['Returns'] | null
    error: { message: string } | null
  }>
}

export const orderRpc = supabase as unknown as OrderClient
