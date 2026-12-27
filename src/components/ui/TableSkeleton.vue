<script setup lang="ts">
import { useI18n } from '@/lib/i18n'
import Skeleton from './Skeleton.vue'

defineProps<{ tallRows?: boolean; tallHeader?: boolean }>()
const { t } = useI18n()
</script>

<template>
  <div role="status" :aria-label="t('common.loading')" class="min-w-0 divide-y overflow-hidden bg-card">
    <div
      v-for="i in 10"
      :key="i"
      class="flex items-center gap-5 px-3"
      :class="i === 1 ? ['bg-muted', tallHeader ? 'h-16' : 'h-11'] : tallRows ? 'h-20' : 'h-[45px]'"
    >
      <div class="w-1/3 max-w-44 space-y-2">
        <Skeleton class="h-4 w-4/5" />
        <Skeleton v-if="tallRows && i > 1" class="h-3 w-1/2" />
      </div>
      <Skeleton class="h-4 w-1/4 max-w-48" />
      <Skeleton class="h-4 w-1/5 max-w-32" />
      <Skeleton v-for="j in 4" :key="j" class="hidden h-4 flex-1 md:block" />
    </div>
  </div>
</template>
