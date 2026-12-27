<script setup lang="ts">
import { onPageRefresh } from '@/composables/usePageRefresh'
import { useWords } from '@/components/finder/tools'
const fw = useWords()
import { useFavoriteFilter } from '@/components/finder/useFavoriteFilter'
import { useProducts } from '@/composables/useProducts'
import { useAuth } from '@/composables/useAuth'
import { allows } from '@/lib/staffPermissions'
const { appUser } = useAuth()
const favorites = useFavoriteFilter()
const { fetchCatalogSummary, fetchCatalogDetails } = useProducts()
const current = ref<Record<string, string>>({})
const lookupKey = (i: Item) => JSON.stringify([i.model, i.level, i.color])
async function check(i: Item) {
  const key = lookupKey(i),
    user = appUser.value?.id
  current.value[key] = '…'
  try {
    const list = (await fetchCatalogSummary()).filter((p) => p.model === i.model)
    if (list.length !== 1) throw Error()
    const p = (await fetchCatalogDetails([list[0].product_id])).find((row) => row.product_id === list[0].product_id)
    if (user !== appUser.value?.id || !p) throw Error()
    const boxes =
      p.colors.find((c) => c.stock_level === Number(i.level) && c.color_code === (i.color || '无色号'))?.boxes ?? 0
    current.value[key] = fw('available') + ' ' + boxes
  } catch {
    current.value[key] = fw('fail')
  }
}
watch(
  () => appUser.value?.id,
  () => (current.value = {}),
)

import { shadeLabel } from '@/lib/shadeLabel'

import TableSkeleton from '@/components/ui/TableSkeleton.vue'
import Skeleton from '@/components/ui/Skeleton.vue'

import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ChevronRight, Info, PackagePlus, RefreshCw, Printer, Search } from 'lucide-vue-next'
import { parseDate, today as localToday } from '@internationalized/date'
import ReceiptDatePicker from './ReceiptDatePicker.vue'
import Input from '@/components/ui/Input.vue'
import { useI18n } from '@/lib/i18n'
import { pageRead } from '@/lib/pageCache'
import { invokeCustomerService } from '@/lib/customerDirectory'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'

