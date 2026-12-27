<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import PagePullPanel from '@/components/ui/PagePullPanel.vue'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { computed, ref, onMounted, watch } from 'vue'
import { ArrowLeft, RefreshCw, Eye, EyeOff } from 'lucide-vue-next'
import { useReviewLabels } from '@/lib/reviewLabels'
import { readPeriod } from '@/lib/reviewPeriod'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { ledgerQuery, type Result, type Query } from '@/lib/financeHistory'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
const props = defineProps<{
  account: { id: number; currency: string; name: string; level: number }
  inbox: boolean
  doc: string
}>()
defineEmits<{ back: []; details: [] }>()
const l = useReviewLabels(),
  { locale, t } = useI18n(),
  { appUser } = useAuth()
const staff = computed(() => appUser.value?.role === 'admin')
type Book = {
  opening: number
  sales: number
  received: number
  adjustment: number
  closing: number
  asOf: string
  from: string
  version: string
  id: string
  balanced: boolean
  currency: string
}
type EventRow = {
  id: string
  previous: string | null
  kind: 'question' | 'reply' | 'resolved' | 'reopen' | 'confirm'
  staff: boolean
  message: string
  created_at: string
  snapshot?: Book
}
type Review = {
  dual: boolean
  parent: boolean
  more: boolean
  history: EventRow[]
  data?: {
    formal?: Book
    publicBook?: Book
    privateBook?: Book
    proofs?: { ref: string; receipt: string; day: string; amount: number }[]
  }
}
const extra = ref<Review>(),
  result = ref<Result>(),
  busy = ref(false),
  error = ref(false),
  hidden = ref(false)
const tabs = computed(
  () =>
    [
      'overview',
      ...(extra.value?.data?.formal ? ['formal' as const] : []),
      ...(extra.value?.data?.proofs ? ['proofs' as const] : []),
      ...(extra.value?.dual && (extra.value.data?.publicBook || extra.value.data?.privateBook)
        ? ['dual' as const]
        : []),
      'cases',
    ] as const,
)
const tab = ref<(typeof tabs.value)[number]>(props.inbox ? 'cases' : 'overview')
const s = computed(() => result.value?.summary),
  data = computed(() => extra.value?.data)
const fields = ['opening', 'sales', 'received', 'adjustment', 'closing'] as const
const message = ref(''),
  previous = ref(''),
  op = ref<'question' | 'reply' | 'resolved' | 'reopen'>('question'),
  agree = ref(false)
const start = ref(''),
  end = ref(''),
  search = ref(props.doc),
  period = ref<Awaited<ReturnType<typeof readPeriod>>>(),
  pending = ref(false),
  bad = ref(false)
