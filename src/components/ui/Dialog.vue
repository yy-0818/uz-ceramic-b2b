<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core'
import { computed, inject, onBeforeUnmount, ref, useId, watch } from 'vue'
import { routeLocationKey } from 'vue-router'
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
import { excludePageRefresh } from '@/composables/usePageRefresh'
import { cn } from '@/lib/utils'
import { useI18n } from '@/lib/i18n'

excludePageRefresh()
const props = withDefaults(
  defineProps<{
    open: boolean
    title?: string
    description?: string
    class?: string
    busy?: boolean
    focusContent?: boolean
    lightbox?: boolean
    lightboxDrag?: number
    followKeyboard?: boolean
    mobileFullscreen?: boolean
    bottomSheet?: boolean
    mobileForm?: boolean
    swipeToClose?: boolean
    size?: 'sm' | 'md' | 'lg' | 'xl'
  }>(),
  { busy: false, size: 'md' },
)
const emit = defineEmits<{ 'update:open': [value: boolean] }>()
const { t } = useI18n()
const id = `dialog-${useId()}`
const origin = ref('50% 50%')
const returnFocus = ref<HTMLElement | null>(null)
const viewportStyle = ref<Record<string, string>>({})
const route = inject(routeLocationKey, null)
const sizes = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }

const updateViewport = () => {
  const viewport = window.visualViewport
  viewportStyle.value = viewport ? { top: `${viewport.offsetTop}px`, height: `${viewport.height}px` } : {}
}
const stopViewport = () => {
  window.visualViewport?.removeEventListener('resize', updateViewport)
  window.visualViewport?.removeEventListener('scroll', updateViewport)
}
watch(
  () => [props.open, props.lightbox && !props.followKeyboard] as const,
  ([open, fixedViewport]) => {
    stopViewport()
    if (fixedViewport) viewportStyle.value = {}
    if (!open || fixedViewport) return
    updateViewport()
    window.visualViewport?.addEventListener('resize', updateViewport)
    window.visualViewport?.addEventListener('scroll', updateViewport)
  },
  { immediate: true },
)
onBeforeUnmount(stopViewport)
if (route)
  watch(
    () => route.fullPath,
    () => emit('update:open', false),
  )

watch(
  () => props.open,
  (open) => {
    if (open && document.activeElement instanceof HTMLElement) {
      const trigger = document.activeElement
      returnFocus.value = trigger
      const bounds = trigger.getBoundingClientRect()
      const axis = (center: number, size: number) => Math.min(85, Math.max(15, (100 * center) / size))
      origin.value =
        trigger === document.body
          ? '50% 50%'
          : axis(bounds.x + bounds.width / 2, innerWidth) + '% ' + axis(bounds.y + bounds.height / 2, innerHeight) + '%'
    }
  },
  { immediate: true, flush: 'sync' },
)

