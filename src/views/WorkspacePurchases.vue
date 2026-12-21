<script setup lang="ts">
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { useAuth } from '@/composables/useAuth'
import { allows } from '@/lib/staffPermissions'
import { availableBoxes } from './customer/catalog/useCatalogInventory'
import { RefreshCw, ChevronRight } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import { computed, shallowRef, ref, watch } from 'vue'
import type { OrderRow } from '@/composables/useOrders'
import { purchaseSummary } from '@/lib/workspaceInsights'
import { fmtBoxes, fmtM2 } from '@/lib/formatters'
import { useI18n } from '@/lib/i18n'
const props = defineProps<{ rows: OrderRow[] }>()
const { t } = useI18n()
const data = computed(() => purchaseSummary(props.rows))
const peak = computed(() => Math.max(1, ...data.value.months.map(([, qty]) => qty)))
const { appUser } = useAuth()
const { fetchCatalogDetails } = useProducts()
const enabled = computed(() => !!appUser.value && allows(appUser.value, 'catalog') && allows(appUser.value, 'checkout'))
const stock = shallowRef(new Map<string, ProductWithColors>())
const busy = ref(false)
const failed = ref(false)
const refresh = ref(0)
watch(
  [data, enabled, refresh],
  async ([summary, allowed], _, onCleanup) => {
    let current = true
    onCleanup(() => {
      current = false
    })
    stock.value = new Map()
    failed.value = false
    busy.value = false
    const ids = summary.models.flatMap((m) => (m.productId ? [m.productId] : []))
    if (!allowed || !ids.length) return
    busy.value = true
    try {
      const products = await fetchCatalogDetails(ids)
      if (!current) return
      const matched = new Map<string, ProductWithColors>()
      for (const item of summary.models) {
        const product = products.find((p) => p.product_id === item.productId && p.model.trim() === item.model)
        if (product) matched.set(item.model, product)
      }
      stock.value = matched
    } catch {
      if (current) failed.value = true
    } finally {
      if (current) busy.value = false
    }
  },
  { immediate: true },
)
</script>
<template>
  <div class="purchases border-t p-4 space-y-5 text-sm tabular-nums">
    <p class="text-muted-foreground">{{ t('desk.shipped') }} · {{ data.count }}</p>
    <template v-if="data.count">
      <div class="grid grid-cols-2 gap-2 text-lg font-semibold text-primary [overflow-wrap:anywhere]">
        <div class="bg-primary/5 rounded-xl p-3">{{ fmtBoxes(data.boxes) }}</div>
        <div class="bg-primary/5 rounded-xl p-3">{{ fmtM2(data.area) }}</div>
      </div>
      <p v-if="data.incomplete" class="text-xs text-muted-foreground">{{ t('desk.partial') }}</p>
      <div v-if="data.months.length" class="space-y-3">
        <h3 class="font-semibold">{{ t('desk.months') }}</h3>
        <div v-for="[month, qty] in data.months" :key="month" class="flex items-center gap-3 text-xs">
          <span>{{ month }}</span>
          <span class="grow h-2 rounded-full bg-muted">
            <span class="block h-full rounded-full bg-primary" :style="{ width: (qty / peak) * 100 + '%' }" />
          </span>
          <span>{{ fmtBoxes(qty) }}</span>
        </div>
      </div>
      <div v-if="data.models.length" class="space-y-3">
        <header class="flex items-center justify-between">
          <h3 class="font-semibold">{{ t('desk.models') }}</h3>
          <Button
            v-if="enabled"
            size="icon"
            variant="ghost"
            :disabled="busy"
            :aria-label="t('common.refresh')"
            @click="refresh++"
          >
            <RefreshCw class="size-4" :class="{ 'animate-spin': busy }" />
          </Button>
        </header>
        <p v-if="failed" role="alert" class="text-muted-foreground text-xs">{{ t('desk.noStockData') }}</p>
        <div v-for="item in data.models" :key="item.model" class="flex flex-wrap items-center gap-2 border-t pt-3">
          <div class="min-w-0 flex-1 basis-28">
            <strong class="block [overflow-wrap:anywhere]">{{ item.model }}</strong>
            <span class="text-muted-foreground text-xs">
              {{ t('desk.frequency', { n: item.orders }) }} · {{ fmtBoxes(item.boxes) }}
            </span>
          </div>
          <template v-if="enabled && !busy && !failed">
            <RouterLink
              v-if="stock.has(item.model) && availableBoxes(stock.get(item.model)!) > 0"
              :to="{ path: '/catalog', query: { product: item.productId } }"
              class="flex items-center gap-2 min-h-11 px-3 rounded-xl bg-primary/10 hover:bg-primary/15 text-primary"
            >
              <span class="text-xs">
                {{ t('orderingUi.modelStock', { n: availableBoxes(stock.get(item.model)!) }) }}
              </span>
              <strong class="text-xs">{{ t('orderingUi.choose') }}</strong>
              <ChevronRight class="size-4 shrink-0" />
            </RouterLink>
            <span v-else class="text-xs text-muted-foreground">
              {{ t(stock.has(item.model) ? 'catalogUi.unavailable' : 'desk.noStockData') }}
            </span>
          </template>
        </div>
      </div>
    </template>
  </div>
</template>