function money(n?: number | null) {
  return hidden.value ? '••••' : n == null ? '—' : n.toLocaleString(locale.value, { maximumFractionDigits: 2 })
}
const read = (query: Query) => invokeCustomerService<Result>({ action: 'statement', ...query })
async function load(action = 'read') {
  if (busy.value) return
  busy.value = true
  error.value = false
  agree.value = false
  const f = data.value?.formal
  const q = ledgerQuery(props.account.id)
  if (action === 'read') {
    result.value = undefined
    extra.value = undefined
    period.value = undefined
  }
  await Promise.all([
    read(q)
      .then((r) => {
        if (r.rows.some((row) => row.customer !== props.account.id || row.currency !== props.account.currency))
          throw Error()
        result.value = r
      })
      .catch(() => {
        result.value = undefined
      }),
    invokeCustomerService<Review>({
      action: 'statement',
      ...q,
      review: {
        op: action,
        message: message.value,
        previous: previous.value,
        id: f?.id,
        version: f?.version,
        snapshot: JSON.stringify(f),
      },
    })
      .then((r) => {
        if (!Array.isArray(r.history)) throw Error()
        extra.value = r
        if (!tabs.value.includes(tab.value)) tab.value = 'overview'
        if (action !== 'read') {
          message.value = ''
          previous.value = ''
          op.value = 'question'
        }
      })
      .catch(() => {
        error.value = true
        extra.value = undefined
        if (tab.value !== 'cases') tab.value = 'overview'
      }),
  ])
  busy.value = false
}
watch([start, end, search], () => {
  period.value = undefined
  bad.value = false
})
async function preview() {
  pending.value = true
  bad.value = false
  period.value = undefined
  try {
    period.value = await readPeriod(
      { ...ledgerQuery(props.account.id), start: start.value, end: end.value, search: search.value.trim() },
      props.account.currency,
      read,
    )
  } catch {
    bad.value = true
  } finally {
    pending.value = false
  }
}
const changed = computed(() => {
  const a = data.value?.privateBook,
    b = data.value?.publicBook
  if (!a || !b || diff.value == null) return []
  return fields
    .filter((k) => k !== 'closing' && a[k] !== b[k])
    .map((k) => ({ key: k, value: (Math.round(a[k] * 100) - Math.round(b[k] * 100)) / 100 }))
})
const diff = computed(() => {
  const a = data.value?.privateBook,
    b = data.value?.publicBook
  if (!a || !b || a.asOf !== b.asOf || a.from !== b.from) return null
  return (Math.round(a.closing * 100) - Math.round(b.closing * 100)) / 100
})
const confirmed = computed(() =>
  extra.value?.history.some(
    (e) =>
      e.kind === 'confirm' &&
      e.snapshot?.id === data.value?.formal?.id &&
      e.snapshot?.version === data.value?.formal?.version,
  ),
)
function cancelReply() {
  op.value = 'question'
  previous.value = ''
}
function respond(e: EventRow, v: typeof op.value) {
  previous.value = e.id
  op.value = v
  document.getElementById('review-message')?.focus()
}
onMounted(() => load())

