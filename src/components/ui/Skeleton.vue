<script setup lang="ts">
/**
 * Skeleton —— shadcn-vue 风格的占位块
 * 用法：<Skeleton class="h-4 w-32" />
 *      <Skeleton variant="circle" class="h-10 w-10" />
 *      <Skeleton variant="text" />  → 默认 width=full, h=4
 */
import { computed } from 'vue'
import { cn } from '@/lib/utils'

const props = withDefaults(
  defineProps<{
    variant?: 'rect' | 'text' | 'circle'
    class?: string
  }>(),
  { variant: 'rect' },
)

const classes = computed(() =>
  cn(
    'loading-placeholder block bg-muted',
    props.variant === 'circle' && 'rounded-full',
    props.variant === 'text' && 'h-3 w-full rounded-md',
    props.variant === 'rect' && 'rounded-md',
    props.class,
  ),
)
</script>

<template>
  <span :class="classes" aria-hidden="true" />
</template>
