<script setup lang="ts">
import Select from '@/components/ui/Select.vue'
import DataLoading from '@/components/ui/DataLoading.vue'

import { computed, ref, watch, onBeforeUnmount, onMounted } from 'vue'
import { ArrowLeft, RefreshCw, Wallet } from 'lucide-vue-next'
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
function kind(value: number | null) {
  return value === null ? 'missing' : value > 0 ? 'deposit' : value < 0 ? 'debt' : 'zero'
}
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter(
    (r) =>
      (!currency.value || r.currency === currency.value) &&
      (!state.value || kind(r.balance) === state.value) &&
      (!q || [r.category, r.name, String(r.id)].some((s) => s.toLowerCase().includes(q))),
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
function turn(step: number) {
  page.value += step
  list.value?.scrollIntoView({ block: 'start' })
}
</script>
<template>
  <section class="space-y-5 min-w-0 tabular-nums">
    <header class="flex flex-wrap items-center gap-2">
      <Button size="icon" variant="ghost" :aria-label="t('common.back')" @click="back">
        <ArrowLeft class="size-4" />
      </Button>
      <div class="flex-1 min-w-36">
        <h1 class="text-xl font-semibold">{{ t(isAdmin ? 'funds.all' : 'funds.title') }}</h1>
        <p v-if="retrieved" class="text-xs text-muted-foreground mt-1">
          {{ t('funds.updated') }} {{ retrieved }} · UTC+5
        </p>
      </div>
      <Button variant="outline" size="sm" :disabled="busy" @click="load(true)">
        <RefreshCw class="size-4 mr-2" :class="{ 'animate-spin': busy }" />
        {{ t('common.refresh') }}
      </Button>
    </header>
    <p v-if="failed" role="alert" class="text-destructive text-sm">{{ t('funds.failed') }}</p>
    <div ref="list" class="glass p-3 flex flex-wrap gap-2 scroll-mt-28">
      <Input
        v-model="search"
        type="search"
        :placeholder="t('funds.search')"
        :aria-label="t('funds.search')"
        class="flex-1 basis-60 min-w-0"
      />
      <Select
        v-model="currency"
        class="flex-1 basis-32 lg:flex-none"
        :aria-label="t('funds.currencies')"
        :options="['', 'UZS', 'USD'].map((value) => ({ value, label: value || t('funds.currencies') }))"
      />
      <Select
        v-model="state"
        class="flex-1 basis-32 lg:flex-none"
        :aria-label="t('funds.states')"
        :options="
          ['', 'deposit', 'debt', 'zero', 'missing'].map((value) => ({
            value,
            label: t('funds.' + (value || 'states')),
          }))
        "
      />
    </div>
    <div class="grid gap-4 lg:grid-cols-2">
      <article v-for="s in summaries" :key="s.code" class="glass p-5 min-w-0">
        <div class="flex items-center gap-2 text-sm font-semibold">
          <Wallet class="size-4 text-primary" />
          {{ s.code }}
          <span class="ml-auto text-xs text-muted-foreground">{{ t('funds.count', { n: s.count }) }}</span>
        </div>
        <div class="flex flex-wrap gap-x-7 gap-y-3 mt-4">
          <div v-for="key in ['deposit', 'debt'] as const" :key="key" class="flex-1">
            <p class="text-xs text-muted-foreground">{{ t('funds.' + key) }}</p>
            <p class="mt-1 text-lg font-semibold break-words" :class="s[key] < 0 ? 'text-destructive' : 'text-primary'">
              {{ orderMoney(s[key], s.code) }}
            </p>
          </div>
        </div>
        <p v-if="s.missing" class="text-xs mt-2">{{ t('funds.excluded', { n: s.missing }) }}</p>
      </article>
    </div>
    <p class="text-xs text-muted-foreground">{{ t('funds.note') }}</p>
    <div class="glass px-4 sm:px-6 divide-y">
      <DataLoading v-if="busy && !rows.length" />
      <p v-else-if="!shown.length" class="py-10 text-center text-muted-foreground">
        {{ busy ? t('common.loading') : failed ? '—' : t('externalCustomers.noResults') }}
      </p>
      <article v-for="r in shown" :key="r.id" class="grid gap-2 py-4 md:grid-cols-[minmax(0,1fr)_auto] items-center">
        <div class="min-w-0 break-words">
          <p class="text-xs text-muted-foreground">
            {{ r.category }} · {{ t('funds.level' + r.level) }} · #{{ r.id }}
            <span v-if="!r.active">· {{ t('admin.accounts.inactive') }}</span>
          </p>
          <h2 class="my-1 text-sm font-semibold">{{ r.name }}</h2>
          <p class="text-xs text-muted-foreground">{{ t('funds.ship') }} {{ r.last_ship || '—' }}</p>
        </div>
        <div class="md:text-right">
          <p
            class="font-semibold break-words"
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
    <nav v-if="pages > 1" class="flex flex-wrap justify-center items-center gap-3 text-sm">
      <Button variant="outline" size="sm" :disabled="page === 1" @click="turn(-1)">
        {{ t('externalCustomers.previous') }}
      </Button>
      {{ page }} / {{ pages }}
      <Button variant="outline" size="sm" :disabled="page === pages" @click="turn(1)">
        {{ t('externalCustomers.next') }}
      </Button>
    </nav>
  </section>
</template>
