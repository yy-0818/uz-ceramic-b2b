<script setup lang="ts">
import { ref, computed, watch, onActivated } from 'vue'
import { supabase } from '@/lib/supabase'
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
import { Star, Bell, X } from 'lucide-vue-next'
const props = defineProps<{ user: string; product?: ProductWithColors }>()
const { t } = useI18n()
const { fetchCatalogDetails } = useProducts()
type Mark = { product_id: string; grade: number; shade: string }
const table = () => (supabase as any).from('customer_bookmarks')
const list = ref<Mark[]>([])
const models = ref(new Map<string, string>())
const busy = ref(false),
  failed = ref(false),
  shade = ref(''),
  grade = ref(1)
const favorite = computed(() => list.value.some((r) => !r.grade))
const inStock = computed(() =>
  props.product?.colors?.some(
    (c) => c.stock_level === grade.value && c.color_code === shade.value.trim() && c.boxes > 0,
  ),
)
let revision = 0
async function load() {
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
      : await fetchCatalogDetails([...new Set(rows.map((r) => r.product_id))])
    if (id !== revision) return
    models.value = new Map(products.map((p) => [p.product_id, p.model]))
    list.value = rows
  } catch {
    if (id === revision) failed.value = true
  } finally {
    if (id === revision) busy.value = false
  }
}
watch(
  () => [props.user, props.product?.product_id],
  () => {
    list.value = []
    shade.value = ''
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
      shade.value = ''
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
  <details v-if="product || list.length || failed" class="rounded-2xl border bg-card p-3 text-sm">
    <summary class="cursor-pointer font-semibold">{{ t('desk.saved') }} · {{ list.length }}</summary>
    <div class="mt-3 space-y-2">
      <Button
        v-if="product"
        :disabled="busy"
        :aria-pressed="favorite"
        variant="outline"
        @click="change({ product_id: product.product_id, grade: 0, shade: '' }, favorite)"
      >
        <Star class="size-4 mr-2" :class="{ 'fill-primary': favorite }" />
        {{ t(favorite ? 'desk.unsave' : 'desk.save') }}
      </Button>
      <form
        v-if="product"
        class="flex gap-2 flex-wrap"
        @submit.prevent="
          shade.trim() && !inStock && change({ product_id: product.product_id, grade, shade: shade.trim() })
        "
      >
        <select v-model.number="grade" :aria-label="t('orderingUi.grade')" class="border rounded-lg bg-card px-2">
          <option :value="1">L1</option>
          <option :value="2">L2</option>
        </select>
        <input
          v-model="shade"
          required
          maxlength="16"
          class="rounded-lg border px-2 bg-card min-w-0 flex-1 basis-20 text-base"
          :aria-label="t('orderingUi.color')"
          :placeholder="t('orderingUi.color')"
        />
        <Button type="submit" :disabled="busy || !shade.trim() || inStock">
          <Bell class="size-4 mr-1" />
          {{ t('desk.alert') }}
        </Button>
      </form>
      <p v-if="inStock" class="text-primary">{{ t('desk.ready') }}</p>
      <div v-for="row in list" :key="JSON.stringify(row)" class="flex items-center gap-2 border-t">
        <RouterLink
          v-if="models.has(row.product_id)"
          class="text-primary flex-1 break-all"
          :to="{
            path: '/catalog',
            query: { product: row.product_id, level: row.grade || undefined, color: row.shade || undefined },
          }"
        >
          {{ models.get(row.product_id) }} {{ row.grade ? '· L' + row.grade + ' · ' + row.shade : '★' }}
        </RouterLink>
        <span v-else class="flex-1">{{ t('desk.noStockData') }}</span>
        <Button
          variant="ghost"
          size="icon"
          :aria-label="t('common.delete')"
          :disabled="busy"
          @click="change(row, true)"
        >
          <X class="size-4" />
        </Button>
      </div>
      <Button v-if="failed" variant="outline" @click="load">
        {{ t('feedback.failed') }} · {{ t('common.refresh') }}
      </Button>
    </div>
  </details>
</template>
