<script setup lang="ts">
import { vChange } from '@/directives/change'
import PurchaseRecords from '@/components/PurchaseRecords.vue'
import { shadeLabel } from '@/lib/shadeLabel'
import { suggestShades } from '@/components/finder/tools'
import { buyerText } from '@/lib/buyerText'

import CustomerBookmarks from '@/views/CustomerBookmarks.vue'
import { useAuth } from '@/composables/useAuth'
import { computed, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import { Boxes, Box, Calculator, Check, Minus, Plus, ShoppingCart } from 'lucide-vue-next'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'radix-vue'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Select from '@/components/ui/Select.vue'
import { availableBoxes } from './useCatalogInventory'
import { type CartAddition, type CartItem, useCart } from '@/composables/useCart'
import type { ProductWithColors } from '@/composables/useProducts'
import { fmtQuantity, fmtM2, fmtBoxes } from '@/lib/formatters'
import { useI18n } from '@/lib/i18n'

const { appUser } = useAuth()
const customer = computed(() =>
  appUser.value && ['customer', 'fin_customer'].includes(appUser.value.role) ? appUser.value.id : '',
)
const props = defineProps<{
  product: ProductWithColors
  initialLevel?: number
  initialColor?: string
  suggestedBoxes?: number
  sizing?: { area: number; loss: number; boxes: number }
  quickOrder?: boolean
}>()
const emit = defineEmits<{ added: [receipt: CartAddition]; checkout: [] }>()
const { t, numberLocale, locale } = useI18n()
const cart = useCart()

const total = computed(() => availableBoxes(props.product))
const colorsInModel = computed(() =>
  (props.product.colors ?? [])
    .filter((color) => color.boxes > 0)
    .map((color) => {
      const inCart = cart.qtyOfColor(props.product.product_id, color.color_code, color.stock_level)
      return { ...color, inCart, available: Math.max(0, color.boxes - inCart) }
    }),
)
const grades = computed(() => [...new Set(colorsInModel.value.map((color) => color.stock_level))].sort())
// Preserve the requested variant even when it disappears during a stock refresh.
const grade = ref(props.initialLevel ?? grades.value[0])
const gradeOptions = computed(() => {
  const options = grades.value.map((value) => ({
    value,
    label: `L${value}`,
    available: colorsInModel.value.reduce(
      (sum, color) => (color.stock_level === value ? sum + color.available : sum),
      0,
    ),
    disabled: false,
  }))
  if (grade.value && !grades.value.includes(grade.value))
    options.unshift({ value: grade.value, label: `L${grade.value}`, available: 0, disabled: true })
  return options
})
const quantity = ref<number | string>(1)
const addedBoxes = ref(0)
watch(
  () => cart.totalBoxes(),
  (boxes, previous) => {
    if (boxes < previous) addedBoxes.value = 0
  },
)
let addFeedbackTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(addFeedbackTimer))
onDeactivated(() => {
  clearTimeout(addFeedbackTimer)
  addedBoxes.value = 0
})
const gradeColors = computed(() =>
  colorsInModel.value
    .filter((color) => color.stock_level === grade.value)
    .sort(
      (a, b) =>
        a.available - b.available ||
        (a.color_code ?? '').localeCompare(b.color_code ?? '', undefined, { numeric: true }),
    ),
)
const selectableCount = computed(() => gradeColors.value.filter((color) => color.available > 0).length)
const defaultColor = computed(
  () => (gradeColors.value.find((color) => color.available > 0) ?? gradeColors.value[0])?.color_code,
)
const colorCode = ref(props.initialColor ?? defaultColor.value)
const colorOptions = computed(() => {
  const options = gradeColors.value.map((option) => ({
    value: option.color_code,
    label: shadeLabel(option.color_code, t),
    available: option.available,
    disabled: false,
  }))
  const code = colorCode.value
  if (code !== undefined && !options.some((option) => option.value === code))
    options.unshift({ value: code, label: shadeLabel(code, t), available: 0, disabled: true })
  return options
})
const specification = computed(() => gradeColors.value.find((color) => color.color_code === colorCode.value))
const inCart = computed(() => specification.value?.inCart ?? 0)
const remaining = computed(() => specification.value?.available ?? 0)
const conversionRate = computed(() => {
  const { conversion_rate, conversion_rate_level2 } = props.product
  return grade.value === 2 ? (conversion_rate_level2 ?? conversion_rate) : conversion_rate
})
const palletSize = computed(() => {
  const n = specification.value?.boxes_per_pallet ?? 0
  return Number.isInteger(n) && n > 0 ? n : 0
})
const pallets = ref(false)
const unitSize = computed(() => (pallets.value ? palletSize.value : 1))
const unit = computed(() => (pallets.value ? t('orderingUi.pallet') : t('customer.catalog.box')))
const limit = computed(() => (unitSize.value ? Math.floor(remaining.value / unitSize.value) : 0))
// Keep the shortcut positions stable while editing, including when ordering by pallet.
const shortcuts = computed(() => {
  if (pallets.value) return limit.value <= 5 ? ([1, 'max'] as const) : ([2, 5] as const)
  if (limit.value <= 10) return [1, 'max'] as const
  if (limit.value <= 50) return [10, 'max'] as const
  if (limit.value >= 500) return [50, 100] as const
  return [10, 50] as const
})
const enteredBoxes = computed(() => Number(quantity.value) * unitSize.value)
let boxDraft: number | undefined
function switchUnit(next: boolean) {
  if (!remaining.value || next === pallets.value) return
  const boxes = enteredBoxes.value
  pallets.value = next
  if (next) {
    boxDraft = boxes
    quantity.value = Math.max(1, Math.ceil(boxes / unitSize.value) || 1)
  } else {
    quantity.value =
      boxDraft && Math.ceil(boxDraft / palletSize.value) === Number(quantity.value) ? boxDraft : boxes || 1
    boxDraft = undefined
  }
  addedBoxes.value = 0
}
watch([palletSize, () => props.product.product_id], () => {
  pallets.value = false
  quantity.value = limit.value ? 1 : 0
})
const calculatorOpen = ref(false)
const targetArea = ref('')
const requiredBoxes = computed(() => {
  const area = targetArea.value.trim().replace(',', '.')
  if (!/^\d+(?:\.\d{1,3})?$/.test(area) || !(conversionRate.value > 0)) return 0
  const thousandths = Math.round(Number(area) * 1000)
  if (!Number.isSafeInteger(thousandths)) return 0
  const size = Math.round(conversionRate.value * 1000) * unitSize.value
  if (!Number.isSafeInteger(size) || size <= 0) return 0
  return Math.ceil(thousandths / size) * unitSize.value
})
const surplus = computed(
  () =>
    Math.max(
      0,
      Math.round(requiredBoxes.value * conversionRate.value * 1000) -
        Math.round(Number(targetArea.value.trim().replace(',', '.')) * 1000),
    ) / 1000,
)
function applyArea() {
  if (!requiredBoxes.value || requiredBoxes.value > remaining.value) return
  quantity.value = requiredBoxes.value / unitSize.value
  calculatorOpen.value = false
}
function selectQuantity(event: FocusEvent) {
  const input = event.target as HTMLInputElement
  requestAnimationFrame(() => {
    if (document.activeElement === input) input.select()
  })
}
const canAdd = computed(
  () => Number.isSafeInteger(Number(quantity.value)) && enteredBoxes.value > 0 && enteredBoxes.value <= remaining.value,
)

