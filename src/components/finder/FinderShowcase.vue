<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useIntersectionObserver } from '@vueuse/core'
import { ArrowLeft, ChevronLeft, ChevronRight, Images, X } from 'lucide-vue-next'
import ProductImage from '@/components/product/ProductImage.vue'
import ProductThumbnail from '@/components/product/ProductThumbnail.vue'
import { signal } from '@/lib/usageSignal'
import { useI18n } from '@/lib/i18n'
import type { ProductWithColors as Product } from '@/types/product'
import { sizeOf, useWords } from './tools'

const props = defineProps<{ rows: { p: Product }[] }>()
const w = useWords()
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const grid = ref<HTMLElement>()
const end = ref<HTMLElement>()
const back = ref<HTMLButtonElement>()
const active = ref(false)
const onlyPhotos = ref(true)
const selected = ref('')
const batch = 24
const limit = ref(batch)
const cover = (p: Product) => p.image_url || p.image_urls?.find(Boolean) || null
const photos = computed(() => props.rows.filter(({ p }) => cover(p)))
const items = computed(() => (onlyPhotos.value && photos.value.length ? photos.value : props.rows))
const index = computed(() => (selected.value ? items.value.findIndex(({ p }) => p.product_id === selected.value) : -1))
const photoIndex = computed(() => photos.value.findIndex(({ p }) => p.product_id === selected.value))
const current = computed(() => items.value[index.value]?.p)

function open() {
  selected.value = ''
  onlyPhotos.value = true
  limit.value = batch
  active.value = true
  dialog.value?.showModal()
}
function close() {
  dialog.value?.close()
}
defineExpose({ open, close })

useIntersectionObserver(
  end,
  (entries) => {
    if (entries.some((e) => e.target === end.value && e.isIntersecting)) limit.value += batch
  },
  { root: grid, rootMargin: '0px 0px 480px 0px' },
)

function filter(value: boolean) {
  onlyPhotos.value = value
  limit.value = batch
  grid.value?.scrollTo(0, 0)
}
function step(delta: number) {
  const next = photos.value[photoIndex.value + delta]
  if (current.value && next) selected.value = next.p.product_id
}
watch(selected, async (id, previous) => {
  if (!id) return
  signal('view', [id])
  if (!previous) {
    await nextTick()
    back.value?.focus()
  }
})
async function returnToGrid() {
  const position = index.value
  limit.value = Math.max(limit.value, position + 1)
  selected.value = ''
  await nextTick()
  const card = grid.value?.querySelectorAll('button')[position]
  card?.focus({ preventScroll: true })
  card?.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <dialog
    ref="dialog"
    class="showcase"
    :aria-label="w('display')"
    @close="active = false"
    @cancel="current && ($event.preventDefault(), returnToGrid())"
    @keydown.left.prevent="step(-1)"
    @keydown.right.prevent="step(1)"
  >
    <header class="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2 sm:px-6">
      <template v-if="current">
        <button ref="back" :aria-label="w('all')" @click="returnToGrid"><ArrowLeft :size="19" /></button>
        <div class="min-w-0 flex-1 [overflow-wrap:anywhere]" aria-live="polite">
          <strong>{{ current.model }}</strong>
          <div class="text-xs text-muted-foreground">
            {{ sizeOf(current) }} · {{ photoIndex + 1 }} / {{ photos.length }}
          </div>
        </div>
      </template>
      <template v-else>
        <h2 class="hidden items-center gap-2 text-base font-semibold sm:flex">
          <Images :size="19" />
          {{ w('display') }}
        </h2>
        <div v-if="photos.length && photos.length < rows.length" class="flex rounded-xl bg-muted p-1">
          <button :aria-pressed="onlyPhotos" @click="filter(true)">{{ w('photos') }} · {{ photos.length }}</button>
          <button :aria-pressed="!onlyPhotos" @click="filter(false)">{{ w('all') }} · {{ rows.length }}</button>
        </div>
        <span v-else class="text-sm text-muted-foreground">{{ w('all') }} · {{ rows.length }}</span>
      </template>
      <button class="ml-auto border" :aria-label="w('exit')" @click="close">
        <span class="hidden sm:inline">{{ w('exit') }}</span>
        <X :size="18" />
      </button>
    </header>
    <div
      v-if="active"
      v-show="!current"
      ref="grid"
      class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-6"
    >
      <div class="gallery">
        <button
          v-for="{ p } in items.slice(0, limit)"
          :key="p.product_id"
          class="card"
          :disabled="!cover(p)"
          @click="selected = p.product_id"
        >
          <ProductThumbnail v-if="cover(p)" :url="cover(p)" class="aspect-[4/3] w-full rounded-none border-0" />
          <span v-else class="grid aspect-[4/3] w-full place-items-center bg-muted text-xs text-muted-foreground">
            {{ t('customer.catalog.noImage') }}
          </span>
          <strong class="px-3 pt-2 text-sm [overflow-wrap:anywhere]">{{ p.model }}</strong>
          <span class="px-3 pb-3 pt-0.5 text-xs text-muted-foreground">{{ sizeOf(p) }}</span>
        </button>
      </div>
      <div v-if="limit < items.length" ref="end" :key="limit" class="h-px" />
      <p v-if="!items.length" class="py-16 text-center">{{ w('empty') }}</p>
    </div>
    <section v-if="active && current" class="flex min-h-0 flex-1 flex-col p-2 sm:p-4">
      <ProductImage
        :key="current.product_id"
        class="min-h-0 flex-1"
        :url="current.image_url"
        :urls="current.image_urls"
        :model="current.model"
        variant="detail"
        showcase
        :lazy="false"
      />
      <div class="flex justify-center gap-3 pt-2">
        <button class="border bg-card" :disabled="photoIndex === 0" @click="step(-1)">
          <ChevronLeft :size="18" />
          {{ w('previousModel') }}
        </button>
        <button class="border bg-card" :disabled="photoIndex === photos.length - 1" @click="step(1)">
          {{ w('nextModel') }}
          <ChevronRight :size="18" />
        </button>
      </div>
    </section>
  </dialog>
</template>
<style scoped>
.showcase {
  @apply m-0 max-h-none max-w-none bg-background text-foreground;
  width: 100%;
  height: 100dvh;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
}
.showcase[open] {
  @apply flex flex-col overflow-hidden;
}
.showcase::backdrop {
  background: hsl(var(--background));
}
.gallery {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 235px), 1fr));
  gap: clamp(10px, 1.1vw, 20px);
}
@media (max-width: 540px) {
  .gallery {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
button {
  @apply inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-medium;
}
button:enabled:hover {
  @apply bg-muted;
}
button[aria-pressed] {
  @apply min-h-9 rounded-lg px-2 text-xs sm:px-3 sm:text-sm;
}
button[aria-pressed='true'] {
  @apply bg-primary text-primary-foreground;
}
button.card {
  @apply flex min-w-0 flex-col items-start justify-start gap-0 overflow-hidden rounded-xl border bg-card p-0 text-left;
}
.card:enabled:hover {
  @apply border-primary/60 bg-card shadow-md;
}
section button:disabled {
  opacity: 0.4;
}
</style>
