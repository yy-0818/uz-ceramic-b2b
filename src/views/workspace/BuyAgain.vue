<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Pin, ChevronDown } from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { allows } from '@/lib/staffPermissions'
import type { OrderRow } from '@/composables/useOrders'
import { purchaseSummary, replenishment } from '@/lib/workspaceInsights'
import { useI18n } from '@/lib/i18n'
import { useSelectionWords } from '@/lib/selectionWords'
import { fmtBoxes } from '@/lib/formatters'
const props = defineProps<{ rows: OrderRow[] }>()
const { appUser } = useAuth()
const { t } = useI18n()
const w = useSelectionWords()
const scope = computed(() => {
  const u = appUser.value
  return u && u.role === 'customer' && u.account_id && allows(u, 'catalog') && allows(u, 'checkout')
    ? 'tileport:repeat:' + u.id + ':' + u.account_id
    : ''
})
const pinned = ref('')
watch(
  scope,
  (key) => {
    pinned.value = ''
    try {
      if (key) pinned.value = localStorage.getItem(key) || ''
    } catch {
      /* Private browsing */
    }
  },
  { immediate: true },
)
function pin(id: string) {
  pinned.value = pinned.value === id ? '' : id
  try {
    if (pinned.value) localStorage.setItem(scope.value, pinned.value)
    else localStorage.removeItem(scope.value)
  } catch {
    /* Session only */
  }
}
const models = computed(() =>
  scope.value
    ? purchaseSummary(props.rows)
        .models.flatMap((m) =>
          m.productId ? [{ ...m, id: m.productId, plan: replenishment(props.rows, m.model) }] : [],
        )
        .sort((a, b) => Number(b.id === pinned.value) - Number(a.id === pinned.value))
    : [],
)
</script>
<template>
  <details v-if="models.length" :key="scope" class="mx-2 mb-2 bg-primary/5 rounded-xl text-xs group">
    <summary class="flex gap-2 cursor-pointer items-center p-3 min-h-11 text-primary">
      <strong>{{ w('quick') }}</strong>
      <span class="truncate flex-1 text-right">{{ models[0].model }}</span>
      <ChevronDown class="size-4 group-open:rotate-180" />
    </summary>
    <div class="px-3 pb-2">
      <p class="text-muted-foreground pb-2">{{ w('recent') }}</p>
      <div v-for="m in models" :key="m.id" class="flex items-center border-t gap-2">
        <RouterLink
          class="flex-1 min-w-0 py-3 [overflow-wrap:anywhere] hover:underline"
          :to="{ path: '/catalog', query: { product: m.id } }"
        >
          <strong class="text-sm">{{ m.model }} ›</strong>
          · {{ t('desk.frequency', { n: m.orders }) }}
          <div v-if="m.plan" class="text-muted-foreground">
            {{ t('desk.interval', { n: m.plan.days }) }} · {{ fmtBoxes(m.plan.boxes) }}
            <div class="text-primary mt-1">{{ w('forecast') }} · {{ m.plan.date }}</div>
          </div>
        </RouterLink>
        <button
          class="size-11 grid place-items-center shrink-0 rounded-xl aria-pressed:bg-primary/10 aria-pressed:text-primary"
          :aria-pressed="pinned === m.id"
          :aria-label="w(pinned === m.id ? 'unpin' : 'pin') + ' ' + m.model"
          @click="pin(m.id)"
        >
          <Pin class="size-4" :class="{ 'fill-current': pinned === m.id }" />
        </button>
      </div>
    </div>
  </details>
</template>
