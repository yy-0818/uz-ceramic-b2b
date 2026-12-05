<script setup lang="ts">
defineProps<{ open: boolean }>()
</script>

<template>
  <div
    class="grid transition-[grid-template-rows,opacity] duration-200 ease-out"
    :style="{ gridTemplateRows: open ? '1fr' : '0fr', opacity: open ? 1 : 0 }"
  >
    <div class="min-h-0 overflow-hidden" :inert="!open" :aria-hidden="!open"><slot /></div>
  </div>
</template>
