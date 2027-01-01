<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpToLine,
  Check,
  GripVertical,
  LayoutDashboard,
  Plus,
  RotateCcw,
  X,
  LockKeyhole,
} from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { MOBILE_NAV_SLOTS, mobileLabel } from '@/lib/mobileNav'
import { useShortcutDrag } from './useShortcutDrag'

type Link = { to: string; name: string; icon: Component }
const props = defineProps<{ available: Link[]; selected: Link[]; navigation: boolean }>()
const showLabels = defineModel<boolean>('showLabels', { default: false })
const emit = defineEmits<{
  toggle: [path: string]
  move: [from: number, to: number]
  reset: []
  clear: []
  setNavigation: [paths: string[]]
}>()
const { t } = useI18n()
const sorting = ref(false)
const preview = ref<HTMLElement>()
const position = ref<number>()
const candidate = ref<string>()
const feedback = ref('')
const slots = computed(() =>
  Array.from({ length: props.navigation ? MOBILE_NAV_SLOTS : 4 }, (_, i) => props.selected[i]),
)
const paths = computed(() => props.selected.map((item) => item.to))
const pending = computed(() => props.available.find((item) => item.to === candidate.value))
const drag = useShortcutDrag(move)
const { source, target } = drag
function title(item: Link) {
  return props.navigation ? mobileLabel(item, t) : item.name
}
function slotName(i: number, item?: Link) {
  return t('desk.slotPosition', { n: i + 1, name: item ? title(item) : t('desk.slotAdd') })
}
function cancel(message = '') {
  position.value = undefined
  candidate.value = undefined
  feedback.value = message
}
function move(from: number, to: number) {
  const item = props.selected[from]
  if (!item || !props.selected[to] || from === to) return
  if (props.navigation) {
    const next = paths.value.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    emit('setNavigation', next)
  } else emit('move', from, to)
  cancel(slotName(to, item))
}

// A replacement exchanges positions; a drag inserts at the drop position.
// The saved list is dense, so choosing any empty slot appends to the end.
function place(item: Link, index: number) {
  const order = paths.value
  const from = order.indexOf(item.to)
  const at = Math.min(index, order.length)
  if (at === from) return cancel()
  if (at === order.length) {
    if (from !== -1) return move(from, order.length - 1)
    emit('toggle', item.to)
  } else if (props.navigation) {
    const next = order.slice()
    if (from !== -1) next[from] = order[at]
    next[at] = item.to
    emit('setNavigation', next)
  } else {
    const start = from === -1 ? order.length : from
    if (from === -1) emit('toggle', item.to)
    emit('move', start, at)
    // Restore the displaced shortcut at the old position, retaining all pins.
    if (Math.abs(start - at) > 1) emit('move', at + Math.sign(start - at), start)
  }
  cancel(slotName(at, item))
}
function selectSlot(index: number, event?: MouseEvent) {
  if (event && drag.ignoreClick(event)) return
  if (pending.value) return place(pending.value, index)
  const previous = position.value
  cancel()
  if (previous !== index) position.value = index
}
function pickPosition(item: Link) {
  if (position.value !== undefined) return place(item, position.value)
  const same = candidate.value === item.to
  cancel()
  if (!same) {
    candidate.value = item.to
    preview.value?.scrollIntoView({ block: 'nearest' })
  }
}
function remove(item: Link) {
  emit('toggle', item.to)
  cancel(t('desk.slotRemoved', { name: title(item) }))
}
function choose(item: Link) {
  if (position.value !== undefined) return place(item, position.value)
  const index = paths.value.indexOf(item.to)
  if (index !== -1) {
    if (!props.navigation) return remove(item)
    selectSlot(index)
    preview.value?.scrollIntoView({ block: 'nearest' })
    return
  }
  if (props.navigation && props.selected.length >= MOBILE_NAV_SLOTS) return pickPosition(item)
  const next = paths.value.length
  emit('toggle', item.to)
  cancel(next >= 4 ? t('desk.slotAdded', { name: item.name }) : slotName(next, item))
}
function toggleSorting() {
  sorting.value = !sorting.value
  cancel()
}
function reset(clear = false) {
  cancel()
  sorting.value = false
  if (clear) emit('clear')
  else emit('reset')
}
</script>

