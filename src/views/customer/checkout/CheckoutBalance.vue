<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import { onPageRefresh } from '@/composables/usePageRefresh'
import Skeleton from '@/components/ui/Skeleton.vue'

import { computed, onScopeDispose, ref, watch } from 'vue'
import { RefreshCw } from 'lucide-vue-next'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { orderMoney } from '@/lib/orderPricing'
import { useI18n } from '@/lib/i18n'

const props = defineProps<{ subId: string; ledgerId: number; total: number | null; currency: string }>()
const { t } = useI18n()
interface Balance {
  id: number
  currency: 'USD' | 'UZS'
  balance: number | null
  as_of: string | null
}
const row = ref<Balance | null>(null)
const remaining = computed(() => {
  const b = row.value
  if (!b || b.balance === null || props.total === null || b.currency !== props.currency) return null
  return (Math.round(b.balance * 100) - Math.round(props.total * 100)) / 100
})
let request = 0
const status = ref<'loading' | 'ready' | 'failed'>('loading')
async function load() {
  const id = ++request
  row.value = null
  status.value = 'loading'
  try {
    const result = await invokeCustomerService<{ rows: Balance[] }>({ action: 'balances', subAccountId: props.subId })
    if (id !== request) return false
    const matches = result.rows.filter((r) => r.id === props.ledgerId)
    const value = matches[0]
    if (matches.length === 1 && value && ['USD', 'UZS'].includes(value.currency) && Number.isFinite(value.balance))
      row.value = value
    status.value = 'ready'
    return true
  } catch {
    if (id === request) status.value = 'failed'
    return false
  }
}
onScopeDispose(() => request++)
watch([() => props.subId, () => props.ledgerId], load, { immediate: true, flush: 'sync' })
const pullEnabled = onPageRefresh(load, { section: true, busy: () => status.value === 'loading' })
</script>
<template>
  <div
    class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-muted/50 px-3 py-2 text-sm"
    role="status"
    data-testid="checkout-balance"
  >
    <span class="text-muted-foreground">{{ t('funds.current') }}</span>
    <span v-loading-surface v-if="status === 'loading'">
      <Skeleton class="h-4 w-28" />
      <span class="sr-only">{{ t('common.loading') }}</span>
    </span>
    <strong
      v-else-if="row && row.balance !== null"
      class="tabular-nums"
      :class="row.balance < 0 ? 'text-destructive' : 'text-primary'"
    >
      {{ t(row.balance < 0 ? 'funds.debt' : row.balance > 0 ? 'funds.deposit' : 'funds.zero') }} ·
      {{ orderMoney(Math.abs(row.balance), row.currency) }}
    </strong>
    <span v-else>{{ t(status === 'failed' ? 'share.failed' : 'funds.missing') }}</span>
    <span v-if="row?.as_of" class="text-xs text-muted-foreground">{{ t('funds.asOf') }} {{ row.as_of }}</span>
    <button
      v-if="!pullEnabled"
      type="button"
      class="ml-auto p-2"
      :disabled="status === 'loading'"
      :aria-label="t('funds.current') + ' · ' + t('common.refresh')"
      @click="load"
    >
      <RefreshCw class="size-4" />
    </button>
    <div class="w-full flex flex-wrap gap-1 justify-between border-t pt-2" data-testid="checkout-remaining">
      <span>{{ t('funds.remaining') }}</span>
      <strong
        v-if="remaining !== null"
        class="tabular-nums"
        :class="remaining < 0 ? 'text-destructive' : 'text-primary'"
      >
        {{ t(remaining < 0 ? 'funds.debt' : remaining > 0 ? 'funds.deposit' : 'funds.zero') }} ·
        {{ orderMoney(Math.abs(remaining), currency) }}
      </strong>
      <span v-else class="text-xs text-muted-foreground">{{ t('funds.notEstimated') }}</span>
    </div>
  </div>
</template>
