<script setup lang="ts">
import TaskState from '@/components/ui/TaskState.vue'
import { oc } from '@/lib/orderCenter'
import { onDeskRefresh } from '@/composables/useDeskRefresh'
import { signal } from '@/lib/usageSignal'
import { shadeLabel } from '@/lib/shadeLabel'

import { ref, computed, watch, onActivated } from 'vue'
import { supabase } from '@/lib/supabase'
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
import { Star, Bell, X, Check } from 'lucide-vue-next'
const props = defineProps<{ user: string; product?: ProductWithColors; compact?: boolean; embedded?: boolean }>()
const { t } = useI18n()
const { fetchCatalogDetails } = useProducts()
type Mark = { product_id: string; grade: number; shade: string }
const table = () => (supabase as any).from('customer_bookmarks')
const list = ref<Mark[]>([])
const arrived = ref(new Set<Mark>())
const models = ref(new Map<string, string>())
const busy = ref(false),
  failed = ref(false)
const favorite = computed(() => list.value.some((r) => !r.grade))
const alerts = computed(() => list.value.filter((r) => r.grade))
const grades = computed(() =>
  [1, 2].filter(
    (level) =>
      subscribed(level) || !(level === 1 ? props.product?.total_boxes_level1 : props.product?.total_boxes_level2),
  ),
)
function subscribed(grade: number) {
  return alerts.value.some((r) => r.grade === grade && !r.shade)
}
let revision = 0
const deskMobile = onDeskRefresh(
  async (batch) => {
    if (busy.value) return false
    await load(batch ? 2 : 1)
    return !failed.value
  },
  { panel: 'bookmarks', ready: () => !busy.value && !failed.value },
)
async function load(concurrency: 1 | 2 = 1) {
  const id = ++revision
  busy.value = true
  failed.value = false
  try {
    let q = table().select('product_id,grade,shade').eq('user_id', props.user)
    if (props.product) q = q.eq('product_id', props.product.product_id)
    const { data, error } = await q
    if (error || !Array.isArray(data)) throw Error()
    if (id !== revision) return
    const rows: Mark[] = data
    const products = props.product
      ? [props.product]
      : await fetchCatalogDetails([...new Set(rows.map((r) => r.product_id))], concurrency)
    if (id !== revision) return
    models.value = new Map(products.map((p) => [p.product_id, p.model]))
    const byId = new Map(products.map((p) => [p.product_id, p]))
    arrived.value = new Set(
      rows.filter((r) => {
        const p = byId.get(r.product_id)
        if (!p || !r.grade) return false
        return r.shade
          ? p.colors?.some((c) => c.stock_level === r.grade && c.color_code === r.shade && c.boxes > 0)
          : (r.grade === 1 ? p.total_boxes_level1 : p.total_boxes_level2) > 0
      }),
    )
    list.value = rows
  } catch {
    if (id === revision) failed.value = true
  } finally {
    if (id === revision) busy.value = false
  }
}
watch(
  [() => props.user, () => props.product?.product_id],
  () => {
    list.value = []
    void load()
  },
  { immediate: true },
)
onActivated(() => {
  if (!busy.value) void load()
})
async function change(row: Mark, remove = false) {
  if (busy.value) return
  const id = revision
  busy.value = true
  const entry = { ...row, user_id: props.user }
  try {
    const { error } = await (remove ? table().delete().match(entry) : table().insert(entry))
    if (error) throw error
    if (id === revision) {
      if (!remove) signal('favorite', [row.product_id])
      await load()
    }
  } catch {
    if (id === revision) {
      failed.value = true
      busy.value = false
    }
  }
}
</script>
<template>
  <div v-if="compact && product" class="bookmark-actions flex items-center -my-2">
    <Button
      type="button"
      size="icon"
      variant="ghost"
      class="size-10 rounded-full text-primary"
      :disabled="busy"
      :aria-pressed="favorite"
      :title="t(favorite ? 'desk.unsave' : 'desk.save')"
      :aria-label="t(favorite ? 'desk.unsave' : 'desk.save')"
      @click="change({ product_id: product.product_id, grade: 0, shade: '' }, favorite)"
    >
      <Star class="size-5" :class="{ 'fill-primary': favorite }" />
    </Button>
    <Button
      v-for="level in grades"
      :key="level"
      type="button"
      variant="ghost"
      class="px-1 h-10 text-xs gap-1 text-primary"
      :disabled="busy"
      :aria-label="t('desk.alert') + ' L' + level"
      :title="t('desk.alert') + ' L' + level"
      :aria-pressed="subscribed(level)"
      @click="change({ product_id: product.product_id, grade: level, shade: '' }, subscribed(level))"
    >
      <Bell class="size-4" :class="{ 'fill-primary': subscribed(level) }" />
      L{{ level }}
    </Button>
    <span v-if="failed && deskMobile" role="alert" class="text-destructive">{{ t('feedback.failed') }}</span>
    <button v-else-if="failed" type="button" class="text-destructive" @click="load()">{{ t('common.refresh') }}</button>
  </div>
  <div v-else-if="product" class="bookmark-actions space-y-2 text-sm">
    <div class="flex flex-wrap gap-2 items-center">
      <Button
        type="button"
        :disabled="busy"
        :aria-pressed="favorite"
        variant="outline"
        class="flex-1 min-h-11 h-auto px-3 py-2 gap-2 whitespace-normal aria-pressed:bg-accent aria-pressed:text-primary"
        @click="change({ product_id: product.product_id, grade: 0, shade: '' }, favorite)"
      >
        <Star class="size-4 shrink-0" :class="{ 'fill-primary text-primary': favorite }" />
        {{ t(favorite ? 'desk.unsave' : 'desk.save') }}
      </Button>
    </div>
    <div v-if="grades.length" class="rounded-xl bg-muted/60 p-2">
      <div class="flex items-center gap-2 flex-wrap">
        <span class="inline-flex gap-1.5 items-center font-medium px-1 text-xs">
          <Bell class="size-4 text-primary" />
          {{ t('desk.alert') }}
        </span>
        <div class="flex gap-1.5 flex-1">
          <Button
            v-for="level in grades"
            :key="level"
            type="button"
            class="flex-1 px-2 gap-1 min-h-11"
            :variant="subscribed(level) ? 'default' : 'outline'"
            :disabled="busy"
            :aria-label="t('desk.alert') + ' L' + level"
            :aria-pressed="subscribed(level)"
            @click="change({ product_id: product.product_id, grade: level, shade: '' }, subscribed(level))"
          >
            <Check v-if="subscribed(level)" class="size-4" />
            L{{ level }}
          </Button>
        </div>
      </div>
      <p class="text-xs text-muted-foreground mt-2 px-1">{{ t('desk.gradeHint') }}</p>
    </div>
    <p v-if="failed && deskMobile" role="alert" class="text-destructive">{{ t('feedback.failed') }}</p>
    <Button v-else-if="failed" type="button" variant="outline" @click="load()">
      {{ t('feedback.failed') }} · {{ t('common.refresh') }}
    </Button>
  </div>
  <component
    :is="embedded ? 'div' : 'details'"
    v-else-if="embedded || list.length || failed"
    class="text-sm"
    :class="{ 'rounded-2xl border bg-card': !embedded }"
  >
    <p v-if="embedded && busy && !list.length" role="status" class="text-muted-foreground text-xs px-3 pb-3">
      {{ t('common.loading') }}
    </p>
    <TaskState
      v-else-if="embedded && !list.length && !failed"
      kind="saved"
      :title="oc('savedHint')"
      :hint="t('desk.gradeHint')"
    >
      <RouterLink to="/catalog" class="rounded-xl bg-primary px-4 text-primary-foreground">
        {{ oc('browse') }}
      </RouterLink>
    </TaskState>
    <summary v-if="!embedded" class="cursor-pointer font-semibold p-3">
      {{ t('desk.saved') }} · {{ list.length }}
    </summary>
    <div v-for="(group, index) in [list.filter((r) => !r.grade), alerts]" :key="index">
      <template v-if="group.length">
        <h3 class="px-4 py-2 text-xs bg-muted/60 font-semibold">
          {{ t(group[0]?.grade ? 'desk.alert' : 'desk.save') }} · {{ group.length }}
        </h3>
        <div v-for="row in group" :key="JSON.stringify(row)" class="flex items-center gap-2 px-3 border-t">
          <component :is="row.grade ? Bell : Star" class="size-4 text-primary" />
          <RouterLink
            v-if="models.has(row.product_id)"
            class="flex-1 py-3 font-semibold break-all"
            :to="{
              path: '/catalog',
              query: { product: row.product_id, level: row.grade || undefined, color: row.shade || undefined },
            }"
          >
            {{ models.get(row.product_id) }}
            <b v-if="arrived.has(row)" class="text-xs text-primary">{{ t('desk.ready') }}</b>
            <span v-if="row.grade" class="ml-2 text-xs text-primary">
              L{{ row.grade }}{{ row.shade ? ' · ' + shadeLabel(row.shade, t) : '' }}
            </span>
          </RouterLink>
          <span v-else class="flex-1">{{ t('desk.noStockData') }}</span>
          <Button
            variant="ghost"
            size="icon"
            :aria-label="
              t('common.delete') + ' ' + (models.get(row.product_id) || '') + (row.grade ? ' L' + row.grade : '')
            "
            :disabled="busy"
            @click="change(row, true)"
          >
            <X class="size-4" />
          </Button>
        </div>
      </template>
    </div>
    <p v-if="deskMobile && failed" class="text-sm px-3 text-destructive" role="alert">{{ t('feedback.failed') }}</p>
    <Button v-else-if="failed" variant="outline" @click="load()">
      {{ t('feedback.failed') }} · {{ t('common.refresh') }}
    </Button>
  </component>
</template>