function changeQuantity(delta: number) {
  const current = Math.trunc(Number(quantity.value)) || 0
  if (limit.value) quantity.value = Math.min(limit.value, Math.max(1, current + delta))
}

watch(grades, (available) => {
  if (grade.value === undefined) grade.value = available[0]
})
watch(gradeColors, () => {
  if (colorCode.value === undefined) colorCode.value = defaultColor.value
})
watch(grade, () => {
  colorCode.value = defaultColor.value
})
watch(
  limit,
  (max, previous) => {
    if (!max) {
      calculatorOpen.value = false
      quantity.value = 0
    } else if (!previous && !quantity.value) quantity.value = 1
  },
  { immediate: true },
)
watch([grade, colorCode], () => {
  calculatorOpen.value = false
  boxDraft = undefined
  quantity.value = limit.value ? 1 : 0
  addedBoxes.value = 0
})

type ShadeDraft = { boxes: string; pallets: string }
const drafts = ref(new Map<string, ShadeDraft>())
const modeChoice = ref<boolean>()
const multi = computed(() => modeChoice.value ?? (gradeColors.value.length > 1 || drafts.value.size > 0))
watch(grade, () => {
  modeChoice.value = undefined
  drafts.value.clear()
})
watch(multi, () => {
  calculatorOpen.value = false
  addedBoxes.value = 0
})
function editShade(code: string, field: keyof ShadeDraft, value: string) {
  const draft = drafts.value.get(code) ?? { boxes: '', pallets: '' }
  draft[field] = value
  if (draft.boxes || draft.pallets) drafts.value.set(code, draft)
  else drafts.value.delete(code)
}
const rows = computed(() =>
  gradeColors.value.map((color) => {
    const draft = drafts.value.get(color.color_code) ?? { boxes: '', pallets: '' }
    const size = color.boxes_per_pallet ?? 0
    const perPallet = Number.isSafeInteger(size) && size > 0 ? size : 0
    const boxes = Number(draft.boxes) + Number(draft.pallets) * perPallet
    const invalid =
      !/^\d*$/.test(draft.boxes) ||
      !/^\d*$/.test(draft.pallets) ||
      (!perPallet && !!Number(draft.pallets)) ||
      !Number.isSafeInteger(boxes) ||
      boxes > color.available
    return { ...color, draft, perPallet, boxes, invalid }
  }),
)
const shadeList = ref<HTMLElement>()
const linkedColor = computed(() => (props.initialLevel === grade.value ? props.initialColor : undefined))
const demandAdded = ref(false)
const targetBoxes = computed(() => {
  const count = props.suggestedBoxes
  if (demandAdded.value || !count || !Number.isSafeInteger(count) || count < 1 || grade.value !== props.initialLevel)
    return 0
  if (!multi.value && linkedColor.value !== undefined && linkedColor.value !== colorCode.value) return 0
  return count
})
const suggestion = computed(() =>
  suggestShades(gradeColors.value, targetBoxes.value, multi.value ? linkedColor.value : colorCode.value),
)
// Keep the original stock order for allocation and cart writes.
const displayRows = computed(() => {
  const need = targetBoxes.value
  if (!need) return rows.value
  const rank = (row: (typeof rows.value)[number]) =>
    row.color_code === linkedColor.value ? 0 : row.available >= need ? 1 : 2
  return [...rows.value].sort((a, b) => rank(a) - rank(b))
})
function fillSuggestion() {
  const { lines } = suggestion.value
  if (!lines.length) return
  if (multi.value) {
    if (drafts.value.size) return
    for (const line of lines) editShade(line.code, 'boxes', String(line.boxes))
  } else {
    switchUnit(false)
    quantity.value = targetBoxes.value
  }
}
// Scroll only the shade list, without moving the page or opening the mobile keyboard.
watch(
  [shadeList, linkedColor],
  ([list]) => {
    const target = list?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!list || !target) return
    const offset = target.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom
    if (offset > 0) list.scrollTop += offset + 1
  },
  { flush: 'post' },
)
const hasPallets = computed(() => rows.value.some((row) => row.perPallet || row.draft.pallets))
// A stock refresh must never silently drop a filled row.
const missingCodes = computed(() =>
  [...drafts.value]
    .filter(([code, raw]) => raw && !rows.value.some((row) => row.color_code === code))
    .map(([code]) => code),
)
const batchBoxes = computed(() => rows.value.reduce((sum, row) => sum + row.boxes, 0))
const validBatch = computed(
  () =>
    !missingCodes.value.length &&
    !rows.value.some((row) => row.invalid) &&
    Number.isSafeInteger(batchBoxes.value) &&
    batchBoxes.value > 0 &&
    conversionRate.value > 0,
)
const selectionAvailable = computed(() =>
  multi.value ? gradeColors.value.reduce((sum, row) => sum + row.available, 0) : remaining.value,
)
const addBoxes = computed(() => (multi.value ? batchBoxes.value : enteredBoxes.value))
const validSelection = computed(() => (multi.value ? validBatch.value : canAdd.value))
const readyForCheckout = computed(() => {
  if (!validSelection.value) return false
  if (props.quickOrder) return true
  if (!targetBoxes.value || targetBoxes.value !== addBoxes.value || suggestion.value.missing) return false
  return (
    !multi.value ||
    linkedColor.value === undefined ||
    rows.value.every((row) => !row.boxes || row.color_code === linkedColor.value)
  )
})
const addSpecification = (checkout = false) => {
  if (!validSelection.value || (checkout && !readyForCheckout.value)) return
  const model = props.product
  const boxes = addBoxes.value
  const lines: CartItem[] = []
  const selection = multi.value
    ? rows.value.filter((row) => row.boxes > 0)
    : specification.value
      ? [{ ...specification.value, boxes }]
      : []
  for (const row of selection)
    lines.push({
      product_id: model.product_id,
      model: model.model,
      conversion_rate: conversionRate.value,
      stock_level: row.stock_level === 2 ? 2 : 1,
      color_code: row.color_code,
      boxes: row.boxes,
    })
  if (!lines.length) return
  const receipt = cart.addLines(lines)
  if (multi.value) drafts.value.clear()
  boxDraft = undefined
  addedBoxes.value = boxes
  demandAdded.value = true
  if (checkout) emit('checkout')
  else emit('added', receipt)
  clearTimeout(addFeedbackTimer)
  addFeedbackTimer = setTimeout(() => {
    addedBoxes.value = 0
  }, 1600)
  quantity.value = limit.value ? 1 : 0
}
</script>

