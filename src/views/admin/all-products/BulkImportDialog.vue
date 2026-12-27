<script setup lang="ts">
import ProgressivePhoto from '@/components/product/ProgressivePhoto.vue'
import { useI18n } from '@/lib/i18n'
const { t } = useI18n()
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { FileArchive, AlertTriangle, Loader2, Download } from 'lucide-vue-next'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import {
  prepareProductImageImport,
  resolveImageImport,
  uploadPreparedProductImages,
  type ImageImportRow,
  type BulkResult,
  type BulkProgress,
} from '@/composables/useBulkProductImages'
import { fmtFileSize } from '@/composables/useProductImage'

const props = defineProps<{
  open: boolean
  modelToProductId: Map<string, string>
  existingImageProductIds: Set<string>
}>()
const emit = defineEmits<{ 'update:open': [boolean]; done: [BulkResult] }>()
const fileInput = ref<HTMLInputElement | null>(null)
const zipFile = ref<File | null>(null)
const rows = ref<ImageImportRow[]>([])
const thumbnails = ref(new Map<string, string>())
const error = ref('')
const parsing = ref(false)
const uploading = ref(false)
const prepared = ref(false)
const replace = ref(false)
const result = ref<BulkResult | null>(null)
const progress = ref<BulkProgress | null>(null)
const busy = computed(() => parsing.value || uploading.value)
const resolution = computed(() => resolveImageImport(rows.value, props.modelToProductId))
const selectedCount = computed(() => rows.value.filter((r) => r.include).length)
const needsSharedConfirmation = (row: ImageImportRow) =>
  row.models.split(/[,，;；\n]+/).filter((m) => m.trim()).length > 1
const existingCount = computed(
  () => [...resolution.value.selections.values()].flat().filter((id) => props.existingImageProductIds.has(id)).length,
)

