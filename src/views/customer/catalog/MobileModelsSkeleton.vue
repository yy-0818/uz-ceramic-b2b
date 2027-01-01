<script setup lang="ts">
import Skeleton from '@/components/ui/Skeleton.vue'

defineProps<{ quick: boolean }>()
</script>
<template>
  <div class="min-w-0 rounded-2xl border bg-card px-2 pb-2">
    <div class="flex h-[57px] items-center justify-between border-b">
      <Skeleton class="h-5 w-1/4" />
      <Skeleton class="h-7 w-1/3" />
    </div>
    <div v-if="quick" class="divide-y">
      <div v-for="i in 7" :key="i" class="flex items-center gap-2 py-2">
        <Skeleton class="size-11 shrink-0 rounded-lg" />
        <div class="flex h-12 min-w-0 flex-1 flex-col justify-center gap-1">
          <Skeleton class="h-4 w-2/3" />
          <div class="flex items-center justify-between">
            <Skeleton class="h-3 w-1/3" />
            <Skeleton class="h-5 w-1/3 rounded-md" />
          </div>
        </div>
      </div>
    </div>
    <div v-else class="tile-grid grid grid-cols-2 gap-x-3 gap-y-5 pt-3 max-[359px]:gap-x-2">
      <div v-for="i in 6" :key="i">
        <Skeleton class="aspect-square rounded-xl" />
        <Skeleton class="mt-2 h-[1.1875rem] w-2/3" />
        <Skeleton class="mt-1 h-4 w-2/5" />
        <!-- The phone grid stacks area below stock at the same breakpoint. -->
        <Skeleton class="mt-1 hidden h-4 w-3/5 max-[430px]:block" />
      </div>
    </div>
  </div>
</template>