<template>
  <section
    v-if="customer && !total && !multi"
    id="catalog-specification"
    class="border-t p-3 sm:p-5 lg:border-l lg:border-t-0"
  >
    <div class="flex items-center justify-between gap-2 text-sm">
      <strong>{{ t('catalogUi.unavailable') }}</strong>
      <span class="text-xs text-muted-foreground">{{ t('orderingUi.modelStock', { n: 0 }) }}</span>
    </div>
    <PurchaseRecords :model="product.model" />
    <CustomerBookmarks :user="customer" :product="product" class="mt-3 pb-4" />
  </section>
  <form
    v-else
    id="catalog-specification"
    :class="{ 'single-spec': !multi }"
    class="flex min-w-0 flex-col justify-center gap-2 border-t border-border/70 p-3 min-[360px]:gap-3 sm:gap-4 sm:p-5 lg:border-l lg:border-t-0 xl:p-6"
    @submit.prevent="addSpecification()"
  >
    <div class="flex min-h-6 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
      <h2 class="font-semibold min-[360px]:text-sm sm:text-base">
        <span :class="{ 'sr-only': multi }">{{ t('orderingUi.choose') }}</span>
        <span v-if="multi" class="text-primary">
          {{ t('orderingUi.selectionStock', { n: selectionAvailable.toLocaleString(numberLocale) }) }}
        </span>
      </h2>
      <PurchaseRecords v-if="customer" compact :model="product.model" />
      <CustomerBookmarks v-if="customer" compact :user="customer" :product="product" />
      <span class="text-muted-foreground">
        {{ t('orderingUi.modelStock', { n: total.toLocaleString(numberLocale) }) }}
      </span>
    </div>

    <p v-if="product.reserved_boxes" class="text-right text-xs font-medium text-primary">
      {{ t('inventory.included', { n: product.reserved_boxes.toLocaleString(numberLocale) }) }}
    </p>
    <p v-if="!multi && !remaining" role="status" class="text-xs text-amber-700">
      {{ t(colorsInModel.length ? 'share.unavailable' : 'customer.catalog.noColors') }}
    </p>
    <p
      v-if="targetBoxes && sizing?.boxes === targetBoxes && conversionRate > 0"
      class="flex flex-wrap items-baseline gap-x-2 rounded-xl bg-muted px-3 py-2 text-xs tabular-nums"
    >
      <span>
        {{ fmtM2(sizing.area) }} + {{ sizing.loss.toLocaleString(numberLocale) }}% =
        {{ fmtM2(sizing.area * (1 + sizing.loss / 100)) }}
      </span>
      <strong class="text-primary">{{ fmtBoxes(targetBoxes) }} · {{ fmtM2(targetBoxes * conversionRate) }}</strong>
    </p>
    <div
      v-if="targetBoxes && (multi ? !drafts.size : !readyForCheckout)"
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-primary/5 px-3 py-1 text-sm"
    >
      <p v-if="suggestion.missing" role="alert" class="py-2 text-destructive">
        <template v-if="linkedColor !== undefined">{{ shadeLabel(linkedColor, t) }} ·</template>
        {{ fmtBoxes(targetBoxes) }} · {{ t('purchase.short') }} {{ fmtBoxes(suggestion.missing) }}
      </p>
      <template v-else>
        <p class="flex flex-wrap gap-x-2 py-1 font-medium tabular-nums">
          <span v-for="line of suggestion.lines" :key="line.code" class="break-all">
            {{ shadeLabel(line.code, t) }} × {{ fmtQuantity(line.boxes) }}
          </span>
        </p>
        <Button variant="link" size="sm" class="h-auto min-h-10 whitespace-normal p-0" @click="fillSuggestion">
          {{ buyerText('fill') }} · {{ fmtBoxes(targetBoxes) }}
        </Button>
      </template>
    </div>
    <div v-if="gradeOptions.length || multi" class="space-y-2">
      <div class="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-2 sm:gap-3">
        <label class="grid min-w-0 gap-1 text-xs font-medium sm:text-sm">
          {{ t('orderingUi.grade') }}
          <Select
            v-model="grade"
            :aria-label="t('orderingUi.grade')"
            :options="gradeOptions"
            :disabled="!grades.length"
            class="gap-1 px-2"
          >
            <template #selected-extra>
              <span class="text-xs text-primary tabular-nums">
                {{ gradeOptions.find((o) => o.value === grade)?.available.toLocaleString(numberLocale) }}
                {{ t('customer.catalog.box') }}
              </span>
            </template>
            <template #option-extra="{ option }">
              <span class="rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-semibold text-primary tabular-nums">
                {{ t('orderingUi.available', { n: option.available.toLocaleString(numberLocale) }) }}
              </span>
            </template>
          </Select>
        </label>
        <button
          v-if="multi"
          type="button"
          class="self-end h-11 rounded-xl bg-primary/10 px-2 text-xs font-medium text-primary"
          @click="modeChoice = false"
        >
          {{ t('orderingUi.singleShade') }}
        </button>
        <label v-else class="grid min-w-0 gap-1 text-xs font-medium sm:text-sm">
          <span class="flex flex-wrap items-center justify-between gap-x-1">
            {{ t('orderingUi.color') }}
            <span v-if="selectableCount > 1" class="text-xs text-primary">
              {{ t('orderingUi.colorChoices', { n: selectableCount }) }}
            </span>
          </span>
          <Select
            v-model="colorCode"
            :aria-label="t('orderingUi.color')"
            :options="colorOptions"
            :disabled="!gradeColors.length"
            class="gap-1 px-2"
          >
            <template #selected-extra>
              <span class="text-xs text-primary tabular-nums">
                {{ remaining.toLocaleString(numberLocale) }} {{ t('customer.catalog.box') }}
              </span>
            </template>
            <template #option-extra="{ option }">
              <span
                class="shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums"
                :class="
                  option.available <= 10
                    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                    : 'bg-primary/10 text-primary'
                "
              >
                {{ t('orderingUi.available', { n: option.available.toLocaleString(numberLocale) }) }}
              </span>
            </template>
          </Select>
        </label>
      </div>
      <button
        v-if="!multi && (gradeColors.length > 1 || drafts.size)"
        type="button"
        class="flex min-h-9 w-full items-center justify-center gap-2 rounded-xl bg-primary/10 px-2 text-sm font-semibold text-primary"
        @click="modeChoice = true"
      >
        <Boxes class="size-4" aria-hidden="true" />
        {{ t('orderingUi.multiShade') }}
      </button>
      <div v-if="!multi" class="flex flex-wrap items-center justify-between gap-x-2 text-xs">
        <strong
          aria-live="polite"
          class="flex flex-wrap items-baseline gap-x-2 rounded-lg bg-primary/10 px-2 text-sm leading-5 font-semibold tabular-nums text-primary"
        >
          {{ t('orderingUi.selectionStock', { n: selectionAvailable.toLocaleString(numberLocale) }) }}
          <span v-if="conversionRate > 0" class="text-xs font-medium">
            {{ fmtM2(selectionAvailable * conversionRate) }}
          </span>
        </strong>
        <span v-if="inCart" class="text-muted-foreground">{{ t('orderingUi.inCart', { n: inCart }) }}</span>
      </div>
    </div>
    <div
      :key="multi ? 'batch' : 'single'"
      class="min-w-0"
      :class="[multi ? 'batch-editor' : 'single-editor', { 'shade-editor': modeChoice !== undefined }]"
    >
      <div v-if="multi" class="space-y-1 text-xs" :class="{ 'with-pallets': hasPallets }">
        <div class="shade-grid px-2 text-center font-medium text-muted-foreground">
          <span class="text-left">
            {{ selectableCount > 1 ? t('orderingUi.colorChoices', { n: selectableCount }) : t('orderingUi.color') }} ·
            {{ conversionRate }} {{ t('customer.checkout.m2PerBox') }}
          </span>
          <span v-if="hasPallets">{{ t(locale === 'ru' ? 'orderingUi.pallet' : 'orderingUi.byPallet') }}</span>
          <span>{{ t(locale === 'ru' ? 'customer.catalog.box' : 'orderingUi.byBox') }}</span>
        </div>
        <div
          ref="shadeList"
          class="max-h-[var(--shade-list-limit,min(35dvh,20rem))] overflow-y-auto rounded-xl border divide-y"
        >
          <div
            v-for="row in displayRows"
            :key="row.color_code"
            :aria-current="linkedColor === row.color_code ? 'true' : undefined"
            class="shade-grid px-2 py-1.5 aria-[current=true]:bg-primary/10 aria-[current=true]:shadow-[inset_3px_0_0_hsl(var(--primary))]"
          >
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-x-2">
                <strong class="break-all text-sm">{{ shadeLabel(row.color_code, t) }}</strong>
                <span class="text-primary">
                  {{ t('orderingUi.available', { n: row.available.toLocaleString(numberLocale) }) }}
                </span>
              </div>
              <span
                v-if="
                  targetBoxes &&
                  row.available >= targetBoxes &&
                  (linkedColor === undefined || linkedColor === row.color_code)
                "
                class="block text-xs font-medium text-primary"
              >
                {{ buyerText('fits') }}
              </span>
              <div class="flex flex-wrap gap-x-1 text-muted-foreground">
                <span v-if="row.perPallet">
                  {{ row.perPallet }} {{ t('customer.catalog.box') }}/{{ t('orderingUi.pallet') }}
                </span>
                <strong v-if="row.boxes && !row.invalid" class="text-primary">
                  = {{ row.boxes.toLocaleString(numberLocale) }} {{ t('customer.catalog.box') }}
                </strong>
              </div>
            </div>
            <Input
              v-if="hasPallets"
              :model-value="row.draft.pallets"
              inputmode="numeric"
              :placeholder="row.perPallet ? '0' : '—'"
              autocomplete="off"
              :aria-label="shadeLabel(row.color_code, t) + ' ' + t('orderingUi.pallet')"
              :aria-invalid="row.invalid"
              :disabled="(!row.perPallet || row.available < row.perPallet) && !row.draft.pallets"
              class="px-1 text-center font-semibold aria-[invalid=true]:border-destructive disabled:bg-muted"
              @focus="selectQuantity"
              @update:model-value="editShade(row.color_code, 'pallets', $event)"
            />
            <div class="box-stepper">
              <button
                type="button"
                :aria-label="buyerText('less') + ' · ' + shadeLabel(row.color_code, t)"
                :disabled="row.invalid || !Number(row.draft.boxes)"
                @click="editShade(row.color_code, 'boxes', String(Number(row.draft.boxes) - 1 || ''))"
              >
                <Minus :size="15" />
              </button>
              <Input
                :model-value="row.draft.boxes"
                inputmode="numeric"
                placeholder="0"
                autocomplete="off"
                :aria-label="shadeLabel(row.color_code, t) + ' ' + t('customer.catalog.box')"
                :aria-invalid="row.invalid"
                :disabled="!row.available && !row.draft.boxes"
                class="px-1 text-center font-semibold aria-[invalid=true]:border-destructive"
                @focus="selectQuantity"
                @update:model-value="editShade(row.color_code, 'boxes', $event)"
              />
              <button
                type="button"
                :aria-label="buyerText('more') + ' · ' + shadeLabel(row.color_code, t)"
                :disabled="row.invalid || row.boxes >= row.available"
                @click="editShade(row.color_code, 'boxes', String(Number(row.draft.boxes) + 1))"
              >
                <Plus :size="15" />
              </button>
            </div>
            <span v-if="row.invalid" class="col-span-full text-destructive">
              {{
                !row.perPallet && Number(row.draft.pallets)
                  ? t('orderingUi.stockChanged')
                  : row.available
                    ? t('orderingUi.quantityRange', { n: row.available })
                    : t('share.unavailable')
              }}
            </span>
          </div>
        </div>
        <p
          v-if="rows.filter((row) => row.boxes > 0).length > 1"
          role="status"
          class="mt-2 text-xs text-amber-800 dark:text-amber-300"
        >
          {{ buyerText('mix') }}
        </p>
        <button
          v-for="code in missingCodes"
          :key="code"
          type="button"
          class="text-destructive underline"
          @click="drafts.delete(code)"
        >
          {{ shadeLabel(code, t) }} · {{ t('share.unavailable') }} · {{ t('orderingUi.removeLine') }}
        </button>
      </div>
      <div v-else>
        <div
          v-if="palletSize"
          role="group"
          :aria-label="t('customer.cart.qty')"
          class="relative mb-2 grid grid-cols-2 rounded-xl bg-muted/70 p-1"
        >
          <span
            aria-hidden="true"
            class="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg border border-primary/25 bg-card shadow-sm motion-safe:transition-transform motion-safe:duration-200"
            :class="{ 'translate-x-full': pallets }"
          />
          <button
            v-for="mode in [false, true]"
            :key="String(mode)"
            type="button"
            :aria-label="mode ? t('orderingUi.pallet') : t('customer.catalog.box')"
            :aria-pressed="pallets === mode"
            :disabled="!remaining"
            class="relative flex min-h-11 items-center justify-center gap-2 rounded-lg px-1 text-muted-foreground transition-colors aria-pressed:text-primary focus-visible:ring-2 focus-visible:ring-primary"
            @click="switchUnit(mode)"
          >
            <component :is="mode ? Boxes : Box" class="size-[18px] shrink-0 max-[360px]:hidden" aria-hidden="true" />
            <span class="flex flex-col items-start text-left">
              <span class="text-sm font-semibold">{{ mode ? t('orderingUi.byPallet') : t('orderingUi.byBox') }}</span>
              <span class="text-xs tabular-nums">
                {{
                  mode
                    ? palletSize + ' ' + t('customer.catalog.box') + '/' + t('orderingUi.pallet')
                    : conversionRate + ' ' + t('customer.checkout.m2PerBox')
                }}
              </span>
            </span>
          </button>
        </div>
        <div class="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 text-xs">
          <label for="catalog-quantity" class="font-medium sm:text-sm">{{ t('customer.cart.qty') }} ({{ unit }})</label>
          <span
            v-if="pallets"
            aria-live="polite"
            class="tabular-nums"
            :class="canAdd ? 'text-primary' : 'text-destructive'"
          >
            <template v-if="canAdd">{{ fmtQuantity(enteredBoxes) }} {{ t('customer.catalog.box') }} ·</template>
            {{ t('orderingUi.maxPallets', { n: limit }) }}
          </span>
          <span v-else-if="!palletSize" class="text-muted-foreground">
            {{ conversionRate }} {{ t('customer.checkout.m2PerBox') }}
          </span>
          <span v-else class="text-muted-foreground tabular-nums">
            1 {{ t('orderingUi.pallet') }} = {{ fmtM2(palletSize * conversionRate) }}
          </span>
        </div>
        <div class="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2.5">
          <div
            class="grid grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] items-center overflow-hidden rounded-xl border border-input/80 bg-card focus-within:ring-1 focus-within:ring-primary/40"
          >
            <button
              type="button"
              class="grid h-11 place-items-center text-primary hover:bg-primary/10 disabled:opacity-35"
              :aria-label="t('common.decrease')"
              :disabled="Number(quantity) <= 1 || !limit"
              @click="changeQuantity(-1)"
            >
              <Minus class="h-4 w-4" aria-hidden="true" />
            </button>
            <Input
              id="catalog-quantity"
              v-model="quantity"
              type="number"
              inputmode="numeric"
              @focus="selectQuantity"
              :min="limit ? 1 : 0"
              :max="limit"
              step="1"
              :disabled="!limit"
              class="h-11 min-w-0 appearance-none rounded-none !border-0 !bg-transparent px-0 !shadow-none text-center text-base font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            <button
              type="button"
              class="grid h-11 place-items-center text-primary hover:bg-primary/10 disabled:opacity-35"
              :aria-label="t('common.increase')"
              :disabled="Number(quantity) >= limit || !limit"
              @click="changeQuantity(1)"
            >
              <Plus class="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <button
            v-for="increment in shortcuts"
            :key="increment"
            type="button"
            class="h-11 min-w-11 rounded-xl bg-primary/5 px-2 text-sm font-semibold text-primary hover:bg-primary/15 disabled:opacity-35 sm:min-w-14"
            :aria-label="
              increment === 'max' ? t('orderingUi.maxQty') + ' · ' + limit + ' ' + unit : '+' + increment + ' ' + unit
            "
            :disabled="Number(quantity) >= limit || !limit"
            @click="increment === 'max' ? (quantity = limit) : changeQuantity(increment)"
          >
            {{ increment === 'max' ? t('orderingUi.maxQty') : '+' + increment }}
          </button>
        </div>
        <p v-if="!pallets && remaining > 0 && !canAdd" class="mt-2 text-xs text-destructive">
          {{ t('orderingUi.quantityRange', { n: remaining }) }}
        </p>
      </div>
    </div>
    <div class="order-summary space-y-2 border-t border-border/70 pt-2 sm:space-y-4 sm:pt-5">
      <div v-if="multi" aria-live="polite" class="flex flex-wrap items-center justify-between gap-x-2">
        <span class="text-xs font-medium">
          {{ t('orderingUi.total') }} · {{ validBatch ? batchBoxes.toLocaleString(numberLocale) : 0 }}
          {{ t('customer.catalog.box') }}
        </span>
        <strong v-change="batchBoxes" class="text-lg text-primary">
          {{ fmtM2(validBatch ? batchBoxes * conversionRate : 0) }}
        </strong>
      </div>
      <div v-else class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <PopoverRoot v-model:open="calculatorOpen" @update:open="targetArea = ''">
          <PopoverTrigger as-child>
            <Button
              variant="ghost"
              size="sm"
              class="gap-1.5 px-1 text-xs text-[#095643] dark:text-primary sm:text-sm"
              :aria-label="t('orderingUi.targetArea')"
              :disabled="!limit || !(conversionRate > 0)"
            >
              {{ t('orderingUi.subtotal') }}
              <Calculator class="size-4" />
            </Button>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              align="start"
              :collision-padding="12"
              :side-offset="6"
              class="z-[120] w-[min(19rem,calc(100vw-1.5rem))] rounded-2xl border bg-card p-4 text-sm text-card-foreground shadow-lg"
            >
              <form class="space-y-3" @submit.prevent="applyArea">
                <label for="target-area" class="block font-medium">
                  {{ t('orderingUi.targetArea') }} ({{ t('common.m2') }})
                </label>
                <Input
                  id="target-area"
                  v-model="targetArea"
                  inputmode="decimal"
                  placeholder="0.00"
                  autocomplete="off"
                  @focus="selectQuantity"
                />
                <div aria-live="polite" class="text-xs text-muted-foreground">
                  <p v-if="requiredBoxes" class="font-semibold text-primary">
                    <template v-if="pallets">{{ requiredBoxes / unitSize }} {{ unit }} ·</template>
                    {{ fmtQuantity(requiredBoxes) }} {{ t('customer.catalog.box') }} ·
                    {{ fmtM2(requiredBoxes * conversionRate) }}
                  </p>
                  <p v-else-if="targetArea" class="text-destructive">{{ t('orderingUi.invalidArea') }}</p>
                  <p v-else>{{ conversionRate }} {{ t('customer.checkout.m2PerBox') }}</p>
                  <p v-if="requiredBoxes && surplus" class="mt-1">{{ t('purchase.extra') }} · {{ fmtM2(surplus) }}</p>
                  <p v-if="requiredBoxes > remaining" class="mt-1 text-destructive">
                    {{ t('purchase.short') }} {{ fmtQuantity(requiredBoxes - remaining) }}
                    {{ t('customer.catalog.box') }} · {{ fmtM2((requiredBoxes - remaining) * conversionRate) }}
                    <br />
                    {{ t('orderingUi.available', { n: remaining }) }}
                  </p>
                </div>
                <Button type="submit" class="w-full rounded-xl" :disabled="!requiredBoxes || requiredBoxes > remaining">
                  {{ t('common.confirm') }}
                </Button>
              </form>
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
        <strong v-change="enteredBoxes" class="text-lg font-semibold tracking-tight text-primary sm:text-2xl">
          {{ fmtM2(canAdd ? enteredBoxes * conversionRate : 0) }}
        </strong>
      </div>
      <Button
        type="submit"
        :disabled="!validSelection"
        class="h-auto min-h-11 w-full gap-2 whitespace-normal rounded-xl disabled:!bg-none disabled:!bg-muted disabled:!text-muted-foreground disabled:!opacity-100 disabled:shadow-none bg-[#095643] text-sm font-semibold text-white sm:min-h-12 max-md:scroll-mb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        <Check v-if="addedBoxes" class="h-4 w-4" aria-hidden="true" />
        <ShoppingCart v-else class="hidden size-4 shrink-0 sm:block" aria-hidden="true" />
        <span v-if="addedBoxes">{{ t('orderingUi.addedTotal', { n: cart.totalBoxes() }) }}</span>
        <span v-else>
          {{ t('orderingUi.add') }}
          <span v-if="validSelection" class="inline-block tabular-nums">
            · {{ fmtQuantity(addBoxes) }} {{ t('customer.catalog.box') }}
          </span>
        </span>
      </Button>
      <p v-if="addedBoxes" role="status" class="sr-only">{{ t('orderingUi.added', { n: addedBoxes }) }}</p>
      <Button
        v-if="quickOrder || readyForCheckout"
        :disabled="!readyForCheckout"
        variant="outline"
        class="col-span-full h-auto min-h-11 w-full whitespace-normal"
        @click="addSpecification(true)"
      >
        {{ buyerText('checkout') }}
        <span v-if="readyForCheckout">· {{ t('orderingUi.total') }} {{ fmtBoxes(cart.totalBoxes() + addBoxes) }}</span>
      </Button>
    </div>
  </form>
