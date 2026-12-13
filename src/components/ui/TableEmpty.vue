<script setup lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{ class?: string; columns: number }>()
const classes = computed(() => cn('text-sm text-muted-foreground p-4', props.class))
</script>

<template>
  <tr>
    <td :colspan="columns" :class="classes">
      <slot />
    </td>
  </tr>
</template>
