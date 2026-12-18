import { computed } from 'vue'
import type { OrderRow } from '@/composables/useOrders'
import { customerDirectory } from './customerDirectory'

const accounts = computed(() => new Map(customerDirectory.value.map((a) => [a.id, a])))
export function displayIdentity(value?: string | null) {
  const text = value?.trim()
  if (!text || /@|^(erp|ledger)\s+(customer|category)\b|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/i.test(text)) return ''
  return !['-', '0', '无'].includes(text) ? text : ''
}
export function orderCustomer(order: OrderRow) {
  const sub = order.sub_account
  const id = order.sub_account_id || sub?.id
  const live = accounts.value.get(id || order.account_id)
  const saved = id ? sub : order.account
  const name = displayIdentity(saved?.account_name) || displayIdentity(live?.account_name)
  const company = displayIdentity(saved?.company_name) || displayIdentity(live?.contract_company)
  return {
    name,
    company: company === name ? '' : company,
    inn: displayIdentity(saved?.inn) || displayIdentity(live?.inn),
  }
}
