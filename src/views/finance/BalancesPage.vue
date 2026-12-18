<script setup lang="ts">
import PageToolbar from '@/components/ui/PageToolbar.vue'
import Select from '@/components/ui/Select.vue'
import DataLoading from '@/components/ui/DataLoading.vue'

import { computed, ref, watch, onBeforeUnmount, onMounted } from 'vue'
import { RefreshCw, Wallet } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import { useAuth } from '@/composables/useAuth'
import { usePageBack } from '@/composables/usePageBack'
import { useI18n } from '@/lib/i18n'
import { pageRead } from '@/lib/pageCache'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { orderMoney } from '@/lib/orderPricing'

interface Row {
  id: number
  category: string
  name: string
  company: string | null
  level: number
  currency: 'USD' | 'UZS'
  balance: number | null
  as_of: string | null
  last_ship: string | null
  active: boolean
}
const { t, locale } = useI18n()
const { isAdmin, appUser, account: identity } = useAuth()
const back = usePageBack(() => (isAdmin.value ? '/finance' : '/catalog'))
const rows = ref<Row[]>([])
const retrieved = ref('')
const busy = ref(false)
const failed = ref(false)
const search = ref('')
const currency = ref('')
const state = ref('')
const page = ref(1)
const size = 20
let revision = 0
async function load(force = false) {
  if (busy.value || !appUser.value) return
  const ticket = ++revision
  busy.value = true
  try {
    const result = await pageRead(
      ['balances', appUser.value.id, appUser.value.account_id, appUser.value.role].join(':'),
      60000,
      async () => {
        const value = await invokeCustomerService<{ rows: Row[]; retrieved_at: string }>({ action: 'balances' })
        if (!Array.isArray(value.rows)) throw Error('Missing balances')
        return value
      },
      force,
    )
    if (ticket !== revision) return
    rows.value = result.rows
      .slice()
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
    retrieved.value = new Date(result.retrieved_at).toLocaleString(locale.value, {
      timeZone: 'Asia/Tashkent',
      hour12: false,
    })
    failed.value = false
  } catch {
    if (ticket === revision) failed.value = true
  } finally {
    if (ticket === revision) busy.value = false
  }
}
watch(
  () =>
    [
      appUser.value?.id,
      appUser.value?.account_id,
      appUser.value?.role,
      identity.value?.id,
      identity.value?.status,
      identity.value?.parent_id,
      identity.value?.can_view_balance,
    ].join('/'),
  () => {
    revision++
    busy.value = false
    rows.value = []
    retrieved.value = ''
    search.value = currency.value = state.value = ''
    void load()
  },
  { immediate: true, flush: 'sync' },
)
let timer: number
onMounted(() => {
  timer = window.setInterval(() => {
    if (!document.hidden) void load()
  }, 300000)
})
onBeforeUnmount(() => {
  revision++
  window.clearInterval(timer)
})
function companyName(row: Row) {
  return row.level === 2 ? '' : row.company?.trim() || ''
}
function kind(value: number | null) {
  return value === null ? 'missing' : value > 0 ? 'deposit' : value < 0 ? 'debt' : 'zero'
}
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter(
    (r) =>
      (!currency.value || r.currency === currency.value) &&
      (!state.value || kind(r.balance) === state.value) &&
      (!q || [r.category, r.name, companyName(r), String(r.id)].some((s) => s.toLowerCase().includes(q))),
  )
})
const summaries = computed(() =>
  ['UZS', 'USD'].flatMap((code) => {
    const items = filtered.value.filter((r) => r.currency === code)
    if (!items.length) return []
    let deposit = 0,
      debt = 0,
      missing = 0
    for (const r of items) {
      if (r.balance === null) {
        missing++
        continue
      }
      const cents = Math.round(r.balance * 100)
      if (cents > 0) deposit += cents
      else debt += cents
    }
    return [{ code, deposit: deposit / 100, debt: debt / 100, missing, count: items.length }]
  }),
)
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / size)))
watch([search, currency, state], () => {
  page.value = 1
})
watch(pages, (n) => {
  page.value = Math.min(n, page.value)
})
const shown = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const list = ref<HTMLElement>()
const details = ref<HTMLElement>()
watch([page, search, currency, state], () => {
  if (details.value) details.value.scrollTop = 0
})
function turn(step: number) {
  page.value += step
  if (!window.matchMedia('(min-width: 768px)').matches) list.value?.scrollIntoView({ block: 'start' })
}
</script>
<template>
  <section class="space-y-3 min-w-0 tabular-nums md:flex md:flex-col md:flex-1 md:min-h-0">
    <PageToolbar :title="t(isAdmin ? 'funds.all' : 'funds.title')" :back="back">
      <template #meta>
        <p v-if="retrieved" class="text-xs text-muted-foreground leading-4">
          {{ t('funds.updated') }} {{ retrieved }} · UTC+5
        </p>
      </template>
      <Button variant="outline" size="sm" :aria-label="t('common.refresh')" :disabled="busy" @click="load(true)">
        <RefreshCw class="size-4 sm:mr-2" :class="{ 'animate-spin': busy }" />
        <span class="hidden sm:inline">{{ t('common.refresh') }}</span>
      </Button>
    </PageToolbar>
    <p v-if="failed" role="alert" class="text-destructive text-sm">{{ t('funds.failed') }}</p>
    <div ref="list" class="glass scroll-mt-28 funds-panel shrink-0">
      <div class="grid grid-cols-2 gap-2 p-2 sm:grid-cols-[1fr_auto_auto] sm:px-3">
        <Input
          v-model="search"
          type="search"
          :placeholder="t('funds.search')"
          :aria-label="t('funds.search')"
          class="col-span-2 h-10 sm:col-span-1 sm:h-9"
        />
        <Select
          v-model="currency"
          class="h-10 px-2 sm:h-9 sm:px-3"
          :aria-label="t('funds.currencies')"
          :options="['', 'UZS', 'USD'].map((value) => ({ value, label: value || t('funds.currencies') }))"
        />
        <Select
          v-model="state"
          class="h-10 px-2 sm:h-9 sm:px-3"
          :aria-label="t('funds.states')"
          :options="
            ['', 'deposit', 'debt', 'zero', 'missing'].map((value) => ({
              value,
              label: t('funds.' + (value || 'states')),
            }))
          "
        />
      </div>
      <div v-if="summaries.length" class="border-t bg-muted/30">
        <div class="funds-summary grid">
          <article
            v-for="s in summaries"
            :key="s.code"
            class="funds-currency grid min-w-0 items-center gap-x-3 gap-y-1 px-3 py-2"
          >
            <div>
              <h2 class="flex items-center gap-1.5 text-sm font-semibold">
                <Wallet class="size-4 text-primary" />
                {{ s.code }}
              </h2>
              <p class="text-xs text-muted-foreground">{{ t('funds.count', { n: s.count }) }}</p>
            </div>
            <dl class="funds-values grid min-w-0 gap-x-3 gap-y-1">
              <div
                v-for="key in ['deposit', 'debt'] as const"
                :key="key"
                class="flex min-w-0 items-baseline justify-between gap-x-2"
              >
                <dt class="text-xs text-muted-foreground">{{ t('funds.' + key) }}</dt>
                <dd
                  class="text-right text-sm font-semibold [overflow-wrap:anywhere]"
                  :class="s[key] < 0 ? 'text-destructive' : s[key] > 0 ? 'text-primary' : 'text-muted-foreground'"
                >
                  {{ orderMoney(s[key], s.code).replace(' ' + s.code, '') }}
                </dd>
              </div>
            </dl>
            <p v-if="s.missing" class="col-span-full text-xs">{{ t('funds.excluded', { n: s.missing }) }}</p>
          </article>
        </div>
        <p class="px-3 pb-2 text-xs text-muted-foreground">{{ t('funds.note') }}</p>
      </div>
    </div>
    <div class="glass funds-details md:flex md:flex-col md:min-h-32 md:flex-1 md:overflow-hidden">
      <div ref="details" class="px-3 sm:px-4 divide-y md:min-h-0 md:flex-1 md:overflow-y-auto">
        <DataLoading v-if="busy && !rows.length" />
        <p v-else-if="!shown.length" class="py-10 text-center text-muted-foreground">
          {{ busy ? t('common.loading') : failed ? '—' : t('externalCustomers.noResults') }}
        </p>
        <article
          v-for="r in shown"
          :key="r.id"
          class="grid gap-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-4 items-center lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(13rem,0.7fr)]"
        >
          <div class="min-w-0 break-words flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <p class="text-xs text-muted-foreground">
              {{ r.category }} · {{ t('funds.level' + r.level) }} · #{{ r.id }}
              <span v-if="!r.active">· {{ t('admin.accounts.inactive') }}</span>
            </p>
            <h2 class="order-first w-full text-sm font-semibold">{{ r.name }}</h2>
            <p class="text-xs text-muted-foreground">{{ t('funds.ship') }} {{ r.last_ship || '—' }}</p>
          </div>
          <p
            class="min-w-0 text-xs text-muted-foreground [overflow-wrap:anywhere] sm:col-start-1 sm:row-start-2 lg:col-auto lg:row-auto"
          >
            {{ t('funds.company') }}
            <span class="text-foreground lg:block lg:text-sm">{{ companyName(r) || '—' }}</span>
          </p>
          <div
            class="flex flex-wrap items-baseline justify-between gap-x-2 sm:block sm:text-right sm:col-start-2 sm:row-start-1 sm:row-span-2 lg:col-start-3 lg:row-span-1"
          >
            <p
              class="text-sm font-semibold break-words sm:text-base"
              :class="
                r.balance === null || r.balance === 0
                  ? 'text-muted-foreground'
                  : r.balance < 0
                    ? 'text-destructive'
                    : 'text-primary'
              "
            >
              {{ orderMoney(r.balance, r.currency) }}
            </p>
            <p class="text-xs text-muted-foreground">
              {{ t('funds.' + kind(r.balance)) }}
              <span v-if="r.as_of">· {{ t('funds.asOf') }} {{ r.as_of }}</span>
            </p>
          </div>
        </article>
      </div>
      <nav v-if="pages > 1" class="flex shrink-0 flex-wrap justify-center items-center gap-3 text-sm border-t py-2">
        <Button variant="outline" size="sm" :disabled="page === 1" @click="turn(-1)">
          {{ t('externalCustomers.previous') }}
        </Button>
        {{ page }} / {{ pages }}
        <Button variant="outline" size="sm" :disabled="page === pages" @click="turn(1)">
          {{ t('externalCustomers.next') }}
        </Button>
      </nav>
    </div>
  </section>
</template>

<style scoped>
.funds-panel {
  container-type: inline-size;
}
.funds-currency {
  grid-template-columns: minmax(4rem, 24%) minmax(0, 1fr);
}
.funds-currency + .funds-currency {
  border-top-width: 1px;
}
@container (min-width: 31rem) {
  .funds-currency {
    grid-template-columns: minmax(5rem, 20%) minmax(0, 1fr);
  }
  .funds-values {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .funds-values > div {
    display: block;
    text-align: right;
  }
  .funds-values dd {
    font-size: 1rem;
  }
}
@container (min-width: 62rem) {
  .funds-summary {
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
  }
  .funds-currency + .funds-currency {
    border-top-width: 0;
    border-inline-start-width: 1px;
  }
}
</style>
