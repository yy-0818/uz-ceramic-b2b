<script setup lang="ts">
defineProps<{ class?: string }>()
</script>

<template>
  <h3 :class="['min-w-0 break-words text-lg font-semibold leading-snug tracking-tight', $props.class]">
    <slot />
  </h3>
</template>
