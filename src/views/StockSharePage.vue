<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { PackagePlus, RefreshCw, Printer } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { invokeCustomerService } from '@/lib/customerDirectory'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'

const props = defineProps<{ rules?: boolean }>()
const { t } = useI18n()
type Item = { model: string; level: number; color: string; boxes: number }
type Sheet = {
  no?: number
  name?: string
  parents?: string[]
  grps?: { g: string; lv?: string }[]
  resv_cats?: string[]
  count?: number
  first?: number
  second?: number
  held?: number
  items: Item[]
}
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' }).format(new Date())
const route = useRoute()
const day = ref(today())
watch(
  () => [route.query.day, route.query.batch],
  ([value], previous) => {
    if (props.rules || route.name !== 'receipts') return
    const next = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value <= today() ? value : today()
    if (previous && next === day.value) void load()
    day.value = next
  },
  { immediate: true },
)
const sheets = ref<Sheet[]>([])
const loading = ref(false)
const error = ref('')
let revision = 0
async function load() {
  const version = ++revision
  error.value = ''
  sheets.value = []
  loading.value = false
  if (!day.value || day.value > today()) return
  loading.value = true
  try {
    const result = await invokeCustomerService<{ day: string; sheets: Sheet[] }>({
      action: 'stock-share',
      day: day.value,
    })
    if (version !== revision) return
    if (!Array.isArray(result?.sheets) || result.day !== day.value) throw Error(t('share.failed'))
    sheets.value = result.sheets
  } catch (e) {
    if (version === revision) error.value = e instanceof Error ? e.message : t('share.failed')
  } finally {
    if (version === revision) loading.value = false
  }
}
watch(day, load, { immediate: true })
const rows = computed(() =>
  sheets.value
    .filter((s) => props.rules || s.items.length)
    .map((s) => ({
      ...s,
      models: [...new Set(s.items.map((x) => x.model))],
      boxes: s.items.reduce((sum, x) => sum + x.boxes, 0),
    })),
)
const fmt = (n?: number) => (n ?? 0).toLocaleString()
function printSheet(el: HTMLElement) {
  const popup = window.open('', '_blank')
  if (!popup) return
  popup.document.title = day.value + ' ' + t('share.daily')
  const title = popup.document.createElement('h2')
  title.textContent = popup.document.title + ' ' + (el.dataset.name ?? '')
  const style = popup.document.createElement('style')
  style.textContent =
    'body{font:14px sans-serif} table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;text-align:left;padding:8px}'
  popup.document.body.append(style, title, el.querySelector('table')!.cloneNode(true))
  popup.print()
}
</script>
<template>
  <Card class="min-w-0 overflow-hidden">
    <div class="flex flex-wrap items-center gap-3 border-b p-4">
      <PackagePlus class="size-5 text-primary" />
      <div class="flex-1 min-w-44">
        <h2 class="font-semibold">{{ rules ? t('share.rules') : t('share.daily') }}</h2>
        <p class="text-xs text-muted-foreground mt-1">{{ rules ? t('share.auto') : t('share.hint') }}</p>
      </div>
      <RouterLink v-if="rules" to="/receipts" class="text-primary text-sm font-medium">
        {{ t('share.daily') }} →
      </RouterLink>
      <input
        v-else
        v-model="day"
        :max="today()"
        type="date"
        class="rounded-xl border bg-background px-3 py-2 text-sm"
        :aria-label="t('share.daily')"
      />
      <Button variant="outline" size="icon" :loading="loading" :aria-label="t('share.reload')" @click="load">
        <RefreshCw v-if="!loading" class="size-4" />
      </Button>
    </div>
    <p v-if="error" role="alert" class="p-4 text-destructive">{{ error }}</p>
    <p v-else-if="!loading && !rows.length" class="p-8 text-center text-muted-foreground">{{ t('share.empty') }}</p>
    <div v-else-if="rules" class="overflow-auto max-h-[55vh]">
      <table class="w-full text-sm text-left">
        <thead class="sticky top-0 bg-muted">
          <tr>
            <th>{{ t('share.sheet') }}</th>
            <th>{{ t('admin.assignPage.grpList') }}</th>
            <th>{{ t('share.recon') }}</th>
            <th>{{ t('share.parents') }}</th>
            <th>{{ t('share.model') }}</th>
            <th>{{ t('share.one') }}</th>
            <th>{{ t('share.two') }}</th>
            <th>{{ t('share.held') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in rows" :key="s.no" class="border-t hover:bg-muted/40">
            <td class="font-medium">#{{ s.no }} · {{ s.name }}</td>
            <td>
              <div class="flex flex-wrap gap-1 min-w-64 max-w-xl">
                <span v-for="g in s.grps" :key="g.g" class="bg-primary/10 rounded-md px-2 py-1 text-xs">
                  {{ g.g }}
                  <strong v-if="g.lv" class="text-amber-600">{{ g.lv }}</strong>
                </span>
              </div>
            </td>
            <td>{{ s.resv_cats?.join(' · ') || '—' }}</td>
            <td :class="!s.parents?.length ? 'text-amber-600' : 'text-primary'">
              {{ s.parents?.join(' · ') || t('share.unmatched') }}
            </td>
            <td v-for="(v, i) in [s.count, s.first, s.second, s.held]" :key="i" class="text-right tabular-nums">
              {{ fmt(v) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <details
      v-for="s in rules ? [] : rows"
      :key="s.no ?? 'own'"
      :open="rows.length === 1"
      class="border-b"
      :data-name="s.name"
    >
      <summary class="cursor-pointer p-4 text-sm hover:bg-muted/40">
        <strong v-if="s.name" class="mr-3">#{{ s.no }} · {{ s.name }}</strong>
        <span class="font-semibold text-primary">{{ fmt(s.boxes) }} {{ t('share.boxes') }}</span>
        <span class="block mt-2 break-words text-muted-foreground">{{ s.models.join(' · ') }}</span>
      </summary>
      <div class="overflow-auto px-3">
        <table class="w-full text-sm text-left">
          <thead class="bg-muted">
            <tr>
              <th>{{ t('share.model') }}</th>
              <th>{{ t('share.grade') }}</th>
              <th>{{ t('share.color') }}</th>
              <th>{{ t('share.boxes') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(item, i) in s.items" :key="i" class="border-b">
              <td>{{ item.model }}</td>
              <td>{{ item.level }}</td>
              <td>{{ item.color || '—' }}</td>
              <td>{{ fmt(item.boxes) }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <th colspan="3">{{ day }}</th>
              <th>{{ fmt(s.boxes) }}</th>
            </tr>
          </tfoot>
        </table>
      </div>
      <Button
        variant="outline"
        class="m-3"
        @click="printSheet(($event.currentTarget as HTMLElement).closest('details')!)"
      >
        <Printer class="size-4" />
        {{ t('share.print') }}
      </Button>
    </details>
  </Card>
</template>
<style scoped>
th,
td {
  padding: 0.75rem;
  white-space: nowrap;
}
</style>
