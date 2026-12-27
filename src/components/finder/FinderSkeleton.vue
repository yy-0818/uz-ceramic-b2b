<script setup lang="ts">
import { useRoute } from 'vue-router'
import Skeleton from '@/components/ui/Skeleton.vue'
import { useI18n } from '@/lib/i18n'
import { useFinderLayout } from './useFinderLayout'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ uid: string; busy?: boolean }>()
const { t } = useI18n()
const route = useRoute()
const { mode } = useFinderLayout(props.uid)
</script>

<template>
  <div
    class="finder-skeleton min-w-0 space-y-2"
    role="status"
    :aria-busy="busy || undefined"
    :aria-label="t('common.loading')"
  >
    <div class="rounded-2xl border bg-card px-2.5 pb-2.5 pt-1">
      <div class="flex h-11 items-center gap-3">
        <Skeleton class="size-5" />
        <Skeleton class="h-4 w-20" />
        <Skeleton class="h-5 w-12 rounded-full" />
        <Skeleton class="ml-auto size-5" />
      </div>
      <div class="flex gap-2 pt-1.5">
        <Skeleton class="h-11 min-w-0 flex-1 rounded-xl" />
        <Skeleton class="h-11 w-20 rounded-xl" />
      </div>
    </div>
    <Skeleton v-if="route.query.hub === 'fav'" class="h-[62px] rounded-2xl" />
    <div
      v-if="mode === 'grid'"
      class="grid grid-cols-2 gap-2 min-[641px]:grid-cols-[repeat(auto-fill,minmax(185px,1fr))] md:gap-2.5"
    >
      <div v-for="i in 6" :key="i" class="min-w-0 overflow-hidden rounded-2xl border bg-card">
        <Skeleton class="aspect-[4/3] rounded-none" />
        <div class="space-y-2 px-3 pb-3 pt-2">
          <Skeleton class="h-4 w-4/5" />
          <Skeleton class="h-3 w-2/3" />
          <Skeleton class="h-3" />
        </div>
      </div>
    </div>
    <div v-else :class="mode === 'table' ? 'divide-y overflow-hidden rounded-xl border' : 'space-y-1'">
      <div
        v-for="i in 9"
        :key="i"
        class="flex items-center gap-1.5 bg-card px-2"
        :class="mode === 'table' ? 'py-[var(--ui-cell)]' : 'rounded-2xl border py-2'"
      >
        <Skeleton v-if="mode === 'list'" class="size-10 rounded-lg min-[641px]:size-16" />
        <div class="flex h-10 min-w-0 flex-1 flex-col justify-center gap-2">
          <Skeleton class="h-3.5 w-3/4 max-w-32" />
          <Skeleton class="h-3 w-2/3 max-w-24" />
        </div>
        <div class="w-1/4 max-w-20 space-y-2">
          <Skeleton class="h-3.5 w-2/3" />
          <Skeleton class="h-3" />
        </div>
        <Skeleton class="size-4" />
      </div>
    </div>
  </div>
</template>
