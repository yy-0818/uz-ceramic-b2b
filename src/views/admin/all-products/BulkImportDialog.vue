<script setup lang="ts">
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
    error.value = '请选择 ZIP 文件'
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
    title="批量导入商品图"
    description="先预览并确认商品型号，再上传图片。重复候选默认不选择，已有主图默认保留。"
    :busy="busy"
    size="xl"
    @update:open="emit('update:open', $event)"
  >
    <input
      ref="fileInput"
      type="file"
      accept=".zip"
      class="sr-only"
      aria-label="选择商品图片包"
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
      <span class="block font-medium">选择或拖入展示图 ZIP 包</span>
      <span class="mt-2 block text-xs leading-relaxed text-muted-foreground">
        支持本地工具生成的列表 / 详情 / 放大图包，也支持按型号命名的普通图片包。每包最多 200
        个商品图资产，压缩前后均不超过 200 MB。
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
        正在校验图片和匹配商品型号…
      </p>
      <template v-else-if="rows.length && !result">
        <p class="rounded-lg bg-muted/40 p-3 text-xs leading-relaxed">
          {{ prepared ? '已包含三种尺寸展示图。' : '上传时会自动生成三种尺寸展示图，动图使用第一帧。' }}已选择
          {{ selectedCount }} /
          {{ rows.length }} 张主图。一个型号有多张候选时，请只选择一张；多个型号共用同图时，以逗号分隔填写。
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
                :aria-label="`选择 ${row.filename}`"
              />
              <img
                :src="thumbnails.get(row.key)"
                alt="图片匹配预览"
                class="h-16 w-20 shrink-0 rounded bg-muted object-contain"
                loading="lazy"
              />
              <div class="min-w-0 flex-1 space-y-2">
                <p class="truncate text-xs" :title="row.filename">{{ row.filename }}</p>
                <p v-if="row.conflicts?.length" class="text-xs text-amber-700">
                  其他图片包也包含这些型号的候选图，请确认主图后再选择：{{ row.conflicts.join(', ') }}
                </p>
                <Input
                  v-model="row.models"
                  :disabled="busy"
                  :aria-label="`商品型号 ${row.filename}`"
                  placeholder="填写准确型号；留空则暂不关联"
                  @update:model-value="row.confirmed = false"
                />
                <label v-if="needsSharedConfirmation(row)" class="flex items-center gap-2 text-xs">
                  <input v-model="row.confirmed" type="checkbox" :disabled="busy" />
                  确认这些型号共用这张图片
                </label>
                <p v-if="resolution.errors.has(row.key)" role="alert" class="text-xs text-destructive">
                  {{ resolution.errors.get(row.key) }}
                </p>
                <p v-else-if="!row.models" class="text-xs text-amber-700">
                  未匹配，填写型号后可选择导入。原图与展示图保留在本地。
                </p>
                <p v-else-if="!row.include" class="text-xs text-muted-foreground">
                  未选择；如存在重复候选，请确认主图后勾选。
                </p>
              </div>
            </div>
          </div>
        </div>
        <label class="flex items-center gap-2 text-sm">
          <input v-model="replace" type="checkbox" :disabled="busy" />
          替换已有主图（当前选择涉及 {{ existingCount }} 个已有图片的商品）
        </label>
        <p v-if="resolution.errors.size" role="alert" class="text-sm text-destructive">
          有 {{ resolution.errors.size }} 项匹配冲突，请修改型号或取消选择。
        </p>
      </template>
      <div v-if="uploading && progress" role="status" class="space-y-2">
        <p class="text-sm">正在上传 {{ progress.done }} / {{ progress.total }}</p>
        <progress class="h-2 w-full" :value="progress.done" :max="progress.total || 1" />
        <p class="truncate text-xs text-muted-foreground">{{ progress.inFlight.join(' · ') }}</p>
      </div>
      <div v-if="result" class="space-y-3">
        <p role="status" class="rounded-lg bg-muted/40 p-3 text-sm">
          成功 {{ result.ok }} · 保留 / 跳过 {{ result.skipped }} · 待匹配 {{ result.unmatched }} · 失败
          {{ result.error }}
        </p>
        <ul class="max-h-72 divide-y overflow-auto rounded-lg border">
          <li v-for="(entry, index) in result.files" :key="index" class="space-y-1 p-3 text-xs">
            <p class="truncate font-medium">{{ entry.model || entry.filename }}</p>
            <p :class="entry.status === 'error' ? 'text-destructive' : 'text-muted-foreground'">
              {{ entry.status === 'ok' ? '已关联商品主图' : entry.message }}
            </p>
          </li>
        </ul>
      </div>
    </div>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <Button v-if="rows.length" variant="outline" :disabled="busy" @click="download">
          <Download class="mr-1 h-4 w-4" />
          导出匹配结果
        </Button>
        <Button v-if="zipFile" variant="outline" :disabled="busy" @click="reset">选择其他包</Button>
        <Button v-if="result?.error" variant="outline" @click="retry">仅重试失败项</Button>
        <Button
          v-if="rows.length && !result"
          :disabled="busy || !selectedCount || !!resolution.errors.size"
          @click="upload"
        >
          确认上传 {{ selectedCount }} 张主图
        </Button>
        <Button variant="outline" :disabled="busy" @click="emit('update:open', false)">
          {{ result ? '完成' : '关闭' }}
        </Button>
      </div>
    </template>
  </Dialog>
</template>
