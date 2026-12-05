<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from 'radix-vue'
import { X } from 'lucide-vue-next'
import { cn } from '@/lib/utils'
import { useI18n } from '@/lib/i18n'

const props = withDefaults(
  defineProps<{
    open: boolean
    title?: string
    description?: string
    class?: string
    busy?: boolean
    size?: 'sm' | 'md' | 'lg' | 'xl'
  }>(),
  { busy: false, size: 'md' },
)
const emit = defineEmits<{ 'update:open': [value: boolean] }>()
const { t } = useI18n()
const id = `dialog-${useId()}`
const returnFocus = ref<HTMLElement | null>(null)
const sizes = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }

watch(
  () => props.open,
  (open) => {
    if (open && document.activeElement instanceof HTMLElement) returnFocus.value = document.activeElement
  },
  { immediate: true, flush: 'sync' },
)

const updateOpen = (open: boolean) => {
  if (!open && props.busy) return
  emit('update:open', open)
}
const onDismiss = (event: Event) => {
  if (props.busy) event.preventDefault()
}
const onOpenAutoFocus = (event: Event) => {
  const input = document
    .getElementById(id)
    ?.querySelector<HTMLElement>(
      '[autofocus], input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])',
    )
  if (input) {
    event.preventDefault()
    input.focus({ preventScroll: true })
  }
}
const onCloseAutoFocus = (event: Event) => {
  if (returnFocus.value?.isConnected) {
    event.preventDefault()
    returnFocus.value.focus({ preventScroll: true })
  }
}
</script>

<template>
  <DialogRoot :open="open" @update:open="updateOpen">
    <DialogPortal>
      <DialogOverlay class="dialog-overlay fixed inset-0 z-[100] bg-slate-950/45 backdrop-blur-sm" />
      <div
        class="dialog-positioner pointer-events-none fixed inset-0 z-[101] flex items-center justify-center p-3 sm:p-6"
      >
        <DialogContent
          :id="id"
          :class="
            cn(
              'dialog-content pointer-events-auto relative flex max-h-[calc(100dvh-1.5rem)] w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border/80 bg-card text-foreground shadow-2xl sm:max-h-[calc(100dvh-3rem)]',
              sizes[size],
              props.class,
            )
          "
          :aria-busy="busy || undefined"
          @interact-outside="onDismiss"
          @escape-key-down="onDismiss"
          @open-auto-focus="onOpenAutoFocus"
          @close-auto-focus="onCloseAutoFocus"
        >
          <header class="shrink-0 border-b border-border/70 px-5 py-5 pr-14 sm:px-6 sm:pr-14">
            <DialogTitle class="text-lg font-semibold tracking-tight">
              {{ title || t('common.dialogTitle') }}
            </DialogTitle>
            <DialogDescription
              :class="description ? 'mt-1.5 text-sm leading-relaxed text-muted-foreground' : 'sr-only'"
            >
              {{ description || title || t('common.dialogTitle') }}
            </DialogDescription>
          </header>
          <div class="dialog-body min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
            <slot />
          </div>
          <footer
            v-if="$slots.footer"
            class="dialog-footer shrink-0 border-t border-border/70 bg-muted/35 px-5 py-4 sm:px-6"
          >
            <slot name="footer" />
          </footer>
          <DialogClose
            type="button"
            :disabled="busy"
            :aria-label="t('common.close')"
            class="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35"
          >
            <X class="h-4 w-4" />
          </DialogClose>
        </DialogContent>
      </div>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
.dialog-overlay[data-state='open'] {
  animation: dialog-overlay-in 180ms ease-out;
}
.dialog-overlay[data-state='closed'] {
  animation: dialog-overlay-in 140ms ease-in reverse;
}
.dialog-content[data-state='open'] {
  animation: dialog-content-in 220ms cubic-bezier(0.16, 1, 0.3, 1);
}
.dialog-content[data-state='closed'] {
  animation: dialog-content-in 140ms ease-in reverse;
}
.dialog-body > form > .dialog-actions:last-child {
  margin-top: 1.5rem;
}
.dialog-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.5rem;
  padding-top: 1rem;
  border-top: 1px solid hsl(var(--border) / 0.7);
}
@keyframes dialog-overlay-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@keyframes dialog-content-in {
  from {
    opacity: 0;
    transform: translateY(12px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}
@media (prefers-reduced-motion: reduce) {
  .dialog-overlay,
  .dialog-content {
    animation: none !important;
  }
}
</style>
