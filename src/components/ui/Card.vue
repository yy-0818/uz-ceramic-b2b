<script setup lang="ts">
import { cn } from '@/lib/utils'
defineProps<{ class?: string }>()
</script>

<template>
  <div :class="cn('surface-card rounded-2xl border border-border/60 bg-card text-card-foreground', $props.class)">
    <slot />
  </div>
</template>