const props = defineProps<{ rules?: boolean }>()
const { t, numberLocale } = useI18n()
type Item = { model: string; level: number; color: string; boxes: number }
type Sheet = {
  receiptOnly?: boolean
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
const today = () => localToday('Asia/Tashkent').toString()
function validDay(value: unknown) {
  try {
    if (typeof value === 'string' && value <= today() && parseDate(value).toString() === value) return value
  } catch {
    return today()
  }
  return today()
}
const route = useRoute()
const day = ref(today())
watch(
  () => [route.query.day, route.query.batch],
  ([value], previous) => {
    if (props.rules || route.name !== 'receipts') return
    const next = validDay(value)
    if (previous && next === day.value) void load(true)
    day.value = next
  },
  { immediate: true },
)
const sheets = ref<Sheet[]>([])
const loading = ref(false)
const error = ref('')
let revision = 0
async function load(force = false) {
  current.value = {}
  const version = ++revision
  error.value = ''
  sheets.value = []
  loading.value = false
  if (!day.value || day.value > today()) return
  loading.value = true
  try {
    const dayKey = day.value
    const result = await pageRead(
      'receipts:' + dayKey,
      dayKey === today() ? 60000 : 600000,
      async () => {
        const value = await invokeCustomerService<{ day: string; sheets: Sheet[] }>({
          action: 'stock-share',
          day: dayKey,
        })
        if (!Array.isArray(value?.sheets) || value.day !== dayKey) throw Error(t('share.failed'))
        return value
      },
      force,
    )
    if (version !== revision) return
    sheets.value = result.sheets
  } catch (e) {
    if (version === revision) error.value = e instanceof Error ? e.message : t('share.failed')
  } finally {
    if (version === revision) loading.value = false
  }
}
watch(day, () => load(), { immediate: true })
const rows = computed(() =>
  sheets.value
    .filter((s) => (props.rules ? !s.receiptOnly : s.items.length))
    .map((s, index) => ({
      ...s,
      index,
      title: s.receiptOnly
        ? t('share.third')
        : s.name
          ? `#${s.no ?? index + 1} · ${s.name}`
          : `${t('share.sheet')} #${s.no ?? index + 1}`,
      boxes: s.items.reduce((sum, x) => sum + x.boxes, 0),
    })),
)
const fmt = (value = 0) => value.toLocaleString(numberLocale.value)
const total = computed(() => rows.value.reduce((sum, row) => sum + row.boxes, 0))
const filter = ref(typeof route.query.q === 'string' ? route.query.q : '')
watch(
  () => route.query.q,
  (v) => {
    if (route.path === '/receipts' && typeof v === 'string') filter.value = v
  },
)
const term = computed(() => filter.value.trim().toLowerCase())
const matches = (item: Item) => item.model.toLowerCase().includes(term.value)
const visible = computed(() => {
  const filtered = favorites.only.value
    ? rows.value
        .map((row) => {
          const items = row.items.filter((i) => favorites.models.value.has(i.model))
          return { ...row, items, boxes: items.reduce((n, i) => n + i.boxes, 0) }
        })
        .filter((row) => row.items.length)
    : rows.value
  return term.value ? filtered.filter((row) => row.items.some(matches)) : filtered
})
const expanded = ref(new Set<number>())
const allOpen = computed(() => visible.value.length > 0 && visible.value.every((row) => expanded.value.has(row.index)))
function toggle(index: number) {
  if (!expanded.value.delete(index)) expanded.value.add(index)
}
function toggleAll() {
  const close = allOpen.value
  for (const row of visible.value) {
    if (close) expanded.value.delete(row.index)
    else expanded.value.add(row.index)
  }
}
watch([sheets, term, favorites.models, favorites.only], () => {
  expanded.value = new Set(term.value || visible.value.length === 1 ? visible.value.map((row) => row.index) : [])
})
function printSheet(el: HTMLElement) {
  const popup = window.open('', '_blank')
  if (!popup) return
  popup.document.title = day.value + ' ' + t('share.daily')
  const title = popup.document.createElement('h2')
  title.textContent = popup.document.title + ' ' + (el.dataset.name ?? '')
  const style = popup.document.createElement('style')
  style.textContent =
    'button{display:none}body{font:14px sans-serif} table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;text-align:left;padding:8px} th:last-child,td:last-child{text-align:right} a{color:inherit;text-decoration:none}'
  popup.document.body.append(style, title, el.querySelector('table')!.cloneNode(true))
  popup.print()
}

const pullEnabled = onPageRefresh(
  async () => {
    await load(true)
    return !error.value
  },
  { busy: () => loading.value, when: () => !!day.value && day.value <= today() },
)
</script>
<template>
  <Card v-if="rules" class="rules min-w-0 overflow-hidden">
    <div class="flex flex-wrap items-center gap-3 border-b p-4">
      <PackagePlus class="size-5 text-primary" />
      <div class="flex-1 min-w-44">
        <h2 class="font-semibold">{{ t('share.rules') }}</h2>
        <p class="text-xs text-muted-foreground mt-1">{{ t('share.auto') }}</p>
      </div>
      <RouterLink to="/receipts" class="text-primary text-sm font-medium">{{ t('share.daily') }} →</RouterLink>
      <Button
        v-if="!pullEnabled"
        variant="outline"
        size="icon"
        :loading="loading"
        :aria-label="t('share.reload')"
        @click="load(true)"
      >
        <RefreshCw v-if="!loading" class="size-4" />
      </Button>
    </div>
    <p v-if="error" role="alert" class="p-4 text-destructive">{{ error }}</p>
    <TableSkeleton v-else-if="loading" />
    <p v-else-if="!rows.length" class="p-8 text-center text-muted-foreground">{{ t('share.empty') }}</p>
    <div v-else class="overflow-x-auto">
      <table class="w-full text-sm text-left">
        <thead class="sticky top-0 bg-muted">
          <tr>
            <th>{{ t('share.sheet') }} ({{ rows.length }})</th>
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
  </Card>
  <section v-else class="flex min-w-0 flex-col gap-2.5" :aria-busy="loading">
    <Card class="space-y-3 p-3 sm:p-5">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 class="sr-only">{{ t('share.daily') }}</h2>
        <ReceiptDatePicker v-model="day" :loading="loading" @reload="load(true)" />
      </div>
      <p class="flex gap-2 rounded-[10px] bg-muted/60 p-2.5 text-xs leading-5 text-foreground/80">
        <Info class="mt-0.5 size-4 shrink-0 text-primary" />
        {{ t('share.hint') }}
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <Skeleton v-if="loading" class="h-9 w-40 max-w-full rounded-full" />
        <div
          v-else-if="day && !error"
          class="flex flex-wrap items-center gap-2 rounded-full bg-primary/10 px-3 py-2 text-sm font-semibold tabular-nums text-primary"
          aria-live="polite"
        >
          {{ t('share.count', { n: fmt(favorites.only.value ? visible.length : rows.length) }) }}
          <span class="h-3 border-l border-primary/25"></span>
          {{ fmt(favorites.only.value ? visible.reduce((n, s) => n + s.boxes, 0) : total) }} {{ t('share.boxes') }}
        </div>
        <button
          v-if="favorites.allowed.value"
          class="w-fit text-sm rounded-xl px-3 min-h-10 text-primary hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:font-semibold"
          :aria-pressed="favorites.only.value"
          @click="favorites.toggle"
        >
          {{ favorites.only.value ? '★' : '☆' }} {{ fw('fav') }} {{ favorites.error.value ? fw('fail') : '' }}
        </button>
        <label class="relative order-last w-full sm:order-none sm:ml-auto sm:w-60">
          <Search class="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
          <Input
            v-model="filter"
            type="search"
            class="h-10 rounded-[10px] pl-9"
            :placeholder="t('share.filter')"
            :aria-label="t('share.filter')"
          />
        </label>
        <Button
          variant="ghost"
          size="sm"
          class="ml-auto px-2 text-primary disabled:text-muted-foreground disabled:opacity-80 sm:ml-0"
          :disabled="!visible.length"
          @click="toggleAll"
        >
          {{ t(allOpen ? 'common.collapseAll' : 'common.expandAll') }}
        </Button>
      </div>
    </Card>
    <p v-if="error" role="alert" class="p-4 text-destructive">{{ error }}</p>
    <div v-else-if="loading" role="status" :aria-label="t('common.loading')" class="space-y-2.5">
      <Card v-for="i in 5" :key="i" class="flex h-[54px] items-center gap-2 rounded-xl px-3 sm:px-5">
        <Skeleton class="size-4" />
        <Skeleton class="h-4 w-2/5" />
        <Skeleton class="ml-auto h-4 w-1/4" />
      </Card>
    </div>
    <p v-else-if="!visible.length" role="status" class="p-8 text-center text-muted-foreground">
      {{ !day ? t('share.pick') : rows.length ? t('chat.noResults') : t('share.empty') }}
    </p>
    <Card
      v-for="sheet in visible"
      :key="sheet.index"
      class="receipt overflow-hidden rounded-xl border-border"
      :data-name="sheet.title"
    >
      <button
        type="button"
        class="flex w-full items-center gap-2 px-3 py-4 text-left text-sm font-semibold hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset sm:px-5"
        :class="{ 'bg-primary/10 shadow-[inset_3px_0_hsl(var(--primary))]': expanded.has(sheet.index) }"
        :aria-expanded="expanded.has(sheet.index)"
        @click="toggle(sheet.index)"
      >
        <ChevronRight
          class="size-4 shrink-0 text-primary transition-transform"
          :class="{ 'rotate-90': expanded.has(sheet.index) }"
        />
        <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{{ sheet.title }}</span>
        <strong class="tabular-nums text-primary sm:text-base">{{ fmt(sheet.boxes) }} {{ t('share.boxes') }}</strong>
      </button>
      <div v-if="expanded.has(sheet.index)" class="px-3 pb-3 sm:px-5">
        <div class="flex justify-end py-2">
          <Button
            variant="outline"
            size="sm"
            class="rounded-[10px] text-xs"
            @click="printSheet(($event.currentTarget as HTMLElement).closest<HTMLElement>('.receipt')!)"
          >
            <Printer class="size-4" />
            {{ t('share.print') }}
          </Button>
        </div>
        <table class="w-full table-fixed text-center text-xs tabular-nums sm:text-sm">
          <colgroup>
            <col class="w-[36%]" />
            <col class="w-[17%]" />
            <col class="w-[21%]" />
            <col class="w-[26%]" />
          </colgroup>
          <thead class="bg-muted/60 text-muted-foreground">
            <tr>
              <th class="text-left">{{ t('share.model') }}</th>
              <th>{{ t('share.grade') }}</th>
              <th>{{ t('share.color') }}</th>
              <th class="text-right">{{ t('share.boxes') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(item, index) in sheet.items"
              :key="index"
              class="border-b border-border/70 hover:bg-accent"
              :class="{ 'bg-primary/10': term && matches(item) }"
            >
              <td class="text-left">
                <strong v-if="sheet.receiptOnly">{{ item.model }}</strong>
                <RouterLink
                  v-else
                  class="font-semibold text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-current"
                  :to="{ name: 'catalog', query: { model: item.model, color: item.color, level: item.level } }"
                >
                  {{ item.model }}
                </RouterLink>
                <button
                  v-if="!sheet.receiptOnly && allows(appUser, 'catalog')"
                  class="block text-xs py-1 text-primary"
                  @click="check(item)"
                >
                  {{ current[lookupKey(item)] || fw('check') }}
                </button>
              </td>
              <td>{{ item.level }}</td>
              <td>{{ shadeLabel(item.color, t) }}</td>
              <td class="text-right font-bold">{{ fmt(item.boxes) }}</td>
            </tr>
          </tbody>
          <tfoot class="bg-primary/10 text-primary">
            <tr>
              <th colspan="3" class="text-left">{{ t('share.total') }}</th>
              <th class="text-right">{{ fmt(sheet.boxes) }}</th>
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  </section>
</template>
<style scoped>
.rules :is(th, td) {
  padding: 0.75rem;
  white-space: nowrap;
}
.receipt :is(th, td) {
  @apply px-1 py-3 sm:px-3;
  overflow-wrap: anywhere;
}
</style>
