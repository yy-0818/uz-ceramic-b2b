<script setup lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'

const props = withDefaults(
  defineProps<{
    // 保留旧参数，上传或处理中的标题只弱化文字颜色
    shimmer?: boolean
    class?: string
  }>(),
  { shimmer: false },
)

const classes = computed(() =>
  cn('block truncate text-sm font-medium text-foreground', props.shimmer && 'text-muted-foreground', props.class),
)
</script>
<template>
  <span :class="classes">
    <slot />
  </span>
</template>
