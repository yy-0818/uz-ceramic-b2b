<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  GripVertical,
  Monitor,
  Pin,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  Undo2,
} from 'lucide-vue-next'
import Select from '@/components/ui/Select.vue'
import { useI18n } from '@/lib/i18n'
import { labels, type Block, type Layout, type Module } from './preferences'
import {
  blockMime,
  editorColumns,
  effectiveSplit,
  moveBlock,
  priorities,
  prioritize,
  type Column,
  type Priority,
} from './layoutEditor'

const { t, locale } = useI18n()
const layout = defineModel<Layout>('layout', { required: true })
const props = defineProps<{ mobile: boolean; customer: boolean; parent: boolean; width: number; visible?: Block[] }>()
const emit = defineEmits<{ reset: [] }>()
const advanced = ref(false)
const columns = computed(() => editorColumns(layout.value, props.mobile, props.visible))
const visible = computed(() => props.visible ?? layout.value.blocks.filter((b) => !b.hidden))
const displayed = computed(() => effectiveSplit(layout.value.split, props.width, visible.value))
const splits = [
  { value: 2, label: 'desk.layoutMain', grid: '2fr 1fr' },
  { value: 3, label: 'desk.layoutBalanced', grid: '7fr 5fr' },
  { value: 1, label: 'desk.single', grid: '1fr' },
]
const label = (id: Module) => t(props.parent && id === 'tasks' ? 'desk.mine' : labels[id])
const action = (key: string, id: Module) => t(key) + (locale.value === 'zh' ? '' : ' ') + label(id)

const choices = computed(() => priorities(layout.value.blocks, props.customer))
const presets = computed(() =>
  choices.value.filter((p) => p.id !== 'pins' || !choices.value.some((x) => x.id === 'buy')),
)
const icons = { buy: ShoppingBag, orders: ClipboardList, pins: Pin }
const titles = { buy: 'desk.layoutBuy', orders: 'desk.layoutOrders', pins: 'desk.pinFirst' }
const desktopTitles = { buy: 'desk.buyFirst', orders: 'desk.orderFirst', pins: 'desk.pinFirst' }
// Preferences store the layout itself. Recognize a saved template from its leading modules.
function currentPreset() {
  if (!props.mobile) return
  return presets.value.find(({ modules }) =>
    modules.every((id, i) => {
      const block = layout.value.blocks[i]
      return block?.id === id && !block.hidden && (!block.fold || id === 'analysis')
    }),
  )?.id
}
const selected = ref<Priority | undefined>(currentPreset())
const original = shallowRef<Layout>()
const previous = shallowRef<{ layout: Layout; preset?: Priority }>()
function customize() {
  selected.value = undefined
  original.value = undefined
  previous.value = undefined
}
function toggle(block: Block, key: 'hidden' | 'fold') {
  customize()
  block[key] = !block[key]
}
function reset() {
  customize()
  emit('reset')
}
function applyPreset(id: Priority, modules: Module[]) {
  if (selected.value === id) return
  // Switching templates starts from the same draft, so one preset cannot unhide another's modules.
  original.value ??= layout.value
  previous.value = { layout: layout.value, preset: selected.value }
  selected.value = id
  layout.value = prioritize(original.value, modules, true)
  advanced.value = false
}
function undo() {
  if (!previous.value) return
  layout.value = previous.value.layout
  selected.value = previous.value.preset
  previous.value = undefined
  if (!selected.value) original.value = undefined
}
function editCustom() {
  if (original.value) layout.value = original.value
  customize()
  advanced.value = true
}