</template>

<style scoped>
@media (max-width: 767px) and (min-height: 640px) {
  .order-summary {
    position: sticky;
    bottom: 0;
    z-index: 2;
    background: hsl(var(--card));
    padding-bottom: env(safe-area-inset-bottom);
  }
}
.box-stepper {
  display: grid;
  grid-template-columns: 2.5rem minmax(0, 1fr) 2.5rem;
  align-items: center;
}
.box-stepper button {
  display: grid;
  place-items: center;
  height: 2.75rem;
  color: hsl(var(--primary));
}
.box-stepper button:disabled {
  opacity: 0.35;
}
.shade-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 9rem;
  align-items: center;
  gap: 0.375rem;
}
.with-pallets .shade-grid {
  grid-template-columns: minmax(0, 1fr) 4rem 9rem;
}
@media (prefers-reduced-motion: no-preference) {
  .shade-editor {
    animation: shade-in 200ms ease-out;
  }
  .batch-editor {
    --offset: 10px;
  }
  .single-editor {
    --offset: -10px;
  }
  @keyframes shade-in {
    from {
      opacity: 0;
      transform: translateX(var(--offset));
    }
  }
}
@media (max-height: 720px) and (max-width: 767px) {
  #catalog-specification {
    gap: 0.25rem;
    padding-block: 0.25rem;
  }
  #catalog-specification [role='group'],
  #catalog-specification [role='group'] + div {
    margin-bottom: 0.25rem;
  }
  .order-summary {
    padding-top: 0.25rem;
  }
}
@media (max-width: 639px) {
  .order-summary {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
    align-items: center;
    gap: 0.5rem;
  }
  .order-summary > div {
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
  }
  .order-summary :deep(button[type='button']) {
    height: auto;
    white-space: normal;
    text-align: left;
  }
  .order-summary > button {
    margin: 0;
    height: auto;
    min-height: 2.75rem;
    white-space: normal;
    padding: 0.375rem;
  }
}
.batch-editor {
  container-type: inline-size;
}
@container (max-width: 355px) {
  .with-pallets .shade-grid {
    grid-template-columns: minmax(0, 1fr) 4rem 4.5rem;
  }
  .with-pallets .box-stepper {
    display: block;
  }
  .with-pallets .box-stepper button {
    display: none;
  }
}
</style>
