<script setup lang="ts">
defineOptions({ inheritAttrs: false })
</script>
<template>
  <section
    class="history-scroll flex flex-col min-h-0 min-w-0 flex-1 overflow-y-auto rounded-xl border bg-card p-3 text-card-foreground"
  >
    <slot />
    <div v-if="$slots.footer" class="shrink-0 bg-card pt-2"><slot name="footer" /></div>
  </section>
</template>
