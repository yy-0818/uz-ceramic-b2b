<script setup lang="ts">
import { computed, ref, shallowRef, watch, onMounted } from 'vue'
import { ChevronLeft, ChevronRight, RefreshCw, Search, Eye, Layers } from 'lucide-vue-next'
import Dialog from '@/components/ui/Dialog.vue'
import { useI18n } from '@/lib/i18n'
import { gradeLabel, shadeLabel } from '@/lib/shadeLabel'
import { supabase } from '@/lib/supabase'
import type { Account } from '@/composables/useAccounts'
import type { InventoryInspectionReport as Report } from '@/types/inventoryInspection'
const props = defineProps<{ target: Account }>()
const emit = defineEmits<{ close: [] }>()
const { t, numberLocale } = useI18n()
const data = shallowRef<Report>()
const busy = ref(false),
  failed = ref(false),
  preview = ref(false),
  query = ref(''),
  filter = ref(''),
  page = ref(0)
const fmt = (n: number) => n.toLocaleString(numberLocale.value)
async function load() {
  if (busy.value) return
  busy.value = true
  failed.value = false
  data.value = undefined
  query.value = ''
  filter.value = ''
  page.value = 0
  try {
    const { data: report, error } = await supabase.rpc(
      'inspect_inventory' as never,
      { p_account: props.target.id } as never,
    )
    if (error || !report) throw Error()
    data.value = report as Report
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
onMounted(load)
const rows = computed(() =>
  (data.value?.rows ?? []).map((item) => {
    let first = 0,
      second = 0,
      reserved = 0
    for (const [, level, a, r] of item.colors ?? []) {
      if (level === 1) first += a
      else second += a
      reserved += r
    }
    const sheets = item.auto ? (data.value?.sheets?.filter((s) => Object.hasOwn(s.models, item.model)) ?? []) : []
    return { ...item, sheets, first, second, reserved, total: first + second + reserved }
  }),
)
const granted = computed(() => rows.value.filter((r) => r.auto || r.manual))
const visible = computed(() => rows.value.filter((r) => r.total > 0))
const sheets = computed(() =>
  data.value?.sheets?.map((sheet) => ({
    ...sheet,
    canFilter: Object.keys(sheet.models).length > 0,
    available:
      sheet.count ??
      visible.value.filter(
        (r) => r.auto && r.colors?.some(([, grade, a, b]) => ((sheet.models[r.model] ?? 0) & grade) !== 0 && a + b > 0),
      ).length,
  })),
)
const metrics = computed(() =>
  preview.value
    ? ([
        ['available', visible.value.length],
        ['first', visible.value.reduce((n, r) => n + r.first, 0)],
        ['second', visible.value.reduce((n, r) => n + r.second, 0)],
        ['reserved', visible.value.reduce((n, r) => n + r.reserved, 0)],
        ['boxes', visible.value.reduce((n, r) => n + r.total, 0)],
      ] as const)
    : ([
        ['auto', granted.value.filter((r) => r.auto).length],
        ['manual', granted.value.filter((r) => r.manual).length],
        ['overlap', granted.value.filter((r) => r.manual && r.auto).length],
        ['total', granted.value.length],
        ['available', visible.value.length],
      ] as const),
)
const matches = computed(() => {
  const key = query.value.trim().toUpperCase()
  return (preview.value || filter.value === 'available' ? visible.value : granted.value).filter((r) => {
    if (!preview.value && filter.value) {
      if (filter.value === 'manual' && !r.manual) return false
      if (filter.value === 'auto' && !r.auto) return false
      if (filter.value === 'overlap' && !(r.auto && r.manual)) return false
      if (filter.value.startsWith('#') && !r.sheets.some((s) => '#' + s.no === filter.value)) return false
      if (filter.value.startsWith('@') && (!r.manual || '@' + r.stock_group !== filter.value)) return false
    }
    return (
      !key ||
      r.model.toUpperCase().includes(key) ||
      r.colors?.some((c) => shadeLabel(c[0], t).toUpperCase().includes(key))
    )
  })
})
const size = 25
const list = computed(() => matches.value.slice(page.value * size, (page.value + 1) * size))
const pages = computed(() => Math.max(1, Math.ceil(matches.value.length / size)))
watch([filter, query, preview], () => {
  page.value = 0
})
watch(preview, () => {
  filter.value = ''
  query.value = ''
})
function changePage(e: Event, delta: number) {
  page.value += delta
  ;(e.currentTarget as HTMLElement).closest('[role=dialog]')?.querySelector('.dialog-body')?.scrollTo(0, 0)
}
function choose(value: string) {
  filter.value = filter.value === value ? '' : value
}
</script>
<template>
  <Dialog
    :open="true"
    size="xl"
    class="inspection-shell"
    focus-content
    :title="target.account_name + ' · ' + t('inspection.title')"
    @update:open="
      (open) => {
        if (!open) emit('close')
      }
    "
  >
    <div class="inspection">
      <div class="flex gap-2 items-center">
        <div class="grid grid-cols-2 bg-muted rounded-xl p-1 grow min-w-0">
          <button
            v-for="mode in [false, true]"
            :key="String(mode)"
            :aria-pressed="preview === mode"
            class="flex items-center justify-center gap-2 rounded-lg text-sm min-h-10 px-1 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            @click="preview = mode"
          >
            <component :is="mode ? Eye : Layers" class="size-4 hidden sm:block" />
            {{ mode ? t('inspection.preview') : t('inspection.access') }}
          </button>
        </div>
        <button
          class="shrink-0 rounded-xl border size-11 grid place-items-center hover:bg-muted"
          :aria-label="t('inspection.refresh')"
          :disabled="busy"
          @click="load"
        >
          <RefreshCw class="size-4" :class="{ 'animate-spin': busy }" />
        </button>
      </div>
      <p v-if="busy" role="status">{{ t('common.loading') }}</p>
      <p v-else-if="failed" role="alert">{{ t('inspection.failed') }}</p>
      <p v-else-if="!data?.allowed" role="status">{{ t('inspection.denied') }}</p>
      <template v-else>
        <div class="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
          <span v-if="preview">{{ t('inspection.readonly') }}</span>
          <span v-if="data.synced">
            {{ t('inspection.sync') }} ·
            {{
              new Date(data.synced).toLocaleString(numberLocale, {
                dateStyle: 'short',
                timeStyle: 'short',
                timeZone: 'Asia/Tashkent',
              })
            }}
            UZT
          </span>
        </div>
        <div class="metrics grid grid-cols-3 sm:grid-cols-5 gap-2">
          <div
            v-for="[key, value] in metrics"
            :key="key"
            class="rounded-xl bg-muted/60 p-2 sm:p-3 last:bg-primary/10 last:text-primary"
          >
            <div class="text-xs">{{ t('inspection.' + key) }}</div>
            <b class="text-base sm:text-xl">{{ fmt(value) }}</b>
          </div>
        </div>
        <template v-if="!preview">
          <section>
            <h3>
              {{ t('inspection.sheets') }}
              <span v-if="data.sheets">· {{ data.sheets.length }}</span>
            </h3>
            <p v-if="!data.sheets" class="text-muted-foreground text-sm">{{ t('inspection.pending') }}</p>
            <div v-else class="grid sm:grid-cols-2 gap-2">
              <button
                v-for="s in sheets"
                :disabled="!s.canFilter"
                :key="s.no"
                class="rounded-xl border text-left p-2.5 enabled:hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/5"
                :aria-pressed="filter === '#' + s.no"
                @click="choose('#' + s.no)"
              >
                <span class="flex flex-wrap gap-x-2 justify-between items-center">
                  <strong class="text-sm text-primary">#{{ s.no }} · {{ s.name }}</strong>
                  <small class="text-muted-foreground">{{ t('inspection.available') }} · {{ fmt(s.available) }}</small>
                </span>
                <span class="block text-xs text-muted-foreground mt-1 leading-5">
                  {{ s.groups.map((g) => g.g + (g.lv ? ' (' + gradeLabel(g.lv) + ')' : '')).join(' · ') }}
                </span>
              </button>
            </div>
          </section>
          <section>
            <h3>{{ t('inspection.groups') }} · {{ data.groups.length }}</h3>
            <div class="flex flex-wrap gap-1">
              <button
                v-for="g in data.groups"
                :key="g"
                class="rounded-lg px-3 min-h-9 text-sm bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                :aria-pressed="filter === '@' + g"
                @click="choose('@' + g)"
              >
                {{ g }}
              </button>
            </div>
          </section>
        </template>
        <div class="flex flex-wrap gap-2">
          <label class="relative grow min-w-0">
            <Search class="size-4 absolute top-3.5 left-3 text-muted-foreground" />
            <input
              v-model="query"
              type="search"
              :aria-label="t('inspection.search')"
              :placeholder="t('inspection.search')"
              class="pl-9 pr-2 border rounded-xl h-11 w-full bg-background text-sm"
            />
          </label>
          <select
            v-if="!preview"
            v-model="filter"
            class="border rounded-xl bg-background px-2 text-sm h-11 max-w-full"
            :aria-label="t('inspection.source')"
          >
            <option value="">{{ t('inspection.all') }}</option>
            <option v-for="k in ['auto', 'manual', 'overlap', 'available']" :key="k" :value="k">
              {{ t('inspection.' + k) }}
            </option>
            <option v-for="s in sheets" :disabled="!s.canFilter" :key="s.no" :value="'#' + s.no">
              #{{ s.no }} · {{ s.name }}
            </option>
            <option v-for="g in data.groups" :key="g" :value="'@' + g">{{ g }}</option>
          </select>
        </div>
        <div :key="String(preview) + filter + query" class="rounded-xl border overflow-hidden">
          <div class="stock-head line bg-muted text-xs font-medium">
            <span>{{ t('share.model') }}</span>
            <span>{{ t('inspection.first') }}</span>
            <span>{{ t('inspection.second') }}</span>
            <span>{{ t('inspection.reserved') }}</span>
            <span>{{ t('inspection.boxes') }}</span>
          </div>
          <p v-if="!list.length" class="p-5 text-center text-muted-foreground">{{ t('inspection.empty') }}</p>
          <details v-for="r in list" :key="r.model" class="border-t">
            <summary class="line hover:bg-muted/50 cursor-pointer py-2">
              <span>
                <b>{{ r.model }}</b>
                <small v-if="!preview" class="block text-muted-foreground">
                  {{
                    [
                      r.auto ? t('inspection.auto') : '',
                      r.manual ? t('inspection.manual') : '',
                      !r.auto && !r.manual ? t('inspection.reserved') : '',
                    ]
                      .filter(Boolean)
                      .join(' + ')
                  }}
                  · L{{ r.levels === 3 ? '1 / L2' : r.levels }}
                </small>
              </span>
              <span>{{ fmt(r.first) }}</span>
              <span>{{ fmt(r.second) }}</span>
              <span>{{ fmt(r.reserved) }}</span>
              <b class="text-primary">{{ fmt(r.total) }}</b>
            </summary>
            <div class="p-3 bg-muted/40 text-xs space-y-2">
              <template v-if="!preview">
                <p>{{ t('inspection.group') }} · {{ r.stock_group || '—' }}</p>
                <p v-for="s in r.sheets" :key="s.no">
                  #{{ s.no }} · {{ s.name }} · L{{ s.models[r.model] === 3 ? '1 / L2' : s.models[r.model] }}
                </p>
              </template>
              <div
                v-for="[code, lv, a, b] in r.colors"
                :key="lv + ':' + code"
                class="flex gap-2 flex-wrap justify-between"
              >
                <strong>{{ shadeLabel(code, t) }} · L{{ lv }}</strong>
                <span>{{ t('inspection.reserved') }} {{ fmt(b) }} · {{ t('inspection.boxes') }} {{ fmt(a + b) }}</span>
              </div>
            </div>
          </details>
        </div>
      </template>
    </div>
    <template #footer>
      <div v-if="data?.allowed" class="flex items-center gap-3 text-sm tabular-nums">
        <span class="mr-auto">{{ t('share.model') }} · {{ fmt(matches.length) }}</span>
        <button class="nav" :aria-label="t('inspection.prev')" :disabled="!page" @click="changePage($event, -1)">
          <ChevronLeft class="size-4" />
        </button>
        {{ page + 1 }} / {{ pages }}
        <button
          class="nav"
          :aria-label="t('inspection.next')"
          :disabled="page + 1 >= pages"
          @click="changePage($event, 1)"
        >
          <ChevronRight class="size-4" />
        </button>
      </div>
    </template>
  </Dialog>
</template>
<style scoped>
:global(.dialog-content.inspection-shell) {
  background: hsl(var(--card));
  backdrop-filter: none;
}

.inspection {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
h3 {
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 6px;
}
.line {
  display: grid;
  grid-template-columns: 2fr repeat(4, minmax(0, 1fr));
  gap: 4px;
  align-items: center;
  text-align: right;
  padding: 10px 12px;
  font-size: 13px;
}
.line > :first-child {
  text-align: left;
  min-width: 0;
}
.line > :first-child:before {
  content: '›';
  margin-right: 6px;
}
details[open] summary > :first-child:before {
  content: '⌄';
}
.stock-head > :first-child:before {
  content: none;
}
summary::-webkit-details-marker {
  display: none;
}
.nav {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border: 1px solid hsl(var(--border));
  border-radius: 10px;
}
.nav:disabled {
  opacity: 0.4;
}
@media (max-width: 639px) {
  .line {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    padding: 9px 8px;
    text-align: center;
    font-size: 12px;
  }
  .line > :first-child {
    grid-column: 1/-1;
    display: flex;
    align-items: center;
    font-size: 14px;
    flex-wrap: wrap;
  }
  .stock-head > :first-child {
    display: none;
  }
  .line small {
    margin-left: auto;
    font-size: 11px;
  }
  .metrics > :last-child {
    grid-column: span 2;
  }
}
</style>
