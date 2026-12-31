<script setup lang="ts">
import Card from '@/components/ui/Card.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import { useI18n } from '@/lib/i18n'

defineProps<{ panel: 'header' | 'messages' | 'orders' | 'bookmarks'; links?: number; compact?: boolean }>()
const { t } = useI18n()
</script>

<template>
  <!-- Keep the placeholder in the panel's own flow, including when adjacent panels resolve first. -->
  <Card v-if="panel === 'header'" role="status" :aria-label="t('common.loading')" class="overflow-hidden">
    <div class="flex h-12 items-center gap-2 px-3">
      <Skeleton class="size-4" />
      <Skeleton class="h-3.5 w-16" />
      <Skeleton class="h-4 w-7 rounded-full" />
    </div>
  </Card>
  <div
    v-else-if="panel === 'messages'"
    role="status"
    :aria-label="t('common.loading')"
    class="max-md:grid max-md:grid-flow-col max-md:auto-cols-fr max-md:px-1 max-md:pb-3"
  >
    <div v-for="i in links" :key="i" class="flex h-10 items-center gap-1.5 px-2 md:h-[45px] md:border-t md:px-3">
      <Skeleton class="size-4" />
      <Skeleton class="h-3 w-16 max-w-[50%]" />
      <Skeleton class="ml-auto h-4 w-6 rounded-full" />
    </div>
  </div>
  <div
    v-else-if="panel === 'orders'"
    role="status"
    :aria-label="t('common.loading')"
    class="recent-placeholder flex items-center gap-3 px-3 py-2"
    :class="compact ? 'md:py-1.5' : 'md:py-3'"
  >
    <div class="flex h-10 min-w-0 flex-1 flex-col justify-center gap-2">
      <Skeleton class="h-3.5 w-28 max-w-full" />
      <Skeleton class="h-2.5 w-20 max-w-full" />
    </div>
    <Skeleton class="h-6 w-16 rounded-full" />
    <Skeleton class="size-4" />
  </div>
  <div v-else role="status" :aria-label="t('common.loading')" class="px-3 pb-3">
    <Skeleton class="h-4 w-2/3" />
  </div>
</template>
<style scoped>
@container recent-list (min-width: 36rem) {
  .recent-placeholder {
    min-height: 2.5rem;
  }
  .recent-placeholder > div:first-child {
    height: 1.5rem;
  }
  .recent-placeholder > div:first-child > :last-child {
    display: none;
  }
}
</style>
