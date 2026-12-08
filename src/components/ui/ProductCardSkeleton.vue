<script setup lang="ts">
import Card from '@/components/ui/Card.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
</script>

<template>
  <Card class="overflow-hidden" aria-hidden="true">
    <div class="relative">
      <Skeleton class="aspect-[4/3] w-full rounded-none" />
      <Skeleton class="absolute left-1.5 top-1.5 h-4 w-9 rounded-full bg-background/70" />
    </div>
    <div class="space-y-2 px-2.5 pb-2.5 pt-2">
      <Skeleton class="h-3.5 w-28 max-w-full" />
      <div class="flex items-center justify-between gap-2">
        <Skeleton class="h-2.5 w-14" />
        <Skeleton class="h-4 w-10 rounded-full" />
      </div>
    </div>
  </Card>
</template>