const review = ref<HTMLElement>()
const pullEnabled = onPageRefresh(
  async () => {
    await load()
    return !!result.value && !error.value
  },
  { busy: () => busy.value || pending.value, when: () => !message.value && !agree.value && !previous.value },
)
</script>
<template>
  <section
    ref="review"
    class="review min-h-0 md:flex-1 md:overflow-y-auto pb-16 md:pb-6 text-sm tabular-nums [overflow-wrap:anywhere]"
  >
    <header class="flex items-center gap-2 py-2">
      <button :aria-label="l('back')" @click="$emit('back')"><ArrowLeft /></button>
      <div class="flex-1">
        <h2 class="font-semibold text-base">{{ account.name }}</h2>
        <p class="text-xs text-muted-foreground">
          {{ t('funds.level' + account.level) }} · #{{ account.id }} · {{ account.currency }}
        </p>
      </div>
      <button :aria-label="l('overview')" :aria-pressed="hidden" @click="hidden = !hidden">
        <EyeOff v-if="hidden" />
        <Eye v-else />
      </button>
      <button v-if="!pullEnabled" :disabled="busy || pending" :aria-label="l('refresh')" @click="load()">
        <RefreshCw />
      </button>
    </header>
    <nav class="flex overflow-x-auto rounded-xl bg-card p-1 border">
      <button v-for="v in tabs" :key="v" class="shrink-0" :aria-pressed="tab === v" @click="tab = v">{{ l(v) }}</button>
    </nav>
    <PagePullPanel :target="review" :key="tab" />
    <div v-loading-surface v-if="busy" class="mt-3 h-52 rounded-xl bg-muted loading-placeholder" aria-busy="true" />
    <template v-else>
      <div v-if="tab === 'overview'" class="grid gap-3 mt-3 lg:grid-cols-[2fr_3fr] items-start">
        <article v-if="s">
          <p>{{ l('overview') }} · {{ s.asOf }}</p>
          <h2 class="text-2xl font-bold my-3" :class="s.balance < 0 ? 'text-destructive' : 'text-primary'">
            {{ money(s.balance) }} {{ account.currency }}
          </h2>
          <div v-for="k in ['opening', 'sales', 'received'] as const" :key="k" class="line">
            <span>{{ l(k) }} {{ k === 'opening' ? s.cutoff : '' }}</span>
            <b>{{ money(s[k]) }}</b>
          </div>
          <p v-if="result?.rows.some((r) => r.matched === false)" class="text-destructive">{{ l('review') }}</p>
          <p class="my-3 text-xs text-muted-foreground">{{ l('hint') }}</p>
          <button class="main" @click="$emit('details')">{{ t('funds.details') }} ↗</button>
        </article>
        <article v-else>{{ l('error') }}</article>
        <article>
          <h3>{{ l('preview') }}</h3>
          <form class="grid sm:grid-cols-2 gap-2 my-3" @submit.prevent="preview">
            <input v-model="start" :disabled="pending" type="date" required :aria-label="l('opening')" />
            <input v-model="end" :disabled="pending" type="date" :min="start" required :aria-label="l('closing')" />
            <input v-model="search" :disabled="pending" :placeholder="l('doc')" maxlength="80" />
            <button class="main" :disabled="pending">{{ l('search') }}</button>
          </form>
          <div v-loading-surface v-if="pending" class="h-12 bg-muted loading-placeholder" />
          <p v-if="bad" role="alert">{{ l('error') }}</p>
          <div v-if="period" class="grid grid-cols-3 gap-2 rounded-lg bg-muted p-3">
            <div v-for="k in ['sales', 'received', 'net'] as const" :key="k">
              {{ l(k) }}
              <br />
              <b>{{ money(period[k]) }}</b>
            </div>
          </div>
          <div v-for="r in result?.rows.slice(0, 6)" :key="r.kind + r.doc + r.day" class="line">
            <span>
              {{ r.day }} · {{ r.doc }}
              <small class="block text-muted-foreground">{{ l(r.kind as 'sale') }} {{ r.origin }}</small>
            </span>
            <b>{{ money(r.amount) }}</b>
          </div>
        </article>
      </div>
      <template v-else>
        <p v-if="error" class="mt-4 text-destructive">{{ l('error') }}</p>
        <template v-if="tab === 'dual' || tab === 'formal'">
          <article v-if="tab === 'dual'" class="mt-3 md:hidden">
            <div class="grid grid-cols-2 gap-2">
              <section v-for="key in ['publicBook', 'privateBook'] as const" :key="key">
                <h3>{{ l(key) }}</h3>
                <template v-if="data?.[key]">
                  <p class="text-xs text-muted-foreground my-1">{{ data[key].id }} / {{ data[key].version }}</p>
                  <p class="text-xs">{{ data[key].from }} → {{ data[key].asOf }}</p>
                  <p v-if="!data[key].balanced" class="text-destructive">{{ l('review') }}</p>
                </template>
                <p v-else>{{ l('missing') }}</p>
              </section>
            </div>
            <div v-for="field in fields" :key="field" class="border-t mt-2 pt-1">
              <p class="text-xs text-muted-foreground">{{ l(field) }}</p>
              <div
                class="grid grid-cols-2 gap-2 font-semibold"
                :class="changed.some((c) => c.key === field) && 'text-primary'"
              >
                <span>{{ money(data?.publicBook?.[field]) }}</span>
                <span>{{ money(data?.privateBook?.[field]) }}</span>
              </div>
            </div>
          </article>
          <div class="mt-3 gap-3" :class="tab === 'dual' ? 'hidden md:grid md:grid-cols-2' : 'max-w-2xl mx-auto'">
            <article
              v-for="k in tab === 'dual' ? (['publicBook', 'privateBook'] as const) : (['formal'] as const)"
              :key="k"
            >
              <h3>{{ l(k) }}</h3>
              <template v-if="data?.[k]">
                <p class="text-muted-foreground my-2">
                  {{ data[k].from }} → {{ data[k].asOf }} · {{ data[k].id }} / {{ data[k].version }}
                </p>
                <div v-for="field in fields" :key="field" class="line">
                  {{ l(field) }}
                  <b>{{ money(data[k][field]) }}</b>
                </div>
                <p v-if="!data[k].balanced" class="text-destructive">{{ l('review') }}</p>
                <template v-else-if="k === 'formal' && extra?.parent">
                  <p
                    v-if="!confirmed && extra.history.some((e) => e.snapshot?.id === data?.formal?.id)"
                    class="text-destructive"
                  >
                    {{ l('review') }}
                  </p>
                  <p v-if="confirmed">{{ l('confirmed') }}</p>
                  <div v-else-if="!hidden" class="flex items-center gap-3 mt-3">
                    <label>
                      <input v-model="agree" type="checkbox" />
                      {{ l('confirm') }}
                    </label>
                    <button class="main" :disabled="!agree" @click="load('confirm')">{{ l('send') }}</button>
                  </div>
                </template>
              </template>
              <p v-else>{{ l('missing') }}</p>
            </article>
          </div>
          <article v-if="tab === 'dual'" class="mt-3">
            <h3>{{ l('delta') }} · {{ account.currency }}</h3>
            <div v-for="item in changed" :key="item.key" class="line">
              <span>{{ l(item.key) }}</span>
              <b>{{ money(item.value) }}</b>
            </div>
            <div class="line text-primary">
              {{ l('closing') }}
              <b>{{ diff == null ? l('review') : money(diff) }}</b>
            </div>
          </article>
        </template>
        <article v-if="tab === 'proofs'" class="mt-3">
          <h3>{{ l('proofs') }} · Ledger</h3>
          <p>{{ l('hint') }}</p>
          <p v-if="!data?.proofs?.length">{{ data?.proofs ? l('empty') : l('missing') }}</p>
          <div v-for="p in data?.proofs" :key="p.ref + p.receipt" class="line">
            <span>
              {{ p.day }} · {{ p.ref }}
              <br />
              {{ l('receipt') }} {{ p.receipt }}
            </span>
            <b>{{ money(p.amount) }}</b>
          </div>
        </article>
        <article v-if="tab === 'cases' && extra" class="mt-3 max-w-3xl mx-auto">
          <form @submit.prevent="load(op)">
            <h3>{{ l(op) }} {{ previous.slice(0, 8) }}</h3>
            <textarea
              id="review-message"
              v-model="message"
              class="my-2"
              required
              maxlength="600"
              :placeholder="l('message')"
            />
            <button type="submit" class="main" :disabled="!message.trim()">{{ l('send') }}</button>
            <button v-if="previous" type="button" @click="cancelReply">
              {{ l('back') }}
            </button>
          </form>
          <p v-if="!extra.history.length" class="mt-3 text-muted-foreground">{{ l('empty') }}</p>
          <p v-if="extra.more">{{ l('more') }}</p>
          <div v-for="e in extra.history" :key="e.id" class="border-t mt-3 pt-3">
            <p class="text-xs text-muted-foreground">
              {{ l(e.staff ? 'staff' : 'customer') }} · {{ new Date(e.created_at).toLocaleString(locale) }} · #{{
                e.id.slice(0, 8)
              }}
              {{ e.previous ? '← ' + e.previous.slice(0, 8) : '' }}
            </p>
            <b>{{ l(e.kind === 'confirm' ? 'confirmed' : e.kind) }}</b>
            {{ e.message }} {{ e.snapshot?.id }} {{ e.snapshot?.version }}
            <div v-if="e.kind !== 'confirm' && !extra.history.some((v) => v.previous === e.id)">
              <button v-if="e.kind === 'resolved'" @click="respond(e, 'reopen')">{{ l('reopen') }}</button>
              <template v-else>
                <button @click="respond(e, 'reply')">{{ l('reply') }}</button>
                <button v-if="staff" @click="respond(e, 'resolved')">{{ l('resolved') }}</button>
              </template>
            </div>
          </div>
        </article>
      </template>
    </template>
  </section>
</template>
<style scoped>
.review article {
  @apply rounded-xl border bg-card p-4 min-w-0;
}
.review button {
  @apply inline-flex items-center justify-center rounded-lg min-h-11 px-3 font-medium text-primary hover:bg-muted transition-colors disabled:opacity-50;
}
.review svg {
  @apply size-4;
}
.review nav button[aria-pressed='true'],
.review button.main {
  @apply bg-primary text-primary-foreground;
}
.review h3 {
  @apply text-base font-semibold;
}
.line {
  @apply flex justify-between gap-3 items-center border-t mt-2 pt-2;
}
.review input:not([type='checkbox']),
.review textarea {
  @apply w-full min-w-0 rounded-lg border bg-background p-2 text-base sm:text-sm;
}
</style>
