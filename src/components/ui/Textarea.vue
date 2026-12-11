<script setup lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{
  modelValue?: string
  placeholder?: string
  class?: string
  rows?: number
  id?: string
  disabled?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [v: string] }>()

const classes = computed(() =>
  cn(
    'field-control flex min-h-24 min-w-0 w-full px-3.5 py-2.5 text-base md:text-sm hover:border-primary/30',
    'ring-offset-background placeholder:text-muted-foreground',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:ring-offset-0',
    'disabled:cursor-not-allowed disabled:opacity-50',
    props.class,
  ),
)

const onInput = (e: Event) => emit('update:modelValue', (e.target as HTMLTextAreaElement).value)
</script>

<template>
  <textarea
    :id="id"
    :value="modelValue"
    :placeholder="placeholder"
    :rows="rows ?? 3"
    :disabled="disabled"
    :class="classes"
    @input="onInput"
  />
</template>
