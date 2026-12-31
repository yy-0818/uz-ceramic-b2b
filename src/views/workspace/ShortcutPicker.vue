<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  GripVertical,
  LayoutDashboard,
  RotateCcw,
  X,
  LockKeyhole,
} from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'

type Link = { to: string; name: string; icon: Component }
const props = defineProps<{ available: Link[]; selected: Link[]; navigation: boolean }>()
const emit = defineEmits<{
  toggle: [path: string]
  move: [from: number, to: number]
  reset: []
  clear: []
}>()
const { t } = useI18n()
const sorting = ref(false)
const dragPin = ref<number>()
const preview = computed(() =>
  props.navigation
    ? [...props.selected, { name: t('desk.title'), to: '/workspace', icon: LayoutDashboard }]
    : props.selected.slice(0, 4),
)
function pinTouch(event: PointerEvent, i: number) {
  if (event.pointerType === 'mouse') return
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  dragPin.value = i
}
function pinDrop(event: PointerEvent) {
  if (event.pointerType === 'mouse' || dragPin.value === undefined) return
  const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-pin]')
  if (row) emit('move', dragPin.value, Number(row.dataset.pin))
  dragPin.value = undefined
}
</script>

<template>
  <section :id="navigation ? 'desk-nav' : 'desk-pins'" class="min-w-0">
    <header class="flex items-center gap-2 flex-wrap">
      <h2 class="mr-auto text-sm font-semibold">
        {{ t(navigation ? 'desk.bottomNav' : 'desk.pins') }}
        <span class="text-primary tabular-nums ml-1">{{ selected.length }}{{ navigation ? '/3' : '' }}</span>
      </h2>
      <button v-if="navigation" class="text-xs text-muted-foreground min-h-11 px-1" @click="emit('clear')">
        {{ t('common.clear') }}
      </button>
      <button class="inline-flex items-center gap-1 min-h-11 text-xs text-primary" @click="emit('reset')">
        <RotateCcw class="size-3.5" />
        {{ t(navigation ? 'gallery.default' : 'desk.reset') }}
      </button>
    </header>
    <div
      role="group"
      v-if="preview.length"
      class="grid grid-flow-col auto-cols-fr gap-1 rounded-xl bg-muted/60 p-2"
      :aria-label="t('desk.preview')"
    >
      <component
        v-for="item in preview"
        :is="navigation && item.to !== '/workspace' ? 'button' : 'div'"
        :key="item.to"
        class="flex flex-col gap-1 items-center text-xs min-w-0 text-center rounded-lg"
        :aria-label="navigation && item.to !== '/workspace' ? t('desk.unpinNav', { name: item.name }) : undefined"
        @click="navigation && item.to !== '/workspace' && emit('toggle', item.to)"
      >
        <span class="relative">
          <component :is="item.icon" class="rounded-xl bg-card text-primary size-10 p-2.5" />
          <component
            v-if="navigation"
            :is="item.to === '/workspace' ? LockKeyhole : X"
            class="absolute -right-1 -top-1 size-4 p-0.5 rounded-full bg-muted-foreground text-background"
            :class="{ 'bg-primary text-primary-foreground': item.to !== '/workspace' }"
          />
        </span>
        <span class="max-w-full">{{ item.name }}</span>
      </component>
    </div>
    <div class="my-2 flex gap-2 items-center">
      <p class="text-xs leading-relaxed text-muted-foreground flex-1">
        {{ t(navigation ? 'desk.navHint' : 'desk.pickHint') }}
      </p>
      <button
        v-if="!navigation && selected.length > 1"
        class="flex items-center gap-1 min-h-11 text-xs text-primary rounded-lg px-2 aria-pressed:bg-accent"
        :aria-pressed="sorting"
        @click="sorting = !sorting"
      >
        <ArrowUpDown class="size-4" />
        {{ t(sorting ? 'desk.pick' : 'inventory.sort') }}
      </button>
    </div>
    <div v-if="sorting && selected.length > 1" class="divide-y">
      <div
        v-for="(item, i) in selected"
        :key="item.to"
        class="flex gap-1 items-center text-sm"
        :class="{ 'bg-accent': dragPin === i }"
        draggable="true"
        :data-pin="i"
        @dragstart="dragPin = i"
        @dragover.prevent
        @drop.prevent="dragPin !== undefined && emit('move', dragPin, i)"
        @dragend="dragPin = undefined"
      >
        <span
          class="touch-none cursor-grab p-2"
          @pointerdown="pinTouch($event, i)"
          @pointerup="pinDrop"
          @pointercancel="dragPin = undefined"
        >
          <GripVertical class="size-4 text-muted-foreground" />
        </span>
        <component :is="item.icon" class="size-4 text-primary shrink-0" />
        <span class="flex-1">{{ item.name }}</span>
        <button
          :aria-label="t('desk.up') + item.name"
          :disabled="!i"
          class="p-3 disabled:opacity-30"
          @click="emit('move', i, i - 1)"
        >
          <ArrowUp class="size-4" />
        </button>
        <button
          :aria-label="t('desk.down') + item.name"
          :disabled="i === selected.length - 1"
          class="p-3 disabled:opacity-30"
          @click="emit('move', i, i + 1)"
        >
          <ArrowDown class="size-4" />
        </button>
      </div>
    </div>
    <div v-else class="grid grid-cols-2 gap-2">
      <button
        v-for="item in available"
        :key="item.to"
        type="button"
        class="flex min-w-0 items-center gap-1.5 rounded-xl border p-2 min-h-12 text-left text-sm disabled:opacity-50 hover:bg-muted aria-pressed:border-primary/40 aria-pressed:bg-accent aria-pressed:text-primary"
        :aria-pressed="selected.includes(item)"
        :disabled="navigation && selected.length >= 3 && !selected.includes(item)"
        @click="emit('toggle', item.to)"
      >
        <span v-if="navigation" class="shrink-0 text-center w-5 font-semibold">
          {{ selected.includes(item) ? selected.indexOf(item) + 1 : '+' }}
        </span>
        <component v-else :is="item.icon" class="size-4 shrink-0" />
        <span class="min-w-0">{{ item.name }}</span>
        <Check v-if="!navigation && selected.includes(item)" class="size-4 shrink-0 ml-auto" />
      </button>
    </div>
  </section>
</template>
