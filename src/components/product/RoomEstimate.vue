<script setup lang="ts">
import { shadeLabel } from '@/lib/shadeLabel'

import Select from '@/components/ui/Select.vue'
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { allows } from '@/lib/staffPermissions'
import { useCart } from '@/composables/useCart'
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { useI18n } from '@/lib/i18n'
import { areas, cartons, type Plan, type Measure } from '@/lib/roomPlan'
import Button from '@/components/ui/Button.vue'
const props = defineProps<{
  space?: Plan['space']
  floor: ProductWithColors
  wall?: ProductWithColors
  portalTarget?: HTMLElement
}>()
const measure = defineModel<Measure>({ required: true })
const { t } = useI18n(),
  { appUser } = useAuth(),
  cart = useCart(),
  { fetchCatalogDetails } = useProducts()
const canBuy = computed(() => allows(appUser.value, 'checkout'))
const area = computed(() => areas(measure.value, props.space))
const selected = ref({ floor: '', wall: '' }),
  busy = ref(false),
  status = ref('')
const details = ref<ProductWithColors[]>([])
let revision = 0
onBeforeUnmount(() => revision++)
watch(
  [() => props.floor, () => props.wall, canBuy],
  async () => {
    const token = ++revision
    details.value = []
    selected.value = { floor: '', wall: '' }
    status.value = ''
    busy.value = false
    if (!canBuy.value) return
    busy.value = true
    try {
      const data = await fetchCatalogDetails([
        ...new Set([props.floor.product_id, props.wall?.product_id || ''].filter(Boolean)),
      ])
      if (token === revision) details.value = data
    } catch {
      if (token === revision) status.value = 'feedback.failed'
    } finally {
      if (token === revision) busy.value = false
    }
  },
  { immediate: true },
)
type Side = 'floor' | 'wall'
function line(side: Side) {
  const item = props[side]
  if (!item) return
  const p = details.value.find((x) => x.product_id === item.product_id)
  const options = (p?.colors || [])
    .filter((c) => c.boxes > 0)
    .map((c) => ({
      ...c,
      key: JSON.stringify([c.stock_level, c.color_code]),
      left: Math.max(0, c.boxes - cart.qtyOfColor(item.product_id, c.color_code, c.stock_level)),
    }))
  const color = options.find((c) => c.key === selected.value[side])
  const product = p ?? item
  const rate =
    color?.stock_level === 2 ? (product.conversion_rate_level2 ?? product.conversion_rate) : product.conversion_rate
  const sqm = area.value?.[side] ?? 0
  const boxes = cartons(sqm, measure.value.loss, rate)
  return { side, item, options, color, rate, sqm, boxes, ok: !!color && boxes > 0 && boxes <= color.left }
}
const lines = computed(() => [line('floor'), line('wall')].filter((x) => !!x))
watch([measure, selected], () => (status.value = ''), { deep: true })
async function add(side: Side) {
  const before = line(side)
  if (!canBuy.value || busy.value || !before?.ok) return
  const token = revision
  busy.value = true
  status.value = ''
  try {
    const id = before.item.product_id
    const [fresh] = (await fetchCatalogDetails([id])).filter((p) => p.product_id === id)
    if (token !== revision || !canBuy.value) return
    details.value = details.value.filter((p) => p.product_id !== id)
    if (fresh) details.value.push(fresh)
    const now = line(side)
    if (
      !now?.ok ||
      !now.color ||
      now.color.key !== before.color?.key ||
      now.boxes !== before.boxes ||
      now.rate !== before.rate
    ) {
      status.value = 'plans.changed'
      return
    }
    cart.addLines([
      {
        product_id: id,
        model: now.item.model,
        boxes: now.boxes,
        stock_level: now.color.stock_level === 2 ? 2 : 1,
        color_code: now.color.color_code,
        conversion_rate: now.rate,
      },
    ])
    status.value = 'plans.added'
  } catch {
    if (token === revision) status.value = 'feedback.failed'
  } finally {
    if (token === revision) busy.value = false
  }
}
</script>
<template>
  <section class="p-3 min-w-0 text-sm space-y-3">
    <div v-if="canBuy" class="flex justify-end">
      <RouterLink to="/checkout" class="text-primary text-xs font-semibold">
        {{ t('customer.cart.checkoutBtn') }}
      </RouterLink>
    </div>
    <div class="grid grid-cols-6 gap-3">
      <label
        v-for="key in ['length', 'width', 'height', 'openings', 'loss'] as const"
        :key="key"
        class="text-xs text-muted-foreground font-medium"
        :class="key === 'loss' || key === 'openings' ? 'col-span-3' : 'col-span-2'"
      >
        {{ t('plans.' + key) }}
        <input
          v-model.number="measure[key]"
          type="number"
          min="0"
          step="any"
          inputmode="decimal"
          class="field-control w-full rounded-xl p-2 bg-background text-base tabular-nums mt-1"
        />
      </label>
    </div>

    <div v-if="area" class="flex gap-3">
      <svg
        class="hidden sm:block lg:hidden w-24 h-24 self-center text-primary"
        :viewBox="'0 0 ' + measure.length + ' ' + measure.width"
        aria-hidden="true"
      >
        <rect
          width="100%"
          height="100%"
          fill="currentColor"
          fill-opacity=".1"
          stroke="currentColor"
          stroke-width="4"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <div class="flex-1 min-w-0 space-y-2">
        <div v-for="l in lines" :key="l.side" class="p-3 border border-primary/10 rounded-2xl space-y-3 bg-accent/40">
          <div class="flex flex-col gap-1">
            <strong>{{ t('gallery.' + l.side) }} · {{ l.item.model }}</strong>
            <span>
              {{ l.sqm.toFixed(2) }} m² · {{ l.rate }} m²/{{ t('plans.box') }} →
              <b class="text-primary text-lg tabular-nums">{{ l.boxes || '–' }} {{ t('plans.box') }}</b>
            </span>
          </div>
          <div v-if="canBuy" class="flex flex-wrap gap-2">
            <Select
              v-model="selected[l.side]"
              :portal-target="portalTarget"
              :aria-label="t('gallery.' + l.side) + ' ' + t('plans.choose')"
              :placeholder="t(busy ? 'common.loading' : l.options.length ? 'plans.choose' : 'plans.none')"
              :disabled="busy || !l.options.length"
              :options="
                l.options.map((c) => ({
                  value: c.key,
                  label: 'L' + c.stock_level + ' · ' + shadeLabel(c.color_code, t),
                  left: c.left,
                }))
              "
              class="flex-1 basis-36 rounded-xl bg-background px-2.5"
            >
              <template #option-extra="{ option }">
                <span class="rounded-md bg-muted text-muted-foreground px-2 py-1 text-xs tabular-nums">
                  {{ option.left }} {{ t('plans.box') }}
                </span>
              </template>
              <template #selected-extra>
                <span v-if="l.color" class="text-xs text-primary tabular-nums">
                  {{ l.color.left }} {{ t('plans.box') }}
                </span>
              </template>
            </Select>
            <Button class="grow px-3" :disabled="busy || !l.ok" @click="add(l.side)">
              {{ t(l.color && l.boxes > l.color.left ? 'plans.short' : 'plans.add') }}
            </Button>
          </div>
        </div>
      </div>
    </div>
    <p v-if="!area" role="alert" class="text-xs text-destructive">{{ t('plans.invalid') }}</p>
    <p v-if="status" role="status">{{ t(status) }}</p>
  </section>
</template>
