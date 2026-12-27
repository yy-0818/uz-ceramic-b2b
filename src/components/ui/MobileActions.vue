<script setup lang="ts">
import { computed, onDeactivated, ref, watch } from 'vue'
import { Ellipsis } from 'lucide-vue-next'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'radix-vue'
import { useI18n } from '@/lib/i18n'
import { useActionMenu } from '@/composables/useActionMenu'

const props = defineProps<{ label?: string; inline?: boolean }>()
const { t } = useI18n()
const open = ref(false)
const trigger = ref<HTMLButtonElement>()
function close() {
  open.value = false
}
const { phone, sideways, placement, onCloseAutoFocus } = useActionMenu(open, () => trigger.value, close)
const compact = computed(() => !props.inline && phone.value)
watch(compact, close)
onDeactivated(close)

// Dialogs must stay outside the transient slot. Give them a persistent return target.
function select(event: MouseEvent) {
  if (!(event.target instanceof Element) || !event.target.closest('button:enabled, a[href]')) return
  trigger.value?.focus({ preventScroll: true })
  close()
}
</script>

<template>
  <slot v-if="!compact" :mobile="false" />
  <PopoverRoot v-else v-model:open="open">
    <PopoverTrigger as-child>
      <button
        ref="trigger"
        type="button"
        class="mobile-more"
        :aria-label="label || t('common.more')"
        :title="label || t('common.more')"
      >
        <Ellipsis :size="21" />
      </button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :aria-label="label || t('common.more')"
        v-bind="placement"
        :side="sideways ? 'left' : 'bottom'"
        :align="sideways ? 'center' : 'end'"
        :side-offset="5"
        @close-auto-focus="onCloseAutoFocus"
        class="menu-surface max-h-[var(--radix-popover-content-available-height)] w-64 overflow-y-auto overscroll-contain p-2"
      >
        <div class="mobile-actions" data-no-pull @click.capture="select">
          <slot :mobile="true" />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style scoped>
button.mobile-more {
  @apply inline-flex size-11 shrink-0 items-center justify-center rounded-xl p-0 text-primary transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted;
}
.mobile-actions {
  @apply grid min-w-0 text-sm;
}
.mobile-actions :deep(:is(button, a)) {
  @apply flex w-full min-w-0 h-auto min-h-11 items-center justify-start gap-3 whitespace-normal rounded-xl border-0 bg-transparent px-3 py-2 text-left text-sm font-medium shadow-none hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring;
  overflow-wrap: anywhere;
}
.mobile-actions :deep(svg) {
  @apply size-4 shrink-0 text-primary;
}
.mobile-actions :deep(.text-destructive svg) {
  color: inherit;
}
.mobile-actions :deep(.action-label) {
  @apply inline;
}
.mobile-actions :deep([aria-pressed='true']),
.mobile-actions :deep([aria-expanded='true']) {
  @apply bg-primary/10 text-primary font-semibold;
}
.mobile-actions :deep(.view-modes) {
  @apply mb-2 flex rounded-xl bg-muted p-1 gap-1 order-first;
}
.mobile-actions :deep(.view-modes button) {
  @apply flex-1 flex-col justify-center min-h-14 gap-1 px-1 text-xs text-center text-muted-foreground;
}
.mobile-actions :deep(.view-modes svg) {
  color: inherit;
}
.mobile-actions :deep(.view-modes button[aria-pressed='true']) {
  @apply bg-card font-semibold text-primary shadow-sm;
}
</style>
