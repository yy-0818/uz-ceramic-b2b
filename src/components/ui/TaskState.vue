<script setup lang="ts">
import { CircleAlert, GalleryVerticalEnd, PackageSearch, ShoppingCart, ClipboardList, Bookmark } from 'lucide-vue-next'
const icons = {
  gallery: GalleryVerticalEnd,
  search: PackageSearch,
  cart: ShoppingCart,
  orders: ClipboardList,
  saved: Bookmark,
  error: CircleAlert,
}
defineProps<{ kind: keyof typeof icons; title: string; hint?: string }>()
</script>

<template>
  <section
    :role="kind === 'error' ? 'alert' : 'status'"
    class="task-state mx-auto flex w-full min-w-0 flex-col items-center justify-center gap-3 px-4 py-8 text-center [overflow-wrap:anywhere] sm:py-12"
  >
    <span
      class="grid size-14 place-items-center rounded-2xl"
      :class="kind === 'error' ? 'bg-destructive/10 text-destructive' : 'bg-primary/[.08] text-primary'"
    >
      <component :is="icons[kind]" aria-hidden="true" class="size-7" :stroke-width="1.65" />
    </span>
    <div class="max-w-sm">
      <p class="text-base font-semibold text-foreground">{{ title }}</p>
      <p v-if="hint" class="mt-1 text-sm leading-relaxed text-muted-foreground">{{ hint }}</p>
    </div>
    <div v-if="$slots.default" class="flex max-w-full flex-wrap items-center justify-center gap-2 pt-1"><slot /></div>
  </section>
</template>

<style scoped>
.task-state :deep(:is(button, a)) {
  max-width: 100%;
  white-space: normal;
  min-height: 44px;
  height: auto;
  padding-block: 0.625rem;
}
</style>
