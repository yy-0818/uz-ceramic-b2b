<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import { usePagePull } from '@/composables/usePageRefresh'
import { computed } from 'vue'
import Button from '@/components/ui/Button.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import { useI18n } from '@/lib/i18n'
import type { CatalogRow } from './useCatalogInventory'

const props = defineProps<{
  product: CatalogRow
  sheet?: boolean
  quickOrder?: boolean
  readOnly?: boolean
  failed?: boolean
}>()
defineEmits<{ retry: [] }>()
const { t } = useI18n()
// The summary counts both grades. The order form displays only one grade at a time.
const rows = computed(() => {
  const { color_codes, total_boxes_level1, total_boxes_level2 } = props.product
  const bothGrades = total_boxes_level1 > 0 && total_boxes_level2 > 0
  const count = (color_codes?.length ?? 0) - (bothGrades && !props.readOnly ? 1 : 0)
  return Math.min(4, Math.max(1, count))
})
const pullEnabled = usePagePull()
</script>

<template>
  <div v-if="failed" class="grid min-h-40 place-content-center justify-items-center gap-3 p-4">
    <p role="alert" class="text-sm text-muted-foreground">{{ t('catalogUi.loadFailed') }}</p>
    <Button v-if="!pullEnabled" @click="$emit('retry')">{{ t('common.refresh') }}</Button>
  </div>
  <div
    v-loading-surface
    v-else
    role="status"
    aria-busy="true"
    class="specification-skeleton"
    :class="[
      { 'single-spec': sheet && rows === 1 },
      readOnly
        ? 'divide-y p-4'
        : 'flex min-w-0 flex-col justify-center gap-2 border-t border-border/70 p-3 min-[360px]:gap-3 sm:gap-4 sm:p-5 lg:border-l lg:border-t-0 xl:p-6',
    ]"
  >
    <span class="sr-only">{{ t('common.loading') }}</span>
    <template v-if="readOnly">
      <div v-for="row in rows" :key="row" class="flex justify-between py-2">
        <Skeleton class="h-4 w-1/3" />
        <Skeleton class="h-4 w-1/5" />
      </div>
    </template>
    <template v-else>
      <div class="stock-heading flex h-6 items-center justify-between">
        <Skeleton class="h-4 w-1/4" />
        <Skeleton class="h-3 w-1/3" />
      </div>
      <div class="space-y-2">
        <div class="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-end gap-2 sm:gap-3">
          <div v-for="field in 2" :key="field" class="space-y-1.5 sm:space-y-2.5">
            <Skeleton v-if="field === 1 || rows === 1" class="h-3.5 w-1/3" />
            <Skeleton class="h-11 rounded-xl" />
          </div>
        </div>
        <Skeleton v-if="rows === 1" class="h-5 w-1/4" />
      </div>
      <div v-if="rows > 1" class="space-y-1.5">
        <div class="flex justify-between px-2">
          <Skeleton class="h-3.5 w-2/5" />
          <Skeleton class="h-3.5 w-1/5" />
        </div>
        <div class="max-h-[var(--shade-list-limit,min(35dvh,20rem))] divide-y overflow-hidden rounded-xl border">
          <div v-for="row in rows" :key="row" class="flex items-center justify-between px-2 py-1.5">
            <div class="w-1/2 space-y-1.5">
              <Skeleton class="h-3.5 w-4/5" />
              <Skeleton class="h-3 w-1/2" />
            </div>
            <Skeleton class="h-11 w-1/4 rounded-xl" />
          </div>
        </div>
      </div>
      <div v-else class="space-y-2">
        <div v-if="sheet" class="grid grid-cols-2 gap-1 rounded-xl bg-muted/50 p-1">
          <Skeleton v-for="unit in 2" :key="unit" class="h-11 rounded-lg" />
        </div>
        <div class="flex h-4 items-center justify-between sm:h-5">
          <Skeleton class="h-3.5 w-1/5" />
          <Skeleton class="h-3.5 w-1/4" />
        </div>
        <div class="flex gap-2.5">
          <Skeleton class="h-11 flex-1 rounded-xl" />
          <Skeleton v-for="n in 2" :key="n" class="size-11 rounded-xl sm:w-14" />
        </div>
      </div>
      <div
        class="order-summary grid grid-cols-[1fr_1.2fr] items-center gap-2 border-t pt-2 sm:grid-cols-1 sm:gap-4 sm:pt-5"
      >
        <div
          class="flex flex-col gap-1.5 sm:min-h-7 sm:flex-row sm:items-center sm:justify-between"
          :class="{ 'area-total': rows === 1 }"
        >
          <Skeleton class="h-3 w-16" />
          <Skeleton class="h-6 w-20" />
        </div>
        <Skeleton class="mt-2 h-11 rounded-xl bg-primary/10 sm:mt-0 sm:h-12" />
        <Skeleton v-if="sheet || quickOrder" class="col-span-full mt-2 h-11 rounded-xl sm:mt-0" />
      </div>
    </template>
  </div>
</template>

<style scoped>
/* Allow the translated stock and area labels to wrap on narrow phones. */
@media (max-width: 339px) {
  .stock-heading:is(:lang(ru), :lang(uz)) {
    flex-direction: column;
    align-items: flex-start;
    height: 2.25rem;
  }
  .area-total:is(:lang(ru), :lang(uz)) {
    min-height: 3.75rem;
    justify-content: space-between;
  }
}
@media (max-height: 720px) and (max-width: 767px) {
  .specification-skeleton {
    gap: 0.25rem;
    padding-block: 0.25rem;
  }
  .order-summary {
    padding-top: 0.25rem;
  }
}
</style>
