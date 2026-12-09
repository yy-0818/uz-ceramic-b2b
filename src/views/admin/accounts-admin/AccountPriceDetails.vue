<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from '@/lib/i18n'
import type { AccountPricing, AccountPriceAssignment, UsdExchangeRate } from '@/lib/accountPricing'

const { data, accountId, exchangeRate } = defineProps<{
  data: AccountPricing | null
  accountId: string
  exchangeRate: UsdExchangeRate | null
}>()
const { t, locale } = useI18n()
const groupKeys: Record<string, string> = {
  '12亮面': 'glossy12',
  '12哑光': 'matte12',
  '600亮面': 'glossy600',
  '600哑光': 'matte600',
}
const modeKeys: Record<string, string> = { 核对附件: 'modeAttachment', 免核: 'modeExempt', 无价格表: 'modeNoTable' }
const groupLabel = (name: string) =>
  !name ? t('accountPricing.ungrouped') : groupKeys[name] ? t(`accountPricing.${groupKeys[name]}`) : name
const gradeLabel = (value: string) => {
  const grade = /^(\d+)级$/.exec(value)
  return grade ? t('accountPricing.grade', { n: grade[1] }) : value
}
const kind = ref('标准')
const tashkentDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' })
const today = ref(tashkentDate.format(new Date()))
let midnightTimer: ReturnType<typeof setTimeout>
function scheduleDateChange() {
  const now = new Date()
  today.value = tashkentDate.format(now)
  const nextMidnight = Date.parse(`${today.value}T00:00:00+05:00`) + 86_400_000
  midnightTimer = setTimeout(scheduleDateChange, nextMidnight - now.getTime())
}
onMounted(scheduleDateChange)
onBeforeUnmount(() => clearTimeout(midnightTimer))
const customer = computed(() => data?.customers.find((entry) => entry.account_id === accountId))
const active = computed(() => {
  const latest = new Map<string, AccountPriceAssignment>()
  for (const assignment of customer.value?.assignments ?? []) {
    const key = `${assignment.grade}|${assignment.country}`
    const current = latest.get(key)
    if (assignment.valid_from <= today.value && (!current || current.valid_from < assignment.valid_from)) {
      latest.set(key, assignment)
    }
  }
  return [...latest.values()]
})
const groups = computed(() => {
  const result = new Map<string, string[]>()
  for (const { code, grp } of data?.codes ?? []) {
    const name = grp?.trim() || ''
    const codes = result.get(name) ?? []
    codes.push(code)
    result.set(name, codes)
  }
  return [...result].map(([name, codes]) => ({ name, codes }))
})
const tableNames = computed(() => new Map(data?.tables.map(({ id, no }) => [id, no])))
const priceIndex = computed(
  () =>
    new Map(
      data?.prices.map(({ table_id, product, kind, value }) => [`${table_id}|${product}|${kind}`, Number(value)]),
    ),
)
const formatter = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }))
function displayPrice(tableId: number, code: string) {
  if (!exchangeRate) return '—'
  const key = `${tableId}|${code}|`
  let price = priceIndex.value.get(key + kind.value)
  if (kind.value === '现金部分') {
    const total = priceIndex.value.get(key + '原价')
    const invoice = priceIndex.value.get(key + '标准')
    if (total !== undefined && invoice !== undefined) price = Math.round((total - invoice) * 10_000) / 10_000
  }
  return price === undefined ? '—' : formatter.value.format(price * exchangeRate.uzsPerUsd)
}
</script>

<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-center gap-3">
      <select v-model="kind" :aria-label="t('accountPricing.kind')" class="rounded-md border bg-background p-2 text-sm">
        <option value="标准">{{ t('accountPricing.invoice') }}</option>
        <option value="原价">{{ t('accountPricing.total') }}</option>
        <option value="现金部分">{{ t('accountPricing.cash') }}</option>
        <option value="处理">{{ t('accountPricing.processing') }}</option>
        <option value="特价">{{ t('accountPricing.special') }}</option>
      </select>
      <span class="text-sm text-muted-foreground">{{ t('accountPricing.unit') }}</span>
    </div>
    <p v-if="customer?.check_mode && customer.check_mode !== '核价'" class="text-sm text-muted-foreground">
      {{
        t('accountPricing.manual', {
          mode: modeKeys[customer.check_mode]
            ? t(`accountPricing.${modeKeys[customer.check_mode]}`)
            : customer.check_mode,
        })
      }}
    </p>
    <p v-if="!data" role="status" class="text-sm text-muted-foreground">{{ t('accountPricing.priceUnavailable') }}</p>
    <p v-else-if="!active.length" class="text-sm text-muted-foreground">{{ t('accountPricing.noTable') }}</p>
    <p v-else-if="!exchangeRate" role="status" class="text-sm text-muted-foreground">
      {{ t('accountPricing.missingRate') }}
    </p>
    <div
      v-else
      class="overflow-x-auto rounded-lg border"
      tabindex="0"
      role="region"
      :aria-label="t('accountPricing.matrix')"
    >
      <table class="w-full border-separate border-spacing-0 whitespace-nowrap text-sm">
        <caption class="sr-only">{{ t('accountPricing.caption') }}</caption>
        <colgroup><col /></colgroup>
        <colgroup v-for="group in groups" :key="group.name" :span="group.codes.length" />
        <thead>
          <tr class="bg-accent text-accent-foreground">
            <th scope="col" rowspan="2" class="sticky left-0 z-10 border-b border-r bg-accent px-3 py-2 text-left">
              {{ t('accountPricing.table') }}
            </th>
            <th
              v-for="group in groups"
              :key="group.name"
              scope="colgroup"
              :colspan="group.codes.length"
              class="border-b border-r px-3 py-2 text-center last:border-r-0"
            >
              {{ groupLabel(group.name) }}
            </th>
          </tr>
          <tr class="bg-muted/50">
            <template v-for="group in groups" :key="group.name">
              <th
                v-for="(code, index) in group.codes"
                :key="code"
                scope="col"
                class="min-w-20 border-b px-3 py-2 text-right"
                :class="{ 'border-r last:border-r-0': index === group.codes.length - 1 }"
              >
                {{ code }}
              </th>
            </template>
          </tr>
        </thead>
        <tbody>
          <tr v-for="entry in active" :key="entry.id" class="[&:not(:last-child)>*]:border-b">
            <th scope="row" class="sticky left-0 z-10 border-r bg-background px-3 py-2 text-left">
              <span class="font-semibold text-primary">{{ tableNames.get(entry.table_id) ?? '—' }}</span>
              <span class="block text-xs font-normal text-muted-foreground">
                {{ gradeLabel(entry.grade) }} {{ entry.country }}
              </span>
            </th>
            <template v-for="group in groups" :key="group.name">
              <td
                v-for="(code, index) in group.codes"
                :key="code"
                class="px-3 py-2 text-right tabular-nums"
                :class="{ 'border-r last:border-r-0': index === group.codes.length - 1 }"
              >
                {{ displayPrice(entry.table_id, code) }}
              </td>
            </template>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