const dragging = ref<Module>()
const over = ref<Column>()
const target = ref<Module>()
function clearDrag() {
  dragging.value = undefined
  over.value = undefined
  target.value = undefined
}
function move(id: Module, column: Column, destination?: Module) {
  const blocks = moveBlock(layout.value.blocks, id, column, destination, props.visible)
  if (blocks.some((b, i) => b !== layout.value.blocks[i])) {
    customize()
    layout.value.blocks = blocks
  }
}
function step(block: Block, column: Column, list: Block[], delta: number) {
  const next = list[list.indexOf(block) + delta]
  if (next) move(block.id, column, next.id)
}
function start(e: DragEvent, id: Module) {
  dragging.value = id
  e.dataTransfer?.setData(blockMime, id)
}
function highlight(column?: Column, id?: Module) {
  if (!dragging.value) return
  over.value = column
  target.value = id
}
function drop(column?: Column, id?: Module, event?: DragEvent) {
  const source = dragging.value ?? layout.value.blocks.find((b) => b.id === event?.dataTransfer?.getData(blockMime))?.id
  if (source && column) move(source, column, id)
  clearDrag()
}
function touch(e: PointerEvent, id: Module) {
  if (e.pointerType === 'mouse' || !e.isPrimary) return
  const handle = e.currentTarget as HTMLElement
  handle.setPointerCapture(e.pointerId)
  dragging.value = id
}
function touchMove(e: PointerEvent) {
  if (!dragging.value || e.pointerType === 'mouse' || !e.isPrimary) return
  const element = document.elementFromPoint(e.clientX, e.clientY)
  const column = element?.closest<HTMLElement>('[data-layout-editor] [data-column]')
  const row = element?.closest<HTMLElement>('[data-block-id]')
  highlight(column?.dataset.column as Column | undefined, row?.dataset.blockId as Module | undefined)
  if (e.type === 'pointerup') drop(over.value, target.value)
}
</script>
<template>
  <div data-layout-editor class="space-y-3 text-sm [overflow-wrap:anywhere]">
    <div class="flex flex-wrap items-center justify-between gap-x-3 text-xs">
      <div class="flex gap-1.5 items-center text-muted-foreground">
        <component :is="mobile ? Smartphone : Monitor" class="size-4 shrink-0" />
        {{ t(mobile ? 'desk.phoneScope' : 'desk.webScope') }}
      </div>
      <label class="flex items-center gap-2 min-h-11 cursor-pointer">
        <input v-model="layout.compact" type="checkbox" class="size-4 accent-primary" @change="customize" />
        {{ t('desk.density') }}
      </label>
    </div>
    <template v-if="mobile">
      <div class="grid auto-cols-fr grid-flow-col gap-1.5">
        <button
          v-for="choice in presets"
          :key="choice.id"
          class="choice"
          :data-preset="choice.id"
          :aria-pressed="selected === choice.id"
          @click="applyPreset(choice.id, choice.modules)"
        >
          <component :is="icons[choice.id]" class="size-5" />
          {{ t(titles[choice.id]) }}
        </button>
        <button class="choice" data-preset="custom" :aria-pressed="!selected" @click="editCustom">
          <SlidersHorizontal class="size-5" />
          {{ t('desk.layoutCustom') }}
        </button>
      </div>
      <div
        v-if="selected"
        data-layout-preview
        class="flex items-center flex-wrap gap-x-2 rounded-xl bg-accent/50 px-2 text-xs"
      >
        <div role="status" class="flex flex-wrap flex-1 items-center gap-1 py-2 min-w-32">
          <span v-for="(b, i) in visible.slice(0, 3)" :key="b.id" class="inline-flex items-center gap-1">
            <ChevronRight v-if="i" class="size-3 shrink-0 text-muted-foreground" />
            {{ label(b.id) }}
          </span>
        </div>
        <button
          v-if="previous"
          data-layout-undo
          class="ml-auto flex min-h-11 items-center gap-1 text-primary"
          @click="undo"
        >
          <Undo2 class="size-4" />
          {{ t('desk.layoutUndo') }}
        </button>
      </div>
      <div class="flex items-center justify-between gap-2 border-b">
        <h3 class="font-semibold">{{ t('desk.visibility') }}</h3>
        <button
          class="flex min-h-11 items-center gap-1 text-xs text-primary aria-pressed:font-semibold"
          :aria-pressed="advanced"
          @click="advanced = !advanced"
        >
          <ArrowUpDown class="size-4 shrink-0" />
          {{ t('desk.advanced') }}
        </button>
      </div>
    </template>
    <template v-else>
      <div class="flex items-center justify-between gap-2">
        <h3 class="font-semibold">{{ t('desk.columns') }}</h3>
        <span v-if="displayed !== layout.split" class="text-muted-foreground text-xs">
          {{ t('desk.layoutNow') }} · {{ t(displayed === 1 ? 'desk.single' : 'desk.layoutBalanced') }}
        </span>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <button
          v-for="split in splits"
          :key="split.value"
          class="choice"
          :data-split="split.value"
          :aria-pressed="layout.split === split.value"
          @click="layout.split = split.value"
        >
          <span aria-hidden="true" class="grid w-14 h-6 gap-1" :style="{ gridTemplateColumns: split.grid }">
            <span class="rounded bg-current opacity-80" />
            <span v-if="split.value !== 1" class="rounded bg-current opacity-40" />
          </span>
          {{ t(split.label) }}
        </button>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="mr-1 text-xs text-muted-foreground">{{ t('desk.priority') }}</span>
        <button
          v-for="choice in choices"
          :key="choice.id"
          class="pill"
          @click="layout = prioritize(layout, choice.modules, false)"
        >
          {{ t(desktopTitles[choice.id]) }}
        </button>
      </div>
    </template>

    <div class="grid gap-3" :class="{ '!mt-0': mobile, paired: columns.length === 2 }">
      <section
        v-for="{ column, blocks, visible: list } in columns"
        :key="column"
        :data-column="column"
        class="min-w-0"
        :class="{ 'rounded-xl border px-2': !mobile, 'bg-accent/40 border-primary': over === column }"
        @dragover.prevent="highlight(column)"
        @drop.prevent="drop(column, undefined, $event)"
      >
        <h3 v-if="column !== 'single'" class="flex items-center justify-between gap-2 p-2 font-semibold">
          {{ t(column === 'side' ? 'desk.right' : 'desk.left') }}
          <span class="text-xs tabular-nums text-muted-foreground">{{ list.length }}</span>
        </h3>
        <div
          v-if="column !== 'single' && !list.length"
          class="my-2 rounded-xl border border-dashed p-5 text-center text-muted-foreground"
        >
          {{ t('desk.layoutDrop') }}
        </div>
        <div class="divide-y">
          <div
            v-for="b in blocks"
            :key="b.id"
            :data-block="layout.blocks.indexOf(b)"
            :data-block-id="b.id"
            class="block-row"
            :class="{ 'bg-accent': dragging === b.id || target === b.id, 'text-muted-foreground': !list.includes(b) }"
            :draggable="list.includes(b) && (!mobile || advanced)"
            @dragstart="start($event, b.id)"
            @dragend="clearDrag"
            @dragover.prevent.stop="highlight(column, b.id)"
            @drop.prevent.stop="drop(column, b.id, $event)"
          >
            <span
              v-if="(!mobile || advanced) && list.includes(b)"
              class="flex h-11 w-7 shrink-0 touch-none cursor-grab items-center justify-center text-muted-foreground"
              @pointerdown="touch($event, b.id)"
              @pointermove="touchMove"
              @pointerup="touchMove"
              @pointercancel="clearDrag"
            >
              <GripVertical class="size-4" />
            </span>
            <span class="min-w-0 flex-1 font-medium">{{ label(b.id) }}</span>
            <span v-if="mobile && !advanced && list.includes(b) && b.fold" class="text-xs text-muted-foreground">
              {{ t('desk.startsFolded') }}
            </span>
            <Select
              v-if="b.id === 'recent' && list.includes(b)"
              v-model="layout.count"
              class="w-[5.75rem] shrink-0 px-2 text-xs"
              :aria-label="t('desk.recent')"
              :options="([3, 5, 10] as const).map((value) => ({ value, label: t('desk.orderRows', { n: value }) }))"
              @update:model-value="customize"
            />
            <button
              class="flex items-center min-h-11 px-1"
              :aria-pressed="!b.hidden"
              :aria-label="action(b.hidden ? 'desk.show' : 'desk.hide', b.id)"
              @click="toggle(b, 'hidden')"
            >
              <span
                aria-hidden="true"
                class="inline-flex w-10 p-0.5 rounded-full"
                :class="b.hidden ? 'bg-muted-foreground/40' : 'bg-primary'"
              >
                <span
                  class="size-5 rounded-full bg-white shadow-sm motion-safe:transition-transform"
                  :class="{ 'translate-x-4': !b.hidden }"
                />
              </span>
            </button>
            <div v-if="(!mobile || advanced) && list.includes(b)" class="row-tools">
              <button
                class="action"
                :disabled="list[0] === b"
                :aria-label="action('desk.up', b.id)"
                @click="step(b, column, list, -1)"
              >
                <ArrowUp />
              </button>
              <button
                class="action"
                :disabled="list.at(-1) === b"
                :aria-label="action('desk.down', b.id)"
                @click="step(b, column, list, 1)"
              >
                <ArrowDown />
              </button>
              <button
                class="action"
                :class="{ 'bg-accent text-primary': b.fold }"
                :title="action(b.fold ? 'desk.unfold' : 'desk.fold', b.id)"
                :aria-label="action(b.fold ? 'desk.unfold' : 'desk.fold', b.id)"
                @click="toggle(b, 'fold')"
              >
                <component :is="b.fold ? ChevronDown : ChevronUp" />
              </button>
              <button
                v-if="column !== 'single'"
                class="action !w-auto px-1.5 text-primary text-xs"
                :data-move-to="b.right ? 'main' : 'side'"
                :aria-label="label(b.id) + ' · ' + t(b.right ? 'desk.layoutToMain' : 'desk.layoutToSide')"
                @click="move(b.id, b.right ? 'main' : 'side')"
              >
                <ArrowLeft v-if="b.right" />
                {{ t(b.right ? 'desk.layoutToMain' : 'desk.layoutToSide') }}
                <ArrowRight v-if="!b.right" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
    <div class="flex items-center gap-2 flex-wrap border-t pt-2 text-xs text-muted-foreground">
      <button class="pill min-h-11" @click="reset">
        {{ t('desk.resetLayout') }}
      </button>
      {{ t('desk.resetDevice') }}
    </div>
  </div>