const updateOpen = (open: boolean) => {
  if (!open && props.busy) return
  emit('update:open', open)
}
const compact = useMediaQuery('(max-width:639px)')
const bottomSheet = computed(() => props.bottomSheet || (props.mobileForm && compact.value))
// Edited forms keep an explicit Close action. Swiping a header cannot discard drafts.
const edited = ref(false)
const swipeToClose = computed(() => props.swipeToClose || (props.mobileForm && compact.value && !edited.value))
const dragOffset = ref(0)
let dragStart = 0
const dragging = ref(false)
function startDrag(event: PointerEvent) {
  if (!swipeToClose.value || !bottomSheet.value || props.busy || !event.isPrimary || event.button !== 0) return
  const header = event.currentTarget as HTMLElement
  if ((event.target as HTMLElement).closest('button, a, input')) return
  dragging.value = true
  header.setPointerCapture(event.pointerId)
  dragStart = event.clientY
}
function drag(event: PointerEvent) {
  if (swipeToClose.value && (event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId))
    dragOffset.value = Math.max(0, event.clientY - dragStart)
}
function cancelDrag() {
  dragging.value = false
  if (props.open) dragOffset.value = 0
}
function endDrag(event: PointerEvent) {
  if (!swipeToClose.value || !(event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) return
  dragging.value = false
  if (event.clientY - dragStart >= 64) updateOpen(false)
  else dragOffset.value = 0
}
watch(
  () => props.open,
  (open) => {
    dragging.value = false
    if (open) {
      dragOffset.value = 0
      edited.value = false
    }
  },
)
const onDismiss = (event: Event) => {
  // iPhone Mirroring sends a mouse press at (-1, -1) before the real touch.
  // Let the touch decide whether the user tapped outside the dialog.
  const pointer = event instanceof CustomEvent ? event.detail?.originalEvent : undefined
  const mirroredPress =
    pointer instanceof PointerEvent &&
    pointer.type === 'pointerdown' &&
    pointer.pointerType === 'mouse' &&
    pointer.target === document.documentElement &&
    pointer.clientX === -1 &&
    pointer.clientY === -1
  if (props.busy || mirroredPress) event.preventDefault()
}
const onOpenAutoFocus = (event: Event) => {
  // Opening a mobile form must not summon the keyboard and hide its actions.
  if (props.focusContent || window.matchMedia('(max-width: 639px)').matches) {
    event.preventDefault()
    document.getElementById(id)?.focus({ preventScroll: true })
    return
  }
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
      <DialogOverlay
        class="dialog-overlay fixed inset-0"
        :data-swipe="swipeToClose || undefined"
        :style="
          swipeToClose
            ? { opacity: Math.max(0.25, 1 - dragOffset / 240), transition: dragging ? 'none' : 'opacity 190ms' }
            : lightbox && lightboxDrag
              ? { opacity: Math.max(0.12, 1 - lightboxDrag / 260) }
              : undefined
        "
        :class="
          bottomSheet
            ? 'z-[104] bg-black/25'
            : lightbox
              ? 'dialog-lightbox-overlay z-[102] bg-black/30 dark:bg-black/55'
              : 'z-[100] bg-black/30 dark:bg-black/55'
        "
      />
      <div
        :style="viewportStyle"
        class="dialog-positioner pointer-events-none fixed inset-x-0 top-0 flex h-dvh justify-center"
        :class="
          mobileFullscreen && lightbox
            ? 'dialog-fullscreen-positioner z-[103] items-center p-2 sm:p-5'
            : bottomSheet
              ? mobileForm
                ? 'z-[105] items-end px-3'
                : 'z-[105] items-end'
              : lightbox
                ? 'dialog-inset z-[103] items-center p-2 sm:p-5 [--dialog-gap:0.5rem] sm:[--dialog-gap:1.25rem]'
                : 'dialog-inset z-[101] items-center p-3 sm:p-6 [--dialog-gap:0.75rem] sm:[--dialog-gap:1.5rem]'
        "
      >
        <DialogContent
          :id="id"
          :style="{
            transformOrigin: bottomSheet ? 'bottom center' : origin,
            transition: swipeToClose && !dragging ? 'translate 230ms cubic-bezier(.18,.9,.27,1)' : undefined,
            translate: dragOffset
              ? '0 ' + dragOffset + 'px'
              : lightbox && lightboxDrag
                ? '0 ' + lightboxDrag + 'px'
                : undefined,
            opacity: lightbox && lightboxDrag ? Math.max(0.55, 1 - lightboxDrag / 600) : undefined,
          }"
          :class="
            cn(
              'dialog-content glass pointer-events-auto relative flex max-h-full w-full min-h-0 min-w-0 flex-col overflow-hidden surface-dialog rounded-2xl border border-border/60 bg-card text-foreground',
              sizes[size],
              lightbox && 'dialog-lightbox-content',
              mobileFullscreen && lightbox && 'dialog-fullscreen-content',
              bottomSheet &&
                'dialog-bottom-sheet max-h-[82%] rounded-b-none border-b-0 pb-[env(safe-area-inset-bottom)]',
              props.class,
            )
          "
          :aria-busy="busy || undefined"
          @interact-outside="onDismiss"
          @escape-key-down="onDismiss"
          @open-auto-focus="onOpenAutoFocus"
          @close-auto-focus="onCloseAutoFocus"
        >
          <header
            class="shrink-0 border-b border-border/50 px-4 py-4 pr-14 sm:px-6 sm:py-5 sm:pr-14"
            :class="{
              'relative touch-none select-none cursor-grab active:cursor-grabbing': bottomSheet && swipeToClose,
            }"
            @pointerdown="startDrag"
            @pointermove="drag"
            @pointerup="endDrag"
            @lostpointercapture="cancelDrag"
          >
            <span
              v-if="bottomSheet && swipeToClose"
              aria-hidden="true"
              class="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-muted-foreground/30"
            />
            <DialogTitle class="break-words text-lg font-semibold tracking-tight">
              {{ title || t('common.dialogTitle') }}
            </DialogTitle>
            <DialogDescription
              :class="
                description
                  ? 'mt-1.5 max-h-[38dvh] overflow-y-auto whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground'
                  : 'sr-only'
              "
            >
              {{ description || title || t('common.dialogTitle') }}
            </DialogDescription>
          </header>
          <div
            @input.capture="edited = true"
            @change.capture="edited = true"
            @click.capture="mobileForm && (edited = true)"
            class="dialog-body min-h-0 flex-auto overflow-y-auto overscroll-none px-4 py-4 sm:px-6 sm:py-5"
          >
            <slot />
          </div>
          <footer
            v-if="$slots.footer"
            class="dialog-footer shrink-0 border-t border-border/50 bg-muted/25 px-4 py-3 sm:px-6 sm:py-4"
          >
            <slot name="footer" />
          </footer>
          <DialogClose
            type="button"
            :disabled="busy"
            :aria-label="t('common.close')"
            class="absolute right-2 top-2 z-20 flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35"
          >
            <X class="h-4 w-4" />
          </DialogClose>
        </DialogContent>
      </div>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
