<script setup lang="ts">
import { ref, shallowRef, computed, watch } from 'vue'
import { X, BookOpen, Check, Trash2 } from 'lucide-vue-next'
import { useSelectionWords } from '@/lib/selectionWords'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
import { sample, paving, sheet, type Choice } from '@/lib/sampleBoard'
import type { ProductWithColors } from '@/composables/useProducts'
const props = defineProps<{ product?: ProductWithColors }>()
const w = useSelectionWords()
const { t } = useI18n()
const modal = ref<HTMLDialogElement>()
const visible = ref(false)
const current = computed(() => props.product && sample(props.product))
const offset = ref(false)
const preview = shallowRef<HTMLCanvasElement>()
// Reuse encoded previews when other rows or clipboard feedback change.
const images = new WeakMap<HTMLCanvasElement, string>()
function image(canvas: HTMLCanvasElement) {
  let url = images.get(canvas)
  if (!url) {
    url = canvas.toDataURL('image/jpeg', 0.9)
    images.set(canvas, url)
  }
  return url
}
const busy = ref(false)
const choices = shallowRef<Choice[]>([])
const feedback = ref('')
const manual = ref(false)
const pattern = (value: boolean) => w(value ? 'offset' : 'grid')
function open() {
  offset.value = choices.value.find((i) => i.id === current.value?.id)?.offset ?? false
  visible.value = true
  modal.value?.showModal()
}
watch([visible, current, offset], async ([show, s, shift], _, cleanup) => {
  feedback.value = ''
  manual.value = false
  preview.value = undefined
  busy.value = false
  if (!show || !s) return
  let live = true
  cleanup(() => (live = false))
  busy.value = true
  try {
    const result = await paving(s, shift)
    if (live) preview.value = result
  } catch {
    /* A blocked image must not prevent a text selection. */
  } finally {
    if (live) busy.value = false
  }
})
const selected = computed(() => choices.value.some((i) => i.id === current.value?.id && i.offset === offset.value))
function remove(id: string) {
  choices.value = choices.value.filter((i) => i.id !== id)
}
function add() {
  const s = current.value
  if (!s || busy.value) return
  const next = { id: s.id, model: s.model, size: s.size, offset: offset.value, preview: preview.value }
  const others = choices.value.filter((i) => i.id !== s.id)
  if (others.length < 8) choices.value = [...others, next]
}
const text = computed(() =>
  [
    'TilePort · ' + w('board'),
    ...choices.value.map((i, n) => [n + 1 + '. ' + i.model, i.size, pattern(i.offset)].filter(Boolean).join(' · ')),
    w('notice'),
  ].join('\n'),
)
const poster = computed(() => sheet(choices.value, w('board'), w('notice'), pattern).toDataURL('image/jpeg', 0.92))
watch(text, () => {
  feedback.value = ''
  manual.value = false
})
async function copy() {
  try {
    await navigator.clipboard.writeText(text.value)
    feedback.value = w('copied')
  } catch {
    manual.value = true
  }
}
const nativeShare = typeof navigator.share === 'function'
async function share() {
  try {
    const payload: ShareData = { text: text.value }
    const file = new File([Uint8Array.from(atob(poster.value.split(',')[1]), (c) => c.charCodeAt(0))], 'TilePort.jpg', {
      type: 'image/jpeg',
    })
    if (navigator.canShare?.({ files: [file] })) payload.files = [file]
    await navigator.share(payload)
  } catch (e) {
    if ((e as Error).name !== 'AbortError') manual.value = true
  }
}
</script>
<template>
  <button
    class="text-primary rounded-lg inline-flex items-center gap-1 min-h-10 px-2 bg-primary/10 font-semibold"
    @click="open"
  >
    <BookOpen class="size-4" />
    {{ w('board') }} {{ choices.length || '' }}
  </button>
  <dialog
    ref="modal"
    class="sample-board m-auto w-[min(95vw,36rem)] max-h-[90dvh] rounded-2xl bg-card text-card-foreground shadow-xl overflow-y-auto overscroll-contain backdrop:bg-black/60 text-sm"
    :aria-label="w('board')"
    @close="visible = false"
  >
    <header class="sticky top-0 z-10 flex items-center justify-between px-4 border-b bg-card">
      <strong>{{ w('board') }} · {{ choices.length }} / 8</strong>
      <button autofocus class="grid place-items-center size-11" :aria-label="t('common.close')" @click="modal?.close()">
        <X class="size-5" />
      </button>
    </header>
    <div v-if="visible" class="p-4 space-y-3 [overflow-wrap:anywhere]">
      <template v-if="current">
        <div class="flex justify-between items-center flex-wrap gap-1">
          <strong class="text-base">{{ current.model }}</strong>
          <span class="text-muted-foreground">{{ current.size }}</span>
        </div>
        <div class="rounded-xl aspect-video overflow-hidden grid place-items-center bg-muted" :aria-busy="busy">
          <img v-if="preview" :src="image(preview)" :alt="w('layout')" class="w-full" />
          <span v-else class="px-4 text-center">{{ busy ? t('common.loading') : w('fallback') }}</span>
        </div>
        <div class="grid grid-cols-2 bg-muted rounded-xl p-1 gap-1">
          <button
            v-for="value in [false, true]"
            :key="String(value)"
            class="rounded-lg py-2 aria-pressed:bg-card aria-pressed:shadow-sm aria-pressed:text-primary"
            :aria-pressed="value === offset"
            @click="offset = value"
          >
            {{ pattern(value) }}
          </button>
        </div>
        <Button
          class="w-full"
          :disabled="busy || selected || (choices.length >= 8 && !choices.some((i) => i.id === current?.id))"
          @click="add"
        >
          <Check v-if="selected" class="size-4" />
          {{ selected ? w('added') : w('add') }}
        </Button>
      </template>
      <p class="text-xs text-muted-foreground">{{ w('notice') }} · {{ w('privacy') }}</p>
      <div v-for="item in choices" :key="item.id" class="border-t pt-2 flex items-center gap-3">
        <img v-if="item.preview" class="w-20 aspect-video rounded-lg" :src="image(item.preview)" alt="" />
        <div class="flex-1 min-w-0">
          <strong>{{ item.model }}</strong>
          <p class="text-xs text-muted-foreground">{{ item.size }} {{ pattern(item.offset) }}</p>
        </div>
        <button
          class="size-11 grid place-items-center"
          :aria-label="w('remove') + ' ' + item.model"
          @click="remove(item.id)"
        >
          <Trash2 class="size-4" />
        </button>
      </div>
      <template v-if="choices.length">
        <div class="flex flex-wrap gap-2">
          <Button v-if="nativeShare" @click="share">{{ w('share') }}</Button>
          <Button variant="outline" @click="copy">{{ w('copy') }}</Button>
          <a
            class="inline-flex items-center px-3 min-h-11 rounded-lg text-primary bg-primary/10"
            :href="poster"
            download="TilePort.jpg"
          >
            {{ w('save') }}
          </a>
        </div>
        <textarea
          v-if="manual"
          readonly
          :aria-label="w('copy')"
          class="bg-muted w-full rounded-xl p-2"
          :value="text"
          rows="5"
        />
        <p role="status">{{ feedback }}</p>
      </template>
    </div>
  </dialog>
</template>
