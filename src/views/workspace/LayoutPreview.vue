<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import { ChevronDown, ChevronUp, GripVertical, Monitor } from 'lucide-vue-next'
import Card from '@/components/ui/Card.vue'
import { useI18n } from '@/lib/i18n'
import { blockMime, effectiveSplit, moveBlock, type Column } from './layoutEditor'
import { labels, type Block, type Layout, type Module } from './preferences'

const { t } = useI18n()
const layout = defineModel<Layout>('layout', { required: true })
const props = defineProps<{
  visible: Block[]
  width: number
  parent: boolean
  icons: Record<Module, Component>
  pins: { name: string; to: string; icon: Component }[]
}>()
const split = computed(() => effectiveSplit(layout.value.split, props.width, props.visible))
const columns = computed<{ name: Column; blocks: Block[] }[]>(() =>
  split.value === 1
    ? [{ name: 'single', blocks: props.visible }]
    : [
        { name: 'main', blocks: props.visible.filter((b) => !b.right) },
        { name: 'side', blocks: props.visible.filter((b) => b.right) },
      ],
)
const target = ref<Module>()
function title(id: Module) {
  return t(id === 'tasks' ? (props.parent ? 'desk.mine' : 'desk.team') : labels[id])
}
function start(event: DragEvent, id: Module) {
  event.dataTransfer?.setData(blockMime, id)
}
function drop(event: DragEvent, column: Column, before?: Module) {
  target.value = undefined
  const source = props.visible.find((b) => b.id === event.dataTransfer?.getData(blockMime))
  if (source) layout.value.blocks = moveBlock(layout.value.blocks, source.id, column, before, props.visible)
}
function toggle(id: Module) {
  const block = layout.value.blocks.find((b) => b.id === id)
  if (block) block.fold = !block.fold
}
</script>

<template>
  <Card class="preview min-w-0 p-3 xl:p-4" data-layout-preview :data-preview-split="split">
    <h2 class="flex items-center gap-2 text-sm font-semibold">
      <Monitor class="size-4 text-primary shrink-0" />
      {{ t('desk.preview') }}
    </h2>
    <p v-if="!visible.length" class="mt-3 text-sm text-muted-foreground">{{ t('desk.previewEmpty') }}</p>
    <template v-else>
      <p v-if="split !== layout.split" class="text-xs text-muted-foreground mt-2">
        {{ t(split === 1 ? 'desk.previewSingle' : 'desk.previewBalanced') }}
      </p>
      <div
        class="grid gap-2 mt-3"
        :class="
          split === 1
            ? 'grid-cols-1'
            : split === 2
              ? 'grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'
              : 'grid-cols-[minmax(0,7fr)_minmax(0,5fr)]'
        "
      >
        <div
          v-for="column in columns"
          :key="column.name"
          :data-preview-column="column.name"
          class="min-w-0 space-y-2 pb-3"
          @dragover.prevent
          @drop.prevent="drop($event, column.name)"
        >
          <p v-if="split !== 1" class="text-xs font-medium text-muted-foreground">
            {{ t(column.name === 'side' ? 'desk.right' : 'desk.left') }}
          </p>
          <div
            v-for="b in column.blocks"
            :key="b.id"
            :data-preview-block="b.id"
            class="tile cursor-grab rounded-xl border border-transparent bg-muted/65 hover:border-primary/30"
            :class="{ 'border-primary bg-accent': target === b.id }"
            draggable="true"
            @dragstart="start($event, b.id)"
            @dragover.prevent.stop="target = b.id"
            @dragleave.self="target = undefined"
            @dragend="target = undefined"
            @drop.prevent.stop="drop($event, column.name, b.id)"
          >
            <button
              type="button"
              class="flex w-full gap-1.5 text-left items-center min-h-10 px-2 py-2 text-xs font-medium"
              :aria-label="t('desk.preview') + ' · ' + t(b.fold ? 'desk.unfold' : 'desk.fold') + ' ' + title(b.id)"
              :aria-expanded="!b.fold"
              @click="toggle(b.id)"
            >
              <GripVertical class="handle size-3.5 shrink-0 text-muted-foreground" />
              <component :is="icons[b.id]" class="symbol size-4 text-primary shrink-0" />
              <span class="min-w-0">{{ title(b.id) }}</span>
              <component :is="b.fold ? ChevronDown : ChevronUp" class="size-3 shrink-0 ml-auto text-muted-foreground" />
            </button>
            <div v-if="!b.fold" aria-hidden="true" class="px-2" :class="layout.compact ? 'pb-1.5' : 'pb-3'">
              <div v-if="b.id === 'pins'" class="grid grid-cols-2 gap-1">
                <div
                  v-for="item in pins"
                  :key="item.to"
                  :title="item.name"
                  class="rounded-md p-1 bg-card flex items-center justify-center gap-1 text-xs text-primary"
                >
                  <component :is="item.icon" class="size-3.5 shrink-0" />
                  <span class="pin-name truncate">{{ item.name }}</span>
                </div>
              </div>
              <div v-else-if="b.id === 'progress'" class="grid grid-cols-2 gap-1">
                <div v-for="n in 2" :key="n" class="rounded bg-primary/10" :class="layout.compact ? 'h-2' : 'h-4'" />
              </div>
              <div v-else class="grid" :class="layout.compact ? 'gap-1' : 'gap-1.5'">
                <div
                  v-for="n in b.id === 'recent' ? layout.count : b.id === 'tasks' ? 2 : 1"
                  :key="n"
                  class="h-1 rounded-full bg-foreground/10"
                  :class="n % 2 === 0 ? 'w-3/5' : 'w-4/5'"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>
  </Card>
</template>
<style scoped>
.preview {
  container-type: inline-size;
}
@container (min-width:790px) {
  .preview {
    position: sticky;
    top: 7.5rem;
    max-height: calc(100dvh - 8.5rem);
    overflow-y: auto;
  }
}
.tile {
  container-type: inline-size;
}
@container (max-width: 210px) {
  .handle,
  .pin-name {
    display: none;
  }
}
@container (max-width: 150px) {
  .symbol {
    display: none;
  }
}
</style>
