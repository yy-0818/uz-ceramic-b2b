<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import { computed, ref, onBeforeUnmount, onMounted } from 'vue'
import { Download, LoaderCircle } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import { useI18n } from '@/lib/i18n'
import { orderMoney } from '@/lib/orderPricing'
import {
  statementFields,
  statementSales,
  statementPayments,
  type PaymentDetails,
  type PaymentPage,
  type Statement,
} from '@/lib/statement'
import { invokeCustomerService } from '@/lib/customerDirectory'
const props = defineProps<{
  customer: number
  statement: Statement
  name: string
  company?: string | null
  taxNumber?: string | null
  doc: string
  end: string
  closing?: number
  currency: string
}>()
const { t } = useI18n()
const h = (key: string) => t('ledgerHistory.' + key)
const money = (n?: number | null) => orderMoney(n, props.currency)
const sales = computed(() => statementSales(props.statement))
const busy = ref(false),
  failed = ref(false)
const payments = ref<PaymentDetails | null>(null)
const loading = ref(true),
  loadError = ref(false)
let active = true
async function loadPayments() {
  loading.value = true
  loadError.value = false
  try {
    payments.value = await statementPayments(
      props.statement,
      props.end,
      props.customer,
      props.currency,
      (page, start, end) => {
        if (!active) throw Error('Closed')
        return invokeCustomerService<PaymentPage>({
          action: 'statement',
          mode: 'receipts',
          customer: props.customer,
          start,
          end,
          page,
        })
      },
    )
  } catch {
    loadError.value = true
  } finally {
    loading.value = false
  }
}
onMounted(loadPayments)
onBeforeUnmount(() => {
  active = false
})
async function download() {
  if (busy.value || loading.value || loadError.value) return
  busy.value = true
  failed.value = false
  try {
    const { statementPdf } = await import('@/lib/statementPdf')
    const file = await statementPdf(
      props.statement,
      { name: props.name, company: props.company, taxNumber: props.taxNumber },
      props.doc,
      props.end,
      props.closing,
      props.currency,
      h,
      payments.value,
    )
    if (!active) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file)
    const owner = (props.company?.trim() || props.name)
      .replace(/[^\p{L}\p{N}._-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
    a.download = ['TilePort', owner, props.doc, props.end].join('-') + '.pdf'
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="text-xs text-muted-foreground">
        <p v-if="statement.from">{{ statement.from }} – {{ end }}</p>
        <p v-if="statement.date">{{ h('reconciled') }} · {{ statement.date }}</p>
      </div>
      <Button :disabled="busy || loading || loadError" class="min-h-11" @click="download">
        <LoaderCircle v-if="busy" class="size-4 animate-spin" />
        <Download v-else class="size-4" />
        {{ h('pdf') }}
      </Button>
    </div>
    <p v-if="failed" role="alert" class="text-destructive">{{ h('pdfError') }}</p>
    <dl class="grid gap-1.5 text-[13px]">
      <div v-for="k in statementFields" :key="k" class="flex flex-wrap justify-between gap-x-2">
        <dt class="text-muted-foreground">{{ h(k) }}</dt>
        <dd class="ml-auto font-medium">{{ money(statement[k]) }}</dd>
      </div>
    </dl>
    <section class="space-y-2 border-t pt-3">
      <div
        class="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-primary/10 p-2 font-semibold text-primary"
      >
        <span>
          {{ h('payList') }}
          <template v-if="payments">({{ payments.rows.length }})</template>
        </span>
        <span v-if="payments" class="ml-auto">{{ money(payments.total) }}</span>
      </div>
      <div v-loading-surface v-if="loading" role="status" class="h-12 rounded-lg bg-muted loading-placeholder">
        <span class="sr-only">{{ t('common.loading') }}</span>
      </div>
      <div v-else-if="loadError" role="alert">
        {{ h('payError') }}
        <Button variant="outline" @click="loadPayments">{{ t('productMedia.retry') }}</Button>
      </div>
      <p v-else-if="!payments" class="text-xs text-muted-foreground">{{ h('payUnknown') }}</p>
      <template v-else>
        <p v-if="payments.mismatch" role="alert" class="text-amber-700">{{ h('payMismatch') }}</p>
        <p v-if="!payments.rows.length" class="text-muted-foreground">{{ h('noPayments') }}</p>
        <div class="divide-y">
          <div
            v-for="r in payments.rows"
            :key="r.doc"
            class="flex flex-wrap items-center justify-between gap-x-2 py-2 text-xs sm:text-sm"
          >
            <div>
              {{ h(r.kind) }} · {{ r.doc }}
              <p class="text-xs text-muted-foreground">{{ r.day }}</p>
            </div>
            <strong class="ml-auto" :class="{ 'text-destructive': r.amount < 0 }">{{ money(r.amount) }}</strong>
          </div>
        </div>
      </template>
    </section>
    <template v-if="sales.rows.length">
      <div
        class="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-primary/10 p-2 font-semibold text-primary"
      >
        <span>{{ h('docTotal') }} ({{ sales.rows.length }})</span>
        <span class="ml-auto">{{ money(sales.total) }}</span>
      </div>
      <p v-if="sales.mismatch" role="alert" class="text-amber-700">{{ h('totalMismatch') }}</p>
      <div class="flex justify-between text-xs text-muted-foreground">
        <span>{{ h('docNo') }}</span>
        <span>{{ h('docAmount') }} · {{ currency }}</span>
      </div>
      <div class="divide-y">
        <div
          v-for="d in sales.rows"
          :key="d.doc"
          class="flex flex-wrap items-center justify-between gap-x-2 py-2 text-xs sm:text-sm"
        >
          <div>
            {{ d.doc }}
            <p class="text-xs text-muted-foreground">{{ d.day }}</p>
          </div>
          <strong class="ml-auto">{{ money(d.value).replace(' ' + currency, '') }}</strong>
        </div>
      </div>
    </template>
    <p v-else class="text-muted-foreground">{{ h('noDocs') }}</p>
  </div>
</template>
