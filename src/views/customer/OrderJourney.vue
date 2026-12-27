<script setup lang="ts">
import MobileActions from '@/components/ui/MobileActions.vue'
import { computed } from 'vue'
import { accessible } from '@/lib/staffPermissions'
import { useAuth } from '@/composables/useAuth'
import { oc } from '@/lib/orderCenter'
import { salesDocument } from '@/lib/orderProgress'
import type { OrderRow } from '@/composables/useOrders'
import { ArrowUpRight } from 'lucide-vue-next'
const props = defineProps<{ order: OrderRow }>()
const { appUser, account } = useAuth()
const finance = computed(() => {
  const u = appUser.value,
    a = account.value
  if (!u) return ''
  if (u.role === 'admin') return accessible(u, '/finance') ? '/finance' : ''
  if (
    !a ||
    !['customer', 'fin_customer'].includes(u.role) ||
    (a.parent_id && !(a.can_view_prices && a.can_view_balance))
  )
    return ''
  return '/finance/balances'
})
const financeTarget = computed(() => {
  const customer = Number(props.order.customer_snapshot?.ledger_customer_id)
  const doc = salesDocument(props.order)
  if (!finance.value || !doc || !Number.isSafeInteger(customer) || customer <= 0) return ''
  return {
    path: finance.value,
    query: {
      customer: String(customer),
      doc,
      ...(props.order.sub_account_id ? { subAccountId: props.order.sub_account_id } : {}),
    },
  }
})
</script>
<template>
  <MobileActions :inline="!financeTarget">
    <RouterLink
      v-if="financeTarget"
      :to="financeTarget"
      class="inline-flex items-center gap-1 text-xs font-medium text-primary px-2 min-h-10 hover:bg-muted rounded-lg"
    >
      {{ oc('finance') }}
      <ArrowUpRight class="size-4 shrink-0" />
    </RouterLink>
    <slot />
  </MobileActions>
</template>
