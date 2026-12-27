<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import Card from '@/components/ui/Card.vue'
import Skeleton from '@/components/ui/Skeleton.vue'

defineProps<{ guest?: boolean }>()
</script>

<template>
  <Card v-loading-surface.gallery class="overflow-hidden" aria-hidden="true">
    <div class="relative">
      <Skeleton class="aspect-square w-full rounded-none" />
      <Skeleton v-if="!guest" class="absolute left-1.5 top-1.5 h-5 w-9 rounded-full bg-background/70" />
    </div>
    <div v-if="guest" class="p-2.5">
      <div class="flex h-5 items-center"><Skeleton class="h-3.5 w-28 max-w-full" /></div>
      <div class="flex h-4 items-center"><Skeleton class="h-2.5 w-14" /></div>
    </div>
    <template v-else>
      <!-- Match the caption, rate and stock rows of CatalogProductCard, including narrow wrapping. -->
      <div class="px-2 pt-3 sm:px-2.5 sm:pt-4">
        <div class="flex h-5 items-center"><Skeleton class="h-3.5 w-28 max-w-full" /></div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 px-3 pb-3 pt-2.5 sm:px-4 sm:pb-4">
        <div class="flex h-4 w-14 items-center"><Skeleton class="h-2.5 w-full" /></div>
        <Skeleton class="h-6 w-16 rounded-full" />
      </div>
    </template>
  </Card>
</template>