</template>
<style scoped>
[data-layout-editor],
[data-column] {
  container-type: inline-size;
}
.choice {
  @apply flex min-w-0 flex-col items-center justify-center gap-2 rounded-xl border px-1 py-3 text-xs font-medium text-muted-foreground hover:border-primary/50 aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-primary md:text-sm;
}
.pill {
  @apply rounded-xl border px-2.5 py-2 text-xs text-primary hover:bg-accent;
}
.block-row {
  @apply flex flex-wrap items-center gap-x-1 py-0.5;
}
.row-tools {
  @apply flex items-center justify-end flex-wrap basis-full;
}
.action {
  @apply inline-flex items-center justify-center gap-1 size-10 rounded-xl hover:bg-accent disabled:opacity-30 max-md:size-11;
}
.action svg {
  @apply size-4 shrink-0;
}
@container (min-width: 34rem) {
  .paired {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@container (min-width: 20rem) {
  [data-column='single'] .row-tools {
    order: -1;
    flex-basis: auto;
  }
  [data-column='single'] .block-row > span {
    order: -2;
  }
}
@container (min-width: 25rem) {
  .row-tools {
    order: -1;
    flex-basis: auto;
  }
  .block-row > span {
    order: -2;
  }
}
@container (max-width: 35rem) {
  [data-block-id='recent'] .row-tools {
    order: 1;
    flex-basis: 100%;
  }
}
</style>
