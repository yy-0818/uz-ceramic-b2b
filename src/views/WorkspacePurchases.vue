<script setup lang="ts">
import { useSelectionWords } from '@/lib/selectionWords'
import { lastLots } from '@/lib/workspaceInsights'
const w = useSelectionWords()
import PurchaseRecords from '@/components/PurchaseRecords.vue'
import { useArchiveWords } from '@/lib/archiveWords'
const archiveWords = useArchiveWords()
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { useAuth } from '@/composables/useAuth'
import { allows } from '@/lib/staffPermissions'
import { availableBoxes } from './customer/catalog/useCatalogInventory'
import { RefreshCw, ChevronRight } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import { computed, shallowRef, ref, watch } from 'vue'
import type { OrderRow } from '@/composables/useOrders'
import { orderDay, monthlyChange, replenishment, purchaseSummary } from '@/lib/workspaceInsights'
import { fmtBoxes, fmtM2 } from '@/lib/formatters'
import { useI18n } from '@/lib/i18n'
const props = defineProps<{ rows: OrderRow[]; mobile?: boolean }>()
const { t } = useI18n()
const start = ref(''),
  end = ref('')
const filtered = computed(() =>
  props.rows.filter((o) => (!start.value || orderDay(o) >= start.value) && (!end.value || orderDay(o) <= end.value)),
)
const data = computed(() => purchaseSummary(filtered.value))
const month = computed(() => end.value.slice(0, 7) || data.value.months[0]?.[0] || '')
const suggestions = computed(() =>
  data.value.models
    .map((i) => ({ model: i.model, plan: replenishment(filtered.value, i.model) }))
    .filter((i) => i.plan),
)
const peak = computed(() => Math.max(1, ...data.value.months.map(([, qty]) => qty)))
const { appUser } = useAuth()
const { fetchCatalogDetails } = useProducts()
const enabled = computed(() => !!appUser.value && allows(appUser.value, 'catalog') && allows(appUser.value, 'checkout'))
const stock = shallowRef(new Map<string, ProductWithColors>())
const busy = ref(false)
const failed = ref(false)
const refresh = ref(0)
let stockRead: Promise<void>
defineExpose({
  stockReady: computed(() => !busy.value && !failed.value),
  async stockUpdated() {
    await stockRead
    return !failed.value
  },
})
watch(
  [data, enabled, refresh],
  ([summary, allowed], _, onCleanup) => {
    stockRead = readStock(summary, allowed, onCleanup)
  },
  { immediate: true },
)
async function readStock(summary: typeof data.value, allowed: boolean, onCleanup: (fn: () => void) => void) {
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
}
const lots = computed(
  () =>
    new Map(
      data.value.models.map((m) => {
        const product = stock.value.get(m.model)
        const lines = product
          ? lastLots(filtered.value, product.product_id, m.model).map((lot) => {
              const matches = product.colors?.filter((c) => c.stock_level === lot.level && c.color_code === lot.color)
              const boxes = matches?.length === 1 ? Number(matches[0].boxes) : NaN
              const total = lot.level === 1 ? product.total_boxes_level1 : product.total_boxes_level2
              const enough = Number.isFinite(boxes) && boxes >= lot.boxes && total >= lot.boxes
              return { ...lot, enough, known: Number.isFinite(boxes) }
            })
          : []
        return [m.model, lines]
      }),
    ),
)
</script>
<template>
  <div class="purchases border-t p-4 space-y-5 text-sm tabular-nums">
    <div class="grid grid-cols-2 gap-2">
      <label class="min-w-0 text-xs">
        {{ t('desk.from') }}
        <input
          type="date"
          v-model="start"
          :max="end"
          class="block bg-card border rounded-lg w-full min-w-0 min-h-11 text-sm"
        />
      </label>
      <label class="min-w-0 text-xs">
        {{ t('desk.to') }}
        <input
          type="date"
          v-model="end"
          :min="start"
          class="block bg-card border rounded-lg w-full min-w-0 min-h-11 text-sm"
        />
      </label>
    </div>
    <PurchaseRecords :start="start" :end="end" />
    <h3 class="font-semibold">{{ archiveWords('platform') }}</h3>
    <p v-if="month" class="text-xs text-muted-foreground">
      {{ month }} · {{ t('desk.comparison') }} {{ monthlyChange(rows, month, 12) }} /
      {{ monthlyChange(rows, month, 1) }}
    </p>
    <p class="text-muted-foreground">{{ t('desk.shipped') }} · {{ data.count }}</p>
    <template v-if="data.count">
      <div class="grid grid-cols-2 gap-2 text-lg font-semibold text-primary [overflow-wrap:anywhere]">
        <div class="bg-primary/5 rounded-xl p-3">{{ fmtBoxes(data.boxes) }}</div>
        <div class="bg-primary/5 rounded-xl p-3">{{ fmtM2(data.area) }}</div>
      </div>
      <p v-if="data.incomplete" class="text-xs text-muted-foreground">{{ t('desk.partial') }}</p>
      <div v-if="data.months.length" class="space-y-3">
        <h3 class="font-semibold">{{ t('desk.months') }}</h3>
        <div v-for="[period, qty] in data.months" :key="period" class="flex items-center gap-3 text-xs">
          <span>{{ period }}</span>
          <span class="grow h-2 rounded-full bg-muted">
            <span class="block h-full rounded-full bg-primary" :style="{ width: (qty / peak) * 100 + '%' }" />
          </span>
          <span>{{ fmtBoxes(qty) }}</span>
        </div>
      </div>
      <div v-if="suggestions.length" class="rounded-xl bg-muted p-3 text-xs space-y-2">
        <h3 class="font-semibold">{{ t('desk.plan') }}</h3>
        <p v-for="i in suggestions" :key="i.model">
          {{ i.model }} · {{ t('desk.interval', { n: i.plan!.days }) }} · {{ fmtBoxes(i.plan!.boxes) }} ·
          {{ i.plan!.date }}
        </p>
      </div>
      <div v-if="data.models.length" class="space-y-3">
        <header class="flex items-center justify-between">
          <h3 class="font-semibold">{{ t('desk.models') }}</h3>
          <Button
            v-if="enabled && !mobile"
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
            <div
              v-for="lot in lots.get(item.model)"
              :key="lot.level + ':' + lot.color"
              class="basis-full flex items-center flex-wrap gap-2 p-2 bg-muted/60 rounded-xl text-xs [overflow-wrap:anywhere]"
            >
              <span class="flex-1 min-w-24">
                {{ w('last') }} · L{{ lot.level }} · {{ lot.color }} · {{ fmtBoxes(lot.boxes) }}
              </span>
              <RouterLink
                v-if="lot.enough"
                class="text-primary font-semibold py-3"
                :to="{ path: '/catalog', query: { product: item.productId, level: lot.level, color: lot.color } }"
              >
                {{ w('check') }} ›
              </RouterLink>
              <span v-else class="text-muted-foreground">{{ w(lot.known ? 'short' : 'unknown') }}</span>
            </div>
          </template>
        </div>
      </div>
    </template>
  </div>
</template>
