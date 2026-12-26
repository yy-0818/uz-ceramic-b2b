import { invokeCustomerService } from './customerDirectory'
import type { Query, Result } from './financeHistory'
import type { GridRule } from './salesGrid'

export async function readSalesGrid(query: Query, rule: GridRule, signal?: AbortSignal) {
  const result = await invokeCustomerService<Result & { grid?: boolean }>(
    {
      action: 'history',
      ...query,
      mode: 'sales',
      salesGrid: rule,
    },
    signal,
  )
  // Pre-grid Edge returns a sales-only page. Missing RPC returns { grid: false }.
  if (result.grid === false || (result.grid === undefined && Array.isArray(result.rows))) return
  if (
    result.grid !== true ||
    !Array.isArray(result.rows) ||
    result.rows.length > 25 ||
    typeof result.more !== 'boolean' ||
    (!result.rows.length && result.more)
  )
    throw Error('Invalid sales page')
  return result
}
