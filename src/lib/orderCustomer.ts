import { computed } from 'vue'
import type { OrderRow } from '@/composables/useOrders'
import { customerDirectory } from './customerDirectory'

const accounts = computed(() => new Map(customerDirectory.value.map((a) => [a.id, a])))
function field(value?: string | null) {
  const text = value?.trim()
  return text && !['-', '0', '无'].includes(text) ? text : ''
}
export function orderCustomer(order: OrderRow) {
  const sub = order.sub_account
  const id = order.sub_account_id || sub?.id
  const live = accounts.value.get(id || order.account_id)
  const saved = id ? sub : order.account
  const name = field(saved?.account_name) || field(live?.account_name)
  const company = field(saved?.company_name) || field(live?.contract_company)
  return { name, company: company === name ? '' : company, inn: field(saved?.inn) || field(live?.inn) }
}
