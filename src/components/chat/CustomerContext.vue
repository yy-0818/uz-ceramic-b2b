<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { supabase } from '@/lib/supabase'
import { useI18n } from '@/lib/i18n'
import type { Account, AccountType } from '@/types/account'
import { readCustomerDirectory } from '@/lib/customerDirectory'
import { displayIdentity } from '@/lib/orderCustomer'
import type { OrderRow } from '@/composables/useOrders'
const props = defineProps<{ room: string }>()
const id = props.room.slice(2)
const { t } = useI18n()
const types: Record<AccountType, string> = {
  '1_public': 'type1Public',
  '2_cash': 'type2Cash',
  '3_export': 'type3Export',
}
function profile(a: Account) {
  const cash = a.account_type === '2_cash'
  const name = displayIdentity(a.account_name)
  const company = cash ? '' : displayIdentity(a.contract_company)
  return {
    id: a.id,
    name,
    company: company !== name ? company : '',
    inn: cash ? '' : displayIdentity(a.inn),
    code: a.ledger_customer_id,
    type: types[a.account_type],
    inactive: a.status === 'inactive',
  }
}
const group = ref('')
const main = ref(false)
const customers = ref<ReturnType<typeof profile>[]>([])
type RecentOrder = Pick<OrderRow, 'id' | 'order_no' | 'status' | 'sub_account_id'>
const recent = ref<RecentOrder[]>([])
const failed = ref(false)
const loading = ref(false)
async function load() {
  loading.value = true
  failed.value = false
  try {
    const directory = await readCustomerDirectory(false, false, true)
    const rows = directory.filter((a) => !a.uzi_erp_archived && a.source !== 'unavailable')
    const current = rows.find((a) => a.id === id)
    if (!current) throw Error('Missing account')
    main.value = !current.parent_id
    const parent = main.value ? current : rows.find((a) => a.id === current.parent_id)
    group.value = displayIdentity(parent?.account_name) || displayIdentity(parent?.uzi_erp_category_key)
    customers.value = (main.value ? rows.filter((a) => a.parent_id === id) : [current]).map(profile)
    const result = await supabase
      .from('orders')
      .select('id,order_no,status,sub_account_id')
      .eq(main.value ? 'account_id' : 'sub_account_id', id)
      .in('parent_review', ['approved', 'not_required'])
      .order('created_at', { ascending: false })
      .limit(5)
    if (result.error) throw result.error
    recent.value = result.data
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
function buyer(order: RecentOrder) {
  return customers.value.find((a) => a.id === order.sub_account_id)?.name
}
onMounted(load)
</script>
<template>
  <aside
    class="w-64 shrink-0 overflow-y-auto border-l bg-card p-4 text-sm space-y-4"
    :aria-label="t('workspace.profile')"
  >
    <h2 class="font-semibold text-base">{{ t('workspace.profile') }}</h2>
    <div v-if="group" class="rounded-xl bg-accent p-3 [overflow-wrap:anywhere]">
      <p class="text-xs text-muted-foreground">{{ t('child.primary') }}</p>
      <strong class="text-base text-accent-foreground">{{ group }}</strong>
    </div>
    <div v-if="customers.length" class="space-y-2">
      <p v-if="main" class="text-xs text-muted-foreground">{{ customers.length }} {{ t('admin.accounts.subsUnit') }}</p>
      <div class="max-h-[36vh] overflow-y-auto divide-y rounded-xl border">
        <div v-for="a in customers" :key="a.id" class="p-3 space-y-1.5 [overflow-wrap:anywhere]">
          <strong v-if="a.name" class="block">{{ a.name }}</strong>
          <div class="flex items-center flex-wrap gap-2 text-xs">
            <span v-if="a.code" class="font-mono text-muted-foreground">#{{ a.code }}</span>
            <span v-if="a.type" class="rounded-md bg-accent px-2 py-1 text-accent-foreground">
              {{ t('admin.accounts.' + a.type) }}
            </span>
            <span v-if="a.inactive" class="text-muted-foreground">{{ t('admin.accounts.inactive') }}</span>
          </div>
          <p v-if="a.company">{{ a.company }}</p>
          <p v-if="a.inn" class="text-xs tabular-nums text-muted-foreground">
            {{ t('admin.accounts.subInnLabel') }} · {{ a.inn }}
          </p>
        </div>
      </div>
    </div>
    <p v-else-if="main && !loading && !failed" class="text-muted-foreground">{{ t('admin.accounts.noSubs') }}</p>
    <h3 class="border-t pt-4 font-semibold">{{ t('workspace.recent') }}</h3>
    <p v-if="loading">{{ t('common.loading') }}</p>
    <button v-else-if="failed" class="text-destructive" @click="load">
      {{ t('feedback.failed') }} · {{ t('chat.retry') }}
    </button>
    <p v-else-if="!recent.length" class="text-muted-foreground">{{ t('orders.empty') }}</p>
    <div v-for="o in recent" :key="o.id" class="rounded-xl border p-3">
      <RouterLink class="block font-semibold break-all text-primary hover:underline" :to="'/orders/' + o.id">
        {{ o.order_no }} ›
      </RouterLink>
      <p v-if="main && buyer(o)" class="mt-1 break-words">{{ buyer(o) }}</p>
      <p class="mt-1 text-xs text-muted-foreground">{{ t('orders.status.' + o.status) }}</p>
      <RouterLink
        :to="{ path: '/chat', query: { room, order: o.id, no: o.order_no } }"
        class="mt-2 block rounded-lg p-2 text-center text-xs font-semibold bg-accent text-accent-foreground"
      >
        {{ t('chat.orderBadge') + ' · ' + t('chat.openChat') }}
      </RouterLink>
    </div>
  </aside>
</template>
