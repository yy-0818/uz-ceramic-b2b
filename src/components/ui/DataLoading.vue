<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import Skeleton from './Skeleton.vue'
import { useI18n } from '@/lib/i18n'
const { t } = useI18n()
defineProps<{ filters?: boolean }>()
</script>
<template>
  <div v-loading-surface role="status" class="space-y-4 py-2">
    <span class="sr-only">{{ t('common.loading') }}</span>
    <div v-if="filters" class="grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-2">
      <div v-for="i in 2" :key="i" class="space-y-2">
        <Skeleton class="h-4 w-20" />
        <Skeleton class="h-11 rounded-xl" />
      </div>
    </div>
    <div class="divide-y rounded-2xl border bg-card px-4">
      <div v-for="i in 5" :key="i" class="flex items-center gap-5 py-4">
        <Skeleton class="h-4 flex-1" :class="i % 2 ? 'max-w-40' : 'max-w-28'" />
        <Skeleton class="ml-auto h-4 w-16" />
        <Skeleton class="h-4 w-20" />
      </div>
    </div>
  </div>
</template>
