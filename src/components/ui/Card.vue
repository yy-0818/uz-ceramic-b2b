<script setup lang="ts">
import { cn } from '@/lib/utils'
defineProps<{ class?: string }>()
</script>

<template>
  <div
    :class="
      cn(
        'rounded-xl border border-border/80 bg-card text-card-foreground shadow-[0_2px_8px_-4px_rgba(15,23,42,0.1)]',
        $props.class,
      )
    "
  >
    <slot />
  </div>
</template>
