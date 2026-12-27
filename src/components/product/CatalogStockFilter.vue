<script setup lang="ts">
import { vChange } from '@/directives/change'
import { useMediaQuery } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import { useI18n } from '@/lib/i18n'
import { parseStockRange, type CatalogStockFilter, type StockPreset } from '@/lib/catalogStockFilter'

const props = defineProps<{
  modelValue: CatalogStockFilter
  previewCount?: (filter: CatalogStockFilter) => number | undefined
}>()
const emit = defineEmits<{ 'update:modelValue': [value: CatalogStockFilter] }>()
const open = defineModel<boolean>('open', { default: false })
const { t } = useI18n()
const preset = ref<StockPreset>('inStock')
const min = ref('')
const max = ref('')
const presets: StockPreset[] = ['inStock', 'all', 'upTo50', 'from50', 'from100', 'custom']
watch(open, (value) => {
  if (!value) return
  preset.value = props.modelValue.preset
  min.value = props.modelValue.min === null ? '' : String(props.modelValue.min)
  max.value = props.modelValue.max === null ? '' : String(props.modelValue.max)
})
const range = computed(() => parseStockRange(min.value, max.value))
const invalid = computed(() => preset.value === 'custom' && !range.value)
const mobile = useMediaQuery('(max-width:639px)')
const draft = computed<CatalogStockFilter>(() => ({
  preset: preset.value,
  ...(preset.value === 'custom' ? range.value! : { min: null, max: null }),
}))
const count = computed(() => (open.value && !invalid.value ? props.previewCount?.(draft.value) : undefined))
function apply() {
  if (invalid.value) return
  emit('update:modelValue', draft.value)
  open.value = false
}
</script>

<template>
  <Dialog v-model:open="open" :title="t('catalogUi.stockFilter')" :bottom-sheet="mobile" :swipe-to-close="mobile">
    <fieldset class="min-w-0 space-y-3">
      <legend class="mb-3 text-sm text-muted-foreground">{{ t('catalogUi.stockBasis') }}</legend>
      <div class="grid grid-cols-2 gap-2">
        <label
          v-for="option in presets"
          :key="option"
          class="flex min-h-12 min-w-0 cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5"
        >
          <input
            v-model="preset"
            type="radio"
            name="catalog-stock-preset"
            :value="option"
            class="shrink-0 accent-primary"
          />
          <span class="min-w-0 break-words">{{ t(`catalogUi.stock.${option}`) }}</span>
        </label>
      </div>
      <div v-if="preset === 'custom'" class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <label class="min-w-0 space-y-1.5 text-sm">
            <span>{{ t('catalogUi.minBoxes') }}</span>
            <Input
              v-model="min"
              type="number"
              inputmode="numeric"
              min="0"
              step="1"
              :aria-invalid="invalid"
              aria-describedby="catalog-stock-range-hint"
            />
          </label>
          <label class="min-w-0 space-y-1.5 text-sm">
            <span>{{ t('catalogUi.maxBoxes') }}</span>
            <Input
              v-model="max"
              type="number"
              inputmode="numeric"
              min="0"
              step="1"
              :aria-invalid="invalid"
              aria-describedby="catalog-stock-range-hint"
            />
          </label>
        </div>
        <p id="catalog-stock-range-hint" class="field-hint">{{ t('catalogUi.rangeHint') }}</p>
        <p v-if="invalid" role="status" class="text-sm text-destructive">{{ t('catalogUi.rangeInvalid') }}</p>
      </div>
    </fieldset>
    <template #footer>
      <div class="grid w-full grid-cols-2 gap-2">
        <Button variant="outline" class="min-h-11" @click="open = false">{{ t('common.cancel') }}</Button>
        <Button
          class="min-h-11 h-auto whitespace-normal"
          :aria-label="t('catalogUi.applyFilters')"
          :disabled="invalid"
          @click="apply"
        >
          {{ t('catalogUi.applyFilters') }}
          <span
            v-if="count !== undefined"
            v-change="count"
            aria-live="polite"
            class="rounded-full bg-background/20 px-2 tabular-nums"
          >
            {{ count }}
          </span>
        </Button>
      </div>
    </template>
  </Dialog>
</template>
