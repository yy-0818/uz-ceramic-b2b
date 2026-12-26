<script setup lang="ts">
import { shadeLabel } from '@/lib/shadeLabel'

import { computed, ref, onBeforeUnmount, onDeactivated, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Repeat2 } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import Dialog from '@/components/ui/Dialog.vue'
import { useCart } from '@/composables/useCart'
import { useProducts } from '@/composables/useProducts'
import type { OrderItemRow } from '@/composables/useOrders'
import { repeatPlan } from '@/lib/repeatOrder'
import { useI18n } from '@/lib/i18n'
import { fmtM2, fmtBoxes } from '@/lib/formatters'
const props = defineProps<{ items: OrderItemRow[] }>()
const { t } = useI18n()
const cart = useCart()
const router = useRouter()
const { fetchCatalogDetails } = useProducts()
const open = ref(false)
const busy = ref(false)
const error = ref(false)
const changed = ref(false)
const rows = ref<ReturnType<typeof repeatPlan>>([])
const lines = computed(() => rows.value.flatMap((r) => (r.line ? [r.line] : [])))
let revision = 0
function reset() {
  revision++
  open.value = false
  busy.value = false
  rows.value = []
  changed.value = false
  error.value = false
}
watch(
  open,
  (value) => {
    if (!value) reset()
  },
  { flush: 'sync' },
)
watch(() => props.items, reset)
onBeforeUnmount(reset)
onDeactivated(reset)
async function preview(confirm = false) {
  if (busy.value) return
  open.value = true
  busy.value = true
  error.value = false
  const id = ++revision
  try {
    const stock = await fetchCatalogDetails([...new Set(props.items.map((i) => i.product_id))])
    if (id !== revision) return
    const next = repeatPlan(props.items, stock, cart.items.value)
    changed.value = confirm && JSON.stringify(rows.value) !== JSON.stringify(next)
    rows.value = next
    if (confirm && !changed.value && lines.value.length) {
      cart.addLines(lines.value)
      reset()
      void router.push('/checkout')
    }
  } catch {
    if (id === revision) error.value = true
  } finally {
    if (id === revision) busy.value = false
  }
}
</script>
<template>
  <Button class="min-h-10 h-auto whitespace-normal gap-1.5 px-4 font-semibold shadow-sm" @click="preview()">
    <Repeat2 class="size-4" />
    {{ t('purchase.repeat') }}
  </Button>
  <Dialog v-model:open="open" :title="t('purchase.repeat')" size="lg" focus-content>
    <p class="mb-3 text-sm text-muted-foreground">{{ t('purchase.review') }}</p>
    <p v-if="busy" role="status">{{ t('common.loading') }}</p>
    <p v-else-if="error" role="alert" class="text-destructive">{{ t('feedback.failed') }}</p>
    <template v-else>
      <p v-if="changed" role="alert" class="mb-2 text-sm text-destructive">{{ t('purchase.changed') }}</p>
      <ul class="divide-y">
        <li v-for="r in rows" :key="r.id" class="space-y-1 py-3 text-sm tabular-nums [overflow-wrap:anywhere]">
          <strong>{{ r.model }} · L{{ r.level }} · {{ shadeLabel(r.color, t) }}</strong>
          <p>
            {{ t('purchase.previous') }} {{ fmtBoxes(r.requested) }}
            <span v-if="r.existing">· {{ t('orderingUi.inCart', { n: r.existing }) }}</span>
          </p>
          <p v-if="r.line" class="font-semibold text-primary">
            + {{ fmtBoxes(r.line.boxes) }} · {{ fmtM2(r.line.boxes * r.line.conversion_rate) }}
          </p>
          <p v-else class="text-destructive">
            {{ t('purchase.skip') }} · {{ t('orderingUi.available', { n: r.available }) }}
          </p>
        </li>
      </ul>
    </template>
    <template #footer>
      <Button v-if="error" class="w-full" @click="preview()">{{ t('common.refresh') }}</Button>
      <Button
        v-else
        class="w-full h-auto min-h-11 whitespace-normal"
        :disabled="busy || !lines.length"
        @click="preview(true)"
      >
        {{ t('purchase.merge', { n: lines.length, total: rows.length }) }}
      </Button>
    </template>
  </Dialog>
</template>
