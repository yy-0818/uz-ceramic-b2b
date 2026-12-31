<script setup lang="ts">
import Select from '@/components/ui/Select.vue'
import { ref } from 'vue'
import { labels, type Layout, type Module } from './preferences'
import { useI18n } from '@/lib/i18n'
import { ArrowUp, ArrowDown, ArrowUpDown, PanelRight, ChevronDown, ChevronUp, GripVertical } from 'lucide-vue-next'
const { t } = useI18n()
const layout = defineModel<Layout>('layout', { required: true })
defineProps<{ mobile: boolean; customer: boolean }>()
const emit = defineEmits<{ reset: [] }>()
const advanced = ref(false)
const dragging = ref<number>()
function start(e: DragEvent, index: number) {
  dragging.value = index
  e.dataTransfer?.setData('application/x-tileport-block', layout.value.blocks[index]!.id)
}
function move(from: number, to: number) {
  const blocks = layout.value.blocks
  if (from < 0 || to < 0 || to >= blocks.length || from === to) return
  const [b] = blocks.splice(from, 1)
  if (b) blocks.splice(to, 0, b)
}
function prioritize(list: Module[]) {
  for (const key of list.slice().reverse()) {
    const block = layout.value.blocks.find((b) => b.id === key)
    if (block) {
      block.right = false
      block.hidden = false
    }
    move(
      layout.value.blocks.findIndex((b) => b.id === key),
      0,
    )
  }
}
function touch(e: PointerEvent, i: number) {
  if (e.pointerType === 'mouse') return
  const handle = e.currentTarget as HTMLElement
  handle.setPointerCapture(e.pointerId)
  dragging.value = i
}
function touchEnd(e: PointerEvent) {
  if (e.pointerType === 'mouse' || dragging.value === undefined) return
  const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-block]')
  if (row) move(dragging.value, Number(row.dataset.block))
  dragging.value = undefined
}
</script>
<template>
  <div class="space-y-3">
    <h2 class="font-semibold text-sm">{{ t('desk.priority') }}</h2>
    <div class="flex flex-wrap gap-2 items-center text-sm">
      <button class="pill" @click="prioritize(['pins'])">{{ t('desk.pinFirst') }}</button>
      <button v-if="layout.blocks.some((b) => b.id === 'recent')" class="pill" @click="prioritize(['tasks', 'recent'])">
        {{ t('desk.orderFirst') }}
      </button>
      <button
        v-if="customer && layout.blocks.some((b) => ['progress', 'favorites', 'analysis'].includes(b.id))"
        class="pill"
        @click="prioritize(['progress', 'favorites', 'analysis'])"
      >
        {{ t('desk.buyFirst') }}
      </button>
    </div>
    <div class="flex items-center gap-2 justify-between border-b text-sm">
      <h3 class="font-semibold">{{ t('desk.visibility') }}</h3>
      <button
        v-if="mobile"
        class="text-xs flex gap-1 min-h-11 items-center text-primary aria-pressed:font-semibold"
        :aria-pressed="advanced"
        @click="advanced = !advanced"
      >
        <ArrowUpDown class="size-4" />
        {{ t('desk.advanced') }}
      </button>
    </div>
    <div class="divide-y !mt-0">
      <div
        v-for="(b, i) in layout.blocks"
        :key="b.id"
        :data-block="i"
        class="flex flex-wrap gap-1 items-center py-0.5 text-sm"
        :class="dragging === i ? 'bg-accent' : b.hidden ? 'text-muted-foreground' : ''"
        :draggable="!mobile || advanced"
        @dragstart="start($event, i)"
        @dragend="dragging = undefined"
        @dragover.prevent
        @drop.prevent="dragging !== undefined && move(dragging, i)"
      >
        <span
          v-if="!mobile || advanced"
          class="touch-none cursor-grab text-muted-foreground p-1"
          @pointerdown="touch($event, i)"
          @pointerup="touchEnd"
          @pointercancel="dragging = undefined"
        >
          <GripVertical class="size-4" />
        </span>
        <span class="flex-1 min-w-16 font-medium">{{ t(labels[b.id]) }}</span>
        <div class="flex flex-wrap items-center ml-auto">
          <template v-if="!mobile || advanced">
            <button class="action" :disabled="!i" :aria-label="t('desk.up') + t(labels[b.id])" @click="move(i, i - 1)">
              <ArrowUp />
            </button>
            <button
              class="action"
              :disabled="i === layout.blocks.length - 1"
              :aria-label="t('desk.down') + t(labels[b.id])"
              @click="move(i, i + 1)"
            >
              <ArrowDown />
            </button>
            <button
              v-if="!mobile && layout.split !== 1"
              class="action !w-auto px-2 text-xs"
              @click="b.right = !b.right"
            >
              <PanelRight />
              {{ t(b.right ? 'desk.right' : 'desk.left') }}
            </button>
            <button
              class="action"
              :disabled="b.hidden"
              :aria-label="t(b.fold ? 'desk.unfold' : 'desk.fold') + t(labels[b.id])"
              @click="b.fold = !b.fold"
            >
              <component :is="b.fold ? ChevronDown : ChevronUp" />
            </button>
          </template>
          <button
            class="flex items-center min-h-11 px-1"
            :aria-pressed="!b.hidden"
            :aria-label="t(b.hidden ? 'desk.show' : 'desk.hide') + t(labels[b.id])"
            @click="b.hidden = !b.hidden"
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
        </div>
      </div>
    </div>
    <div class="flex items-center gap-x-3 gap-y-1 flex-wrap text-sm border-t pt-2">
      <label class="flex items-center gap-2 min-h-11">
        <input type="checkbox" v-model="layout.compact" class="size-4 accent-primary" />
        {{ t('desk.density') }}
      </label>
      <label v-if="layout.blocks.some((b) => b.id === 'recent')">
        {{ t('desk.recent') }}
        <Select
          class="ml-2 w-20"
          v-model="layout.count"
          :aria-label="t('desk.recent')"
          :options="([3, 5, 10] as const).map((value) => ({ value, label: String(value) }))"
        />
      </label>
      <label v-if="!mobile">
        {{ t('desk.columns') }}
        <Select
          v-model="layout.split"
          class="ml-2"
          :aria-label="t('desk.columns')"
          :options="
            [
              { value: 2, label: '8 + 4' },
              { value: 3, label: '7 + 5' },
              { value: 1, label: t('desk.single') },
            ] as const
          "
        />
      </label>
    </div>
    <div class="flex flex-wrap gap-2 items-center text-xs text-muted-foreground">
      <button class="pill" @click="emit('reset')">{{ t('desk.resetLayout') }}</button>
      {{ t('desk.resetDevice') }}
    </div>
  </div>
</template>
<style scoped>
.action {
  @apply inline-flex items-center justify-center w-10 h-11 hover:bg-accent rounded-xl disabled:opacity-30 gap-1;
}
.action svg {
  @apply size-4;
}
.pill {
  @apply min-h-11 rounded-xl border bg-background px-2.5 py-2 text-primary hover:bg-accent;
}
</style>
