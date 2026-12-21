<script setup lang="ts">
import { computed } from 'vue'
import type { ProductWithColors } from '@/types/product'
import { useI18n } from '@/lib/i18n'

const props = defineProps<{ product: ProductWithColors }>()
const { t } = useI18n()

// Only advertise rates for stocked grades. A shared rate needs no grade label.
const rates = computed(() => {
  const { conversion_rate: first, conversion_rate_level2, total_boxes_level1, total_boxes_level2 } = props.product
  const second = conversion_rate_level2 ?? first
  if (!total_boxes_level2 || first === second) return [String(first)]
  if (!total_boxes_level1) return [`L2 · ${second}`]
  return [`L1 · ${first}`, `L2 · ${second}`]
})
</script>

<template>
  <span class="inline-flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums text-muted-foreground">
    <span v-for="rate in rates" :key="rate" class="whitespace-nowrap">
      {{ rate }} {{ t('customer.checkout.m2PerBox') }}
    </span>
  </span>
</template>
