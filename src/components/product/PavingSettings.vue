<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
import PreviewRange from './PreviewRange.vue'
import Select from '@/components/ui/Select.vue'
import { ImagePlus } from 'lucide-vue-next'
import { boundedEdge, minTileEdge, type TileSpecification } from '@/lib/tileSpecification'
import { MAX_FACE_AXIS } from '@/lib/tilePreviewFaces'
const { t } = useI18n()
const props = defineProps<{
  portalTarget?: HTMLElement
  spec?: TileSpecification
  fileError: string
  localTexture: boolean
  imageAnalysis: boolean
}>()
const dimensions = defineModel<TileSpecification>('dimensions')
const axes = ['width', 'height'] as const
function changeEdge(event: Event, axis: (typeof axes)[number]) {
  if (!props.spec) return
  const input = event.target as HTMLInputElement
  const current = dimensions.value ?? props.spec
  const max = props.spec[axis]
  // Allow a partial number while typing, but never send it to the scene.
  if (event.type === 'input' && Number(input.value) < minTileEdge) return
  const value = boundedEdge(input.value, max, current[axis])
  if (input.value !== String(value)) input.value = String(value)
  if (current[axis] !== value) dimensions.value = { width: current.width, height: current.height, [axis]: value }
}
const emit = defineEmits<{ choose: [event: Event]; restore: [] }>()
const columns = defineModel<number>('columns', { required: true })
const rows = defineModel<number>('rows', { required: true })
const cropX = defineModel<number>('cropX', { required: true })
const cropY = defineModel<number>('cropY', { required: true })
const cropZoom = defineModel<number>('cropZoom', { required: true })
const splitOptions = computed(() => [
  { value: 0, label: t('materialPreview.splitAuto') },
  ...Array.from({ length: MAX_FACE_AXIS }, (_, index) => ({ value: index + 1, label: String(index + 1) })),
])
</script>
<template>
  <div class="space-y-4">
    <p v-if="spec" class="text-sm font-semibold text-primary">
      {{ spec.width }} × {{ spec.height }} {{ t('common.mm') }}
      <template v-if="spec.pieces">· {{ t('materialPreview.pack', { n: spec.pieces }) }}</template>
    </p>
    <div v-if="spec" class="grid grid-cols-2 gap-3">
      <label v-for="axis in axes" :key="axis" class="grid min-w-0 gap-1 text-sm">
        {{ t(axis === 'width' ? 'materialPreview.width' : 'materialPreview.height') }} ({{ t('common.mm') }})
        <input
          class="field-control h-11 w-full min-w-0 px-3 text-base md:text-sm"
          type="number"
          inputmode="numeric"
          :min="minTileEdge"
          :max="spec[axis]"
          step="1"
          :value="dimensions?.[axis] ?? spec[axis]"
          @input="changeEdge($event, axis)"
          @blur="changeEdge($event, axis)"
          @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
        />
      </label>
    </div>
    <label
      class="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border text-sm font-medium focus-within:ring-2 focus-within:ring-ring"
    >
      <ImagePlus class="h-4 w-4" />
      {{ t('materialPreview.upload') }}
      <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" @change="emit('choose', $event)" />
    </label>
    <p v-if="fileError" role="alert" class="text-xs text-destructive">{{ fileError }}</p>
    <Button v-if="localTexture" variant="ghost" class="w-full" @click="emit('restore')">
      {{ t('materialPreview.restore') }}
    </Button>
    <div v-if="imageAnalysis" class="grid grid-cols-2 gap-3">
      <label class="grid min-w-0 gap-1 text-sm">
        {{ t('materialPreview.splitRows') }}
        <Select
          :portal-target="portalTarget"
          v-model="rows"
          :options="splitOptions"
          :aria-label="t('materialPreview.splitRows')"
        />
      </label>
      <label class="grid min-w-0 gap-1 text-sm">
        {{ t('materialPreview.splitColumns') }}
        <Select
          :portal-target="portalTarget"
          v-model="columns"
          :options="splitOptions"
          :aria-label="t('materialPreview.splitColumns')"
        />
      </label>
    </div>
    <p v-if="imageAnalysis && !localTexture" class="text-xs leading-relaxed text-muted-foreground">
      {{ t('materialPreview.splitHint') }}
    </p>
    <template v-if="imageAnalysis">
      <label v-for="axis in ['x', 'y', 'zoom'] as const" :key="axis" class="flex items-center gap-3 text-sm">
        <span class="w-24 shrink-0">
          {{ t(`materialPreview.crop${axis === 'x' ? 'X' : axis === 'y' ? 'Y' : 'Zoom'}`) }}
        </span>
        <PreviewRange
          :model-value="axis === 'x' ? cropX : axis === 'y' ? cropY : cropZoom"
          :min="axis === 'zoom' ? 1 : 0"
          :max="axis === 'zoom' ? 3 : 100"
          :step="axis === 'zoom' ? 0.1 : 1"
          :label="t(`materialPreview.crop${axis === 'x' ? 'X' : axis === 'y' ? 'Y' : 'Zoom'}`)"
          @update:model-value="axis === 'x' ? (cropX = $event) : axis === 'y' ? (cropY = $event) : (cropZoom = $event)"
        />
      </label>
    </template>
  </div>
</template>