function release() {
  for (const url of thumbnails.value.values()) URL.revokeObjectURL(url)
  thumbnails.value.clear()
}
function reset() {
  release()
  rows.value = []
  zipFile.value = null
  result.value = null
  progress.value = null
  error.value = ''
  replace.value = false
  if (fileInput.value) fileInput.value.value = ''
}
watch(
  () => props.open,
  (open) => {
    if (!open && !busy.value) reset()
  },
)
let disposed = false
onBeforeUnmount(() => {
  disposed = true
  release()
})
async function select(file: File) {
  if (busy.value) return
  reset()
  if (!file.name.toLowerCase().endsWith('.zip')) {
    error.value = t('interfaceText.zipOnly')
    return
  }
  parsing.value = true
  zipFile.value = file
  try {
    const imported = await prepareProductImageImport(file, props.modelToProductId)
    if (disposed || !props.open) return
    rows.value = imported.rows
    prepared.value = imported.prepared
    for (const row of rows.value) thumbnails.value.set(row.key, URL.createObjectURL(row.files?.list ?? row.original!))
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    parsing.value = false
  }
}
async function upload() {
  if (busy.value || !selectedCount.value || resolution.value.errors.size) return
  uploading.value = true
  error.value = ''
  try {
    result.value = await uploadPreparedProductImages(
      rows.value,
      props.modelToProductId,
      props.existingImageProductIds,
      replace.value,
      (p) => {
        progress.value = p
      },
    )
    emit('done', result.value)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    uploading.value = false
  }
}
function retry() {
  const failed = result.value?.files.filter((f) => f.status === 'error') ?? []
  for (const row of rows.value) {
    row.models = failed
      .filter((f) => f.filename === row.filename)
      .map((f) => f.model)
      .filter(Boolean)
      .join(', ')
    row.include = !!row.models
    row.confirmed = true
  }
  result.value = null
  progress.value = null
}
function download() {
  const blob = new Blob(
    [
      JSON.stringify(
        {
          mappings: rows.value.map(({ key, filename, models, include }) => ({ key, filename, models, include })),
          result: result.value,
        },
        null,
        2,
      ),
    ],
    { type: 'application/json' },
  )
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'product-image-matching.json'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<template>
  <Dialog
    :open="open"
    :title="t('interfaceText.importTitle')"
    :description="t('interfaceText.importHint')"
    :busy="busy"
    size="xl"
    @update:open="emit('update:open', $event)"
  >
    <input
      ref="fileInput"
      type="file"
      accept=".zip"
      class="sr-only"
      :aria-label="t('interfaceText.zip')"
      @change="
        (e) => {
          const file = (e.target as HTMLInputElement).files?.[0]
          if (file) select(file)
        }
      "
    />
    <div
      v-if="error"
      role="alert"
      class="mb-4 flex items-start gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
    >
      <AlertTriangle class="h-4 w-4 shrink-0" />
      {{ error }}
    </div>
    <button
      v-if="!zipFile"
      type="button"
      class="w-full rounded-xl border-2 border-dashed p-8 text-center hover:bg-muted/30"
      @click="fileInput?.click()"
      @dragover.prevent
      @drop.prevent="
        (e) => {
          const file = e.dataTransfer?.files[0]
          if (file) select(file)
        }
      "
    >
      <FileArchive class="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
      <span class="block font-medium">{{ t('interfaceText.drop') }}</span>
      <span class="mt-2 block text-xs leading-relaxed text-muted-foreground">
        {{ t('interfaceText.limits') }}
      </span>
    </button>
    <div v-else class="space-y-4">
      <p class="flex items-center gap-2 text-sm">
        <FileArchive class="h-5 w-5 text-primary" />
        <span class="truncate">{{ zipFile.name }}</span>
        <span class="shrink-0 text-xs text-muted-foreground">{{ fmtFileSize(zipFile.size) }}</span>
      </p>
      <p v-if="parsing" role="status" class="flex items-center gap-2 py-8 text-sm">
        <Loader2 class="h-5 w-5 animate-spin" />
        {{ t('interfaceText.checking') }}
      </p>
      <template v-else-if="rows.length && !result">
        <p class="rounded-lg bg-muted/40 p-3 text-xs leading-relaxed">
          {{ prepared ? t('interfaceText.prepared') : t('interfaceText.resize') }}
          {{ t('interfaceText.selection', { n: selectedCount, total: rows.length }) }}
        </p>
        <div class="max-h-[45dvh] space-y-3 overflow-auto pr-1">
          <div
            v-for="row in rows"
            :key="row.key"
            class="rounded-xl border p-3"
            :class="row.include ? 'border-primary/40' : 'opacity-75'"
          >
            <div class="flex items-start gap-3">
              <input
                v-model="row.include"
                type="checkbox"
                class="mt-5 h-4 w-4 shrink-0"
                :disabled="busy"
                :aria-label="t('interfaceText.selectFile', { file: row.filename })"
              />
              <span class="relative h-16 w-20 shrink-0 overflow-hidden rounded bg-muted">
                <ProgressivePhoto
                  :src="thumbnails.get(row.key)"
                  :alt="t('interfaceText.matchPreview')"
                  class="absolute inset-0 size-full object-contain"
                  loading="lazy"
                />
              </span>
              <div class="min-w-0 flex-1 space-y-2">
                <p class="truncate text-xs" :title="row.filename">{{ row.filename }}</p>
                <p v-if="row.conflicts?.length" class="text-xs text-amber-700">
                  {{ t('interfaceText.overlap') }}{{ row.conflicts.join(', ') }}
                </p>
                <Input
                  v-model="row.models"
                  :disabled="busy"
                  :aria-label="t('interfaceText.productModelLabel', { file: row.filename })"
                  :placeholder="t('interfaceText.modelHint')"
                  @update:model-value="row.confirmed = false"
                />
                <label v-if="needsSharedConfirmation(row)" class="flex items-center gap-2 text-xs">
                  <input v-model="row.confirmed" type="checkbox" :disabled="busy" />
                  {{ t('interfaceText.sharePhoto') }}
                </label>
                <p v-if="resolution.errors.has(row.key)" role="alert" class="text-xs text-destructive">
                  {{ resolution.errors.get(row.key) }}
                </p>
                <p v-else-if="!row.models" class="text-xs text-amber-700">
                  {{ t('interfaceText.unmatched') }}
                </p>
                <p v-else-if="!row.include" class="text-xs text-muted-foreground">{{ t('interfaceText.excluded') }}</p>
              </div>
            </div>
          </div>
        </div>
        <label class="flex items-center gap-2 text-sm">
          <input v-model="replace" type="checkbox" :disabled="busy" />
          {{ t('interfaceText.replace', { n: existingCount }) }}
        </label>
        <p v-if="resolution.errors.size" role="alert" class="text-sm text-destructive">
          {{ t('interfaceText.conflicts', { n: resolution.errors.size }) }}
        </p>
      </template>
      <div v-if="uploading && progress" role="status" class="space-y-2">
        <p class="text-sm">{{ t('interfaceText.uploading') }} {{ progress.done }} / {{ progress.total }}</p>
        <progress class="h-2 w-full" :value="progress.done" :max="progress.total || 1" />
        <p class="truncate text-xs text-muted-foreground">{{ progress.inFlight.join(' · ') }}</p>
      </div>
      <div v-if="result" class="space-y-3">
        <p role="status" class="rounded-lg bg-muted/40 p-3 text-sm">
          {{ t('interfaceText.ok') }} {{ result.ok }} · {{ t('interfaceText.skip') }} {{ result.skipped }} ·
          {{ t('interfaceText.pending') }} {{ result.unmatched }} · {{ t('interfaceText.error') }}
          {{ result.error }}
        </p>
        <ul class="max-h-72 divide-y overflow-auto rounded-lg border">
          <li v-for="(entry, index) in result.files" :key="index" class="space-y-1 p-3 text-xs">
            <p class="truncate font-medium">{{ entry.model || entry.filename }}</p>
            <p :class="entry.status === 'error' ? 'text-destructive' : 'text-muted-foreground'">
              {{ entry.status === 'ok' ? t('interfaceText.linked') : entry.message }}
            </p>
          </li>
        </ul>
      </div>
    </div>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <Button v-if="rows.length" variant="outline" :disabled="busy" @click="download">
          <Download class="mr-1 h-4 w-4" />
          {{ t('interfaceText.export') }}
        </Button>
        <Button v-if="zipFile" variant="outline" :disabled="busy" @click="reset">
          {{ t('interfaceText.otherZip') }}
        </Button>
        <Button v-if="result?.error" variant="outline" @click="retry">{{ t('interfaceText.retry') }}</Button>
        <Button
          v-if="rows.length && !result"
          :disabled="busy || !selectedCount || !!resolution.errors.size"
          @click="upload"
        >
          {{ t('interfaceText.confirm', { n: selectedCount }) }}
        </Button>
        <Button variant="outline" :disabled="busy" @click="emit('update:open', false)">
          {{ result ? t('common.done') : t('common.close') }}
        </Button>
      </div>
    </template>
  </Dialog>
</template>
