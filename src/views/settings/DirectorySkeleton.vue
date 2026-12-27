<script setup lang="ts">
import Card from '@/components/ui/Card.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import { useI18n } from '@/lib/i18n'

defineProps<{ panel: 'staff' | 'tests' | 'children'; rowsOnly?: boolean }>()
const { t } = useI18n()
</script>

<template>
  <div role="status" :aria-label="t('common.loading')" class="min-w-0 space-y-4">
    <Card v-if="!rowsOnly && panel === 'staff'" class="flex flex-wrap items-center gap-3 p-3">
      <Skeleton class="size-10 rounded-xl" />
      <Skeleton class="h-4 w-1/4" />
      <Skeleton class="ml-auto h-11 w-1/3 max-w-28 rounded-xl sm:h-10" />
      <Skeleton class="h-11 w-full rounded-xl lg:ml-auto lg:w-72" />
    </Card>
    <div :class="{ 'overflow-hidden rounded-2xl border bg-card': !rowsOnly }">
      <header v-if="!rowsOnly && panel === 'children'" class="border-b px-2 py-1 sm:px-4 sm:py-2">
        <div class="flex h-11 items-center gap-2">
          <Skeleton v-for="i in 3" :key="i" class="h-5 w-1/5 rounded-full" />
          <Skeleton class="ml-auto size-5 rounded-full" />
        </div>
        <div class="flex items-center gap-2 pb-1">
          <Skeleton class="my-0.5 h-10 flex-1 rounded-xl" />
          <Skeleton class="h-4 w-1/4" />
        </div>
      </header>
      <div
        v-else-if="!rowsOnly"
        class="flex items-center gap-3 border-b"
        :class="panel === 'staff' ? 'px-4 py-2.5' : 'p-3'"
      >
        <Skeleton class="rounded-lg" :class="panel === 'staff' ? 'size-9' : 'size-10'" />
        <Skeleton class="h-4 w-1/3" />
      </div>
      <div v-if="panel === 'children'" class="max-h-[min(62dvh,46rem)] divide-y overflow-hidden">
        <div v-for="i in 3" :key="i" class="space-y-2 p-2.5">
          <div class="flex h-11 items-center justify-between">
            <Skeleton class="h-4 w-1/2" />
            <Skeleton class="h-10 w-1/4 rounded-lg" />
          </div>
          <div class="flex h-10 items-center justify-around">
            <Skeleton v-for="j in 5" :key="j" class="h-5 w-[12%] rounded-full" />
          </div>
        </div>
      </div>
      <div v-else class="flex flex-wrap items-center gap-3 py-4" :class="{ 'px-3 sm:px-5': !rowsOnly }">
        <Skeleton class="size-10 shrink-0 rounded-full" />
        <div class="flex h-11 min-w-0 flex-1 flex-col justify-center gap-2">
          <Skeleton class="h-4 w-2/5 max-w-28" />
          <Skeleton class="h-3 w-4/5 max-w-44" />
        </div>
        <div
          class="flex h-11 w-full items-center justify-end gap-2"
          :class="panel === 'staff' ? 'lg:w-auto' : 'sm:w-auto'"
        >
          <Skeleton v-if="panel === 'staff'" class="mr-auto h-4 w-14" />
          <Skeleton class="h-9 w-20 rounded-xl" />
          <Skeleton class="size-9 rounded-xl" />
        </div>
      </div>
    </div>
  </div>
</template>