@media (max-width: 639px), (max-width: 1023px) and (pointer: coarse) {
  .dialog-positioner.dialog-inset {
    padding-top: max(var(--dialog-gap), var(--safe-top));
    padding-left: max(var(--dialog-gap), var(--safe-left));
    padding-right: max(var(--dialog-gap), var(--safe-right));
    padding-bottom: max(var(--dialog-gap), var(--safe-bottom));
  }
  .dialog-positioner.dialog-fullscreen-positioner {
    padding: 0;
  }
  .dialog-content.dialog-fullscreen-content {
    height: 100%;
    max-width: none;
    border: 0;
    border-radius: 0;
  }
}

.dialog-content.surface-dialog:not(.dialog-lightbox-content) {
  background: hsl(var(--card) / 0.975);
}
.dialog-overlay[data-state='open'] {
  animation: dialog-overlay-in 180ms ease-out;
}
.dialog-overlay[data-state='closed'] {
  animation: dialog-overlay-in 140ms ease-in reverse;
}
.dialog-content[data-state='open'] {
  animation: dialog-content-in 230ms cubic-bezier(0.2, 0.82, 0.24, 1);
}
.dialog-content[data-state='closed'] {
  animation: dialog-content-out 155ms ease-in both;
}
/* The viewer and its backdrop mount together, including inside a product dialog. */
.dialog-lightbox-overlay[data-state],
.dialog-lightbox-content[data-state] {
  animation: none;
}
.dialog-bottom-sheet[data-state='open'] {
  animation: dialog-sheet-in 280ms cubic-bezier(0.2, 0.86, 0.25, 1);
}
.dialog-bottom-sheet[data-state='closed'] {
  animation: dialog-sheet-in 180ms ease-in reverse;
}
@keyframes dialog-sheet-in {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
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
@media (max-width: 639px) {
  .dialog-footer > div,
  .dialog-actions {
    flex-wrap: wrap;
  }
  .dialog-footer button,
  .dialog-actions button {
    min-height: 44px;
    flex: 1 1 auto;
  }
}
.dialog-overlay:not(.dialog-lightbox-overlay) {
  -webkit-backdrop-filter: blur(5px) saturate(85%);
  backdrop-filter: blur(5px) saturate(85%);
}
.dialog-overlay[data-swipe] {
  -webkit-backdrop-filter: blur(1.5px);
  backdrop-filter: blur(1.5px);
}
@keyframes dialog-content-out {
  to {
    opacity: 0;
    transform: translateY(8px) scale(0.94);
  }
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
    transform: translateY(12px) scale(0.89);
  }
  65% {
    opacity: 1;
    transform: translateY(-2px) scale(1);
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