<template>
  <section :id="navigation ? 'desk-nav' : 'desk-pins'" class="min-w-0 [overflow-wrap:anywhere]" @keydown.esc="cancel()">
    <header class="flex items-center gap-x-2 flex-wrap py-2">
      <div class="mr-auto">
        <h2 class="text-sm font-semibold">
          {{ t(navigation ? 'desk.bottomNav' : 'desk.pins') }}
          <span class="text-primary tabular-nums ml-1">
            {{ navigation ? `${selected.length + 1}/${MOBILE_NAV_SLOTS + 1}` : selected.length }}
          </span>
        </h2>
        <p class="text-xs text-muted-foreground">{{ t(navigation ? 'desk.slotBrowser' : 'desk.slotAccount') }}</p>
      </div>
      <button v-if="navigation" class="text-xs text-muted-foreground min-h-11 px-1" @click="reset(true)">
        {{ t('common.clear') }}
      </button>
      <button class="inline-flex items-center gap-1 min-h-11 text-xs text-primary" @click="reset()">
        <RotateCcw class="size-3.5 shrink-0" />
        {{ t(navigation ? 'gallery.default' : 'desk.reset') }}
      </button>
    </header>
    <div ref="preview" class="rounded-xl bg-muted/60 p-1.5 scroll-mt-40">
      <p v-if="!navigation" class="pl-1 pb-1 text-xs text-muted-foreground">{{ t('desk.slotFirst') }}</p>
      <div
        role="group"
        class="grid gap-1"
        :class="navigation ? 'grid-cols-5' : 'grid-cols-4'"
        :aria-label="t('desk.preview')"
      >
        <div v-for="(item, i) in slots" :key="i" class="relative min-w-0">
          <button
            type="button"
            class="place"
            :class="{
              'border-dashed text-muted-foreground': !item,
              choosing: pending,
              'opacity-50': source === i,
              'drop-target': target === i,
            }"
            :data-slot="i"
            :title="item ? title(item) : t('desk.slotAdd')"
            :aria-label="slotName(i, item)"
            :aria-pressed="position === i"
            :draggable="!!item"
            @click="selectSlot(i, $event)"
            @dragstart="drag.start($event, i)"
            @dragover="drag.over($event, i)"
            @drop.prevent="drag.drop(i)"
            @dragend="drag.clear"
            @pointerdown="item && drag.press($event, i)"
            @pointermove="drag.track"
            @pointerup="drag.release"
            @pointercancel="drag.cancelPress"
            @contextmenu.prevent
          >
            <component :is="item?.icon ?? Plus" class="rounded-xl bg-card text-primary size-9 p-2" />
            <span class="max-w-full" :class="{ 'truncate text-[11px]': navigation }">
              {{ item ? title(item) : t('desk.slotAdd') }}
            </span>
          </button>
          <button
            v-if="navigation && item"
            type="button"
            class="absolute -right-1 -top-1 grid place-items-center size-7 rounded-full"
            :aria-label="t('desk.unpinNav', { name: title(item) })"
            @click="remove(item)"
          >
            <X class="rounded-full bg-muted-foreground text-background size-4 p-0.5" />
          </button>
        </div>
        <div
          v-if="navigation"
          class="flex min-w-0 flex-col items-center gap-1 pt-2 text-[11px] text-center text-muted-foreground"
          :title="t('desk.title')"
        >
          <span class="relative">
            <LayoutDashboard class="size-9 p-2" />
            <LockKeyhole class="absolute right-0 top-0 size-3.5" />
          </span>
          <span class="max-w-full truncate">
            {{ t('desk.title') }}
            <span class="sr-only">· {{ t('desk.slotLocked') }}</span>
          </span>
        </div>
      </div>
      <div v-if="!navigation && selected.length > 4 && !sorting" class="mt-1 border-t px-1 pt-2">
        <p class="text-xs text-muted-foreground">{{ t('desk.slotMore') }} · {{ selected.length - 4 }}</p>
        <div class="flex flex-wrap gap-1.5 py-1">
          <button
            v-for="item in selected.slice(4)"
            :key="item.to"
            :data-promote="item.to"
            :aria-label="t('desk.slotPromote') + ' · ' + item.name"
            :aria-pressed="candidate === item.to"
            class="inline-flex items-center gap-1 rounded-lg text-xs bg-card border px-2 min-h-9 aria-pressed:border-primary aria-pressed:text-primary"
            @click="pickPosition(item)"
          >
            <ArrowUpToLine class="size-3.5 shrink-0 text-primary" />
            {{ item.name }}
          </button>
        </div>
      </div>
    </div>
    <button
      v-if="navigation"
      type="button"
      role="switch"
      :aria-checked="showLabels"
      class="flex w-full items-center justify-between gap-2 min-h-11 px-1 text-left text-sm border-b"
      @click="showLabels = !showLabels"
    >
      {{ t('desk.showNavLabels') }}
      <span
        class="flex shrink-0 w-10 rounded-full p-0.5 motion-safe:transition-colors"
        :class="showLabels ? 'bg-primary' : 'bg-muted-foreground/50'"
      >
        <span
          class="grid place-items-center size-5 rounded-full bg-card text-primary motion-safe:transition-transform"
          :class="{ 'translate-x-4': showLabels }"
        >
          <Check v-if="showLabels" class="size-3.5" aria-hidden="true" />
        </span>
      </span>
    </button>
    <div class="my-1 flex gap-2 items-center">
      <p
        class="text-xs leading-relaxed flex-1 min-w-0"
        role="status"
        :class="position !== undefined || pending || feedback ? 'text-primary' : 'text-muted-foreground'"
      >
        <template v-if="pending">{{ t('desk.slotPlace', { name: title(pending) }) }}</template>
        <template v-else-if="position !== undefined">{{ t('desk.slotChoose', { n: position + 1 }) }}</template>
        <template v-else>{{ feedback || t('desk.slotHint') }}</template>
      </p>
      <button
        v-if="position !== undefined || pending"
        :aria-label="t('common.cancel') + ' · ' + t('desk.pick')"
        class="grid place-items-center size-11 text-primary"
        @click="cancel()"
      >
        <X class="size-4" />
      </button>
      <button
        v-else-if="selected.length > 1"
        class="flex items-center gap-1 min-h-11 text-xs text-primary rounded-lg px-2 aria-pressed:bg-accent"
        :aria-pressed="sorting"
        @click="toggleSorting"
      >
        <ArrowUpDown class="size-4" />
        {{ t(sorting ? 'desk.pick' : 'inventory.sort') }}
      </button>
    </div>
    <div v-if="sorting && selected.length > 1 && position === undefined" class="divide-y">
      <div
        v-for="(item, i) in selected"
        :key="item.to"
        class="flex gap-1 items-center text-sm"
        :class="{ 'bg-accent': source === i || target === i }"
        draggable="true"
        :data-pin="i"
        @dragstart="drag.start($event, i)"
        @dragover="drag.over($event, i)"
        @drop.prevent="drag.drop(i)"
        @dragend="drag.clear"
      >
        <span
          class="touch-none cursor-grab select-none p-2"
          @pointerdown="drag.press($event, i)"
          @pointermove="drag.track"
          @pointerup="drag.release"
          @pointercancel="drag.cancelPress"
          @contextmenu.prevent
        >
          <GripVertical class="size-4 text-muted-foreground" />
        </span>
        <component :is="item.icon" class="size-4 text-primary shrink-0" />
        <span class="flex-1 min-w-0">{{ title(item) }}</span>
        <button
          :aria-label="t('desk.up') + title(item)"
          :disabled="!i"
          class="p-3 disabled:opacity-30"
          @click="move(i, i - 1)"
        >
          <ArrowUp class="size-4" />
        </button>
        <button
          :aria-label="t('desk.down') + title(item)"
          :disabled="i === selected.length - 1"
          class="p-3 disabled:opacity-30"
          @click="move(i, i + 1)"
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
        :data-choice="item.to"
        class="flex min-w-0 items-center gap-1.5 rounded-xl border p-2 min-h-12 text-left text-sm hover:bg-muted aria-pressed:border-primary/40 aria-pressed:bg-accent aria-pressed:text-primary"
        :class="{ 'ring-2 ring-primary': candidate === item.to }"
        :aria-pressed="paths.includes(item.to)"
        @click="choose(item)"
      >
        <span v-if="navigation" class="shrink-0 text-center w-5 font-semibold">
          {{ paths.includes(item.to) ? paths.indexOf(item.to) + 1 : '+' }}
        </span>
        <component v-else :is="item.icon" class="size-4 shrink-0" />
        <span class="min-w-0">{{ title(item) }}</span>
        <Check v-if="!navigation && paths.includes(item.to)" class="size-4 shrink-0 ml-auto" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.place {
  @apply flex flex-col items-center gap-1 rounded-xl border border-transparent w-full h-full px-0.5 pt-2 pb-1.5 text-xs select-none touch-none cursor-pointer aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-primary;
  -webkit-touch-callout: none;
}
.place.choosing {
  @apply border-primary/60;
}
.place.drop-target {
  @apply bg-accent border-primary;
}
.place[draggable='true'] {
  cursor: grab;
}
.place:active {
  cursor: grabbing;
}
</style>
