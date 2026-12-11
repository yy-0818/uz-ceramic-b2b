<script setup lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{ class?: string }>()
const classes = computed(() =>
  cn(
    'border-b border-border/50 last:border-b-0 transition-colors duration-150 hover:bg-muted/50 data-[state=selected]:bg-primary/5',
    props.class,
  ),
)
</script>

<template>
  <tr :class="classes">
    <slot />
  </tr>
</template>
