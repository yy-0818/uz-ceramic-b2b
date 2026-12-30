<script setup lang="ts">
import { onPageRefresh } from '@/composables/usePageRefresh'
import { oc } from '@/lib/orderCenter'
import { buyerText } from '@/lib/buyerText'
import { shadeLabel } from '@/lib/shadeLabel'

import { interactionText as ui } from '@/lib/interactionText'
import { notify, confirmAction } from '@/composables/useFeedback'
import { invalidatePages } from '@/lib/pageCache'

import { orderRpc } from '@/lib/orderRpc'
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Circle,
  Package,
  Receipt,
  ShoppingCart,
} from 'lucide-vue-next'
import { useRouter } from 'vue-router'
import { usePageBack } from '@/composables/usePageBack'
import { useCheckoutPricing } from '@/composables/useCheckoutPricing'
import { useOrderAttachments } from '@/composables/useOrderAttachments'
import { confirmedLines, operationId } from '@/lib/orderIntent'
import { cartRevision, useCart } from '@/composables/useCart'
import { useOrders, resetOrders } from '@/composables/useOrders'
import { useAuth } from '@/composables/useAuth'
import { orderMoney, displayMoney, displayTotal, type PricingQuote } from '@/lib/orderPricing'
import { useI18n } from '@/lib/i18n'
import { fmtQuantity, fmtM2 } from '@/lib/formatters'
import ProductImage from '@/components/product/ProductImage.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CheckoutSummary from './checkout/CheckoutSummary.vue'
import CheckoutAccountPicker from './checkout/CheckoutAccountPicker.vue'
import CheckoutAttachments from './checkout/CheckoutAttachments.vue'
import { useCheckoutAccounts } from './checkout/useCheckoutAccounts'
import { useCheckoutStock } from './checkout/useCheckoutStock'

const { t } = useI18n()
const router = useRouter()
const goBack = usePageBack('/catalog')
const cart = useCart()
const orders = useOrders()
const auth = useAuth()
const attachments = useOrderAttachments()
const {
  isTestOrder,
  isOnBehalf,
  parents,
  parentsLoaded,
  pickedParentId,
  subs,
  subsLoaded,
  subId,
  parentAccountId,
  selectedParent,
  selectedSub,
} = useCheckoutAccounts(auth)
const { productImageMap, checkingStock, stockCheckFailed, stockIssues, checkStock, acceptStock } = useCheckoutStock(
  cart,
  isTestOrder,
)
const stockNotice = ref<HTMLElement | null>(null)
const simulated = ref(false)
function locateField(id: string) {
  const field = document.getElementById(id)
  field?.focus({ preventScroll: true })
  field?.scrollIntoView({ block: 'center' })
}
const truckNo = ref('')
const remark = ref('')
const submitting = ref(false)
const verifying = ref(false)
const submitStatus = computed(() =>
  checkingStock.value ? t('orderingUi.checking') : verifying.value ? ui('verify') : t('customer.checkout.submitting'),
)
const errorPanel = ref<HTMLElement>()

const errMsg = ref<string | null>(null)
const existingOrder = ref<{ id: string; number: string }>()

const totalBoxes = computed(() => cart.totalBoxes())
const country = ref('')
const sitePrice = ref(false)
watch(
  subId,
  () => {
    country.value = ''
    sitePrice.value = false
  },
  { flush: 'sync' },
)
const priceInput = computed(() =>
  !isTestOrder.value && parentAccountId.value && subId.value && cart.items.value.length
    ? {
        accountId: parentAccountId.value,
        subAccountId: subId.value,
        country: country.value,
        sitePrice: sitePrice.value,
        items: cart.items.value.map((i) => ({
          product_id: i.product_id,
          boxes: i.boxes,
          stock_level: i.stock_level ?? 1,
          color_code: i.color_code || null,
        })),
      }
    : null,
)
const pricing = useCheckoutPricing(priceInput)
const priorQuote = ref<PricingQuote | null>(null)
watch(
  priceInput,
  () => {
    priorQuote.value = null
    existingOrder.value = undefined
  },
  { flush: 'sync' },
)
const salesRate = computed(() => pricing.quote.value?.items[0]?.price_snapshot?.sales_rate)
const publicAccount = computed(() => selectedSub.value?.account_type === '1_public' && !isTestOrder.value)
const missingRate = computed(
  () => pricing.rateFailed.value || (publicAccount.value && !!pricing.quote.value && !salesRate.value),
)
const priceTotal = computed(() => displayTotal(pricing.quote.value?.items, salesRate.value))
const totalM2 = computed(
  () => pricing.quote.value?.items.reduce((sum, i) => sum + Number(i.m2_per_box) * i.boxes, 0) ?? cart.totalM2(),
)
const itemsCount = cart.count
const lines = computed(() =>
  cart.items.value.map((item, index) => {
    const key = cart.keyOf(item)
    const quote = pricing.quote.value?.items[index]
    return {
      item,
      key,
      quote,
      before: priorQuote.value?.items[index],
      areaPerBox: Number(quote?.m2_per_box ?? item.conversion_rate),
      available: stockIssues.value.get(key),
    }
  }),
)
const canSubmit = computed(
  () =>
    itemsCount.value > 0 &&
    !!parentAccountId.value &&
    !!subId.value &&
    (isTestOrder.value || !!pricing.quote.value || pricing.error.value) &&
    !checkingStock.value &&
    stockIssues.value.size === 0,
)

let active = true
onBeforeUnmount(() => {
  active = false
})
const pendingKey = (buyer: string, revision: string) => 'checkout:pending:' + buyer + ':' + revision
async function lookup(operation: string) {
  const { data, error } = await orderRpc.rpc('order_request_result', { p_operation: operation })
  if (error) throw error
  if (data) invalidatePages('orders', 'inventory', 'balances')
  return data
}
onMounted(async () => {
  const buyer = auth.authUser.value?.id
  const revision = cartRevision()
  if (!buyer || isTestOrder.value) return
  const key = pendingKey(buyer, revision)
  try {
    const operation = localStorage.getItem(key)
    if (!operation) return
    submitting.value = true
    verifying.value = true
    const id = await lookup(operation)
    if (!active || buyer !== auth.authUser.value?.id || revision !== cartRevision()) return
    if (id) {
      localStorage.removeItem(key)
      if (revision && cartRevision() === revision) cart.clear()
      await router.replace('/orders/' + id)
    } else errMsg.value = String(t('pricing.verify'))
  } catch {
    errMsg.value = String(t('pricing.verify'))
  } finally {
    verifying.value = false
    submitting.value = false
  }
})

const unfinished = ref<{ id: string; account: string; buyer: string } | null>(null)
const finishUpload = async (onlyId?: string) => {
  const pending = unfinished.value
  if (!pending || pending.buyer !== auth.authUser.value?.id) return
  submitting.value = true
  errMsg.value = null
  try {
    await attachments.uploadAll(pending.id, pending.account, pending.buyer, onlyId)
    attachments.reset()
    if (!active || pending.buyer !== auth.authUser.value?.id) return
    await router.replace('/orders/' + pending.id + '/pay')
  } catch {
    errMsg.value = String(t('pricing.attachmentRetry'))
  } finally {
    submitting.value = false
  }
}

const onSubmit = async () => {
  if (
    pricing.scopeDenied.value ||
    unfinished.value ||
    itemsCount.value === 0 ||
    submitting.value ||
    checkingStock.value ||
    stockIssues.value.size > 0
  )
    return
  if (!parentAccountId.value) {
    errMsg.value = String(t('pricing.changed'))
    return
  }
  if (!subId.value) {
    errMsg.value = String(t('pricing.changed'))
    return
  }
  const buyer = auth.authUser.value?.id
  const account = parentAccountId.value
  const sub = subId.value
  const region = country.value.trim()
  const site = sitePrice.value
  const plate = truckNo.value.trim().toUpperCase()
  if (!isTestOrder.value && (!/[\p{L}\p{N}]/u.test(plate) || plate.length > 32)) {
    errMsg.value = t('workspace.requiredPlate')
    document.getElementById('truck-no')?.focus()
    return
  }
  const note = remark.value.trim() || null
  const revision = cartRevision()
  const simulatedOrder = isTestOrder.value
  const shown = pricing.quote.value
  const expected = shown ? confirmedLines(shown) : pricing.error.value ? [] : null
  const lines = cart.items.value.map((item) => ({ ...item }))
  if (!revision && !simulatedOrder) {
    errMsg.value = String(t('pricing.verify'))
    return
  }
  if (!simulatedOrder && (!buyer || !expected)) {
    errMsg.value = String(t('pricing.failed'))
    return
  }
  const unchanged = () =>
    active &&
    revision === cartRevision() &&
    buyer === auth.authUser.value?.id &&
    account === parentAccountId.value &&
    sub === subId.value &&
    region === country.value.trim() &&
    site === sitePrice.value &&
    simulatedOrder === isTestOrder.value &&
    plate === truckNo.value.trim().toUpperCase() &&
    note === (remark.value.trim() || null)
  submitting.value = true
  errMsg.value = null
  existingOrder.value = undefined
  try {
    if (!(await checkStock())) {
      await nextTick()
      stockNotice.value?.scrollIntoView({ block: 'center' })
      return
    }
    if (!unchanged()) throw Error('CHECKOUT_CHANGED')
    if (simulatedOrder) {
      simulated.value = true
      cart.clear()
      attachments.reset()
      return
    }
    if (!buyer || !expected) return
    const id = await operationId(revision, buyer, [
      account,
      sub,
      region,
      site,
      plate,
      note,
      lines.map((i) => [i.product_id, i.stock_level, i.color_code, i.boxes]),
    ])
    if (!unchanged()) throw Error('CHECKOUT_CHANGED')
    const key = pendingKey(buyer, revision)
    const prior = localStorage.getItem(key)
    if (prior && prior !== id) {
      verifying.value = true
      const result = await lookup(prior)
      verifying.value = false
      if (!unchanged()) return
      if (result) {
        localStorage.removeItem(key)
        cart.clear()
        await router.replace('/orders/' + result)
        return
      }
    }
    localStorage.setItem(key, id)
    const submit = (duplicateOf?: string) =>
      orders.submit(account, lines, note, sub, region, {
        operationId: id,
        expected,
        sitePrice: site,
        truckNo: plate,
        duplicateOf,
      })
    const order = await submit()
      .catch(async (error: unknown) => {
        const match = error instanceof Error && /^DUPLICATE_ORDER:([0-9a-f-]{36}):(.+)$/.exec(error.message)
        if (!match) throw error
        const proceed = await confirmAction({
          title: t('members.duplicate'),
          description: t('members.repeat', { number: match[2] }),
        })
        const current = unchanged()
        if (current && proceed) return submit(match[1])
        if (localStorage.getItem(key) === id) localStorage.removeItem(key)
        if (current) existingOrder.value = { id: match[1], number: match[2] }
        else if (active && buyer === auth.authUser.value?.id) errMsg.value = t('pricing.changed')
        return null
      })
      .catch(async (error) => {
        if (
          error instanceof Error &&
          [
            'STOCK_SCOPE_DENIED',
            'QUOTE_CHANGED',
            'STOCK_SHORTAGE',
            'STOCK_UNKNOWN',
            'SHIPPING_SCOPE_REQUIRED',
          ].includes(error.message)
        ) {
          localStorage.removeItem(key)
          throw error
        }
        verifying.value = true
        const result = await lookup(id)
        if (!result) throw error
        return { id: result }
      })
    if (!order || !active || buyer !== auth.authUser.value?.id) return
    localStorage.removeItem(key)
    unfinished.value = { id: order.id, account, buyer }
    notify.success(ui('created'))
    if (revision === cartRevision()) cart.clear()
    resetOrders()
    await finishUpload()
  } catch (e: unknown) {
    if (e instanceof Error && e.message === 'STOCK_SCOPE_DENIED') {
      if (unchanged()) await pricing.refresh()
    } else if (
      e instanceof Error &&
      ['STOCK_SHORTAGE', 'STOCK_UNKNOWN', 'SHIPPING_SCOPE_REQUIRED'].includes(e.message)
    ) {
      errMsg.value = t(
        e.message === 'STOCK_UNKNOWN'
          ? 'warehouse.unknown'
          : e.message === 'SHIPPING_SCOPE_REQUIRED'
            ? 'warehouse.scope'
            : 'warehouse.shortage',
      )
      await checkStock()
    } else if (e instanceof Error && ['QUOTE_CHANGED', 'CHECKOUT_CHANGED'].includes(e.message)) {
      if (e.message === 'QUOTE_CHANGED' && unchanged()) priorQuote.value = shown
      errMsg.value = String(t('pricing.changed'))
      await pricing.refresh()
    } else {
      errMsg.value = String(t('pricing.verify'))
    }
  } finally {
    submitting.value = false
    verifying.value = false
    await nextTick()
    if (active && errMsg.value && !unfinished.value)
      (stockNotice.value || errorPanel.value)?.scrollIntoView({ block: 'center' })
  }
}

const pullEnabled = onPageRefresh(
  async () => {
    // An insufficient stock warning is still a successful stock read.
    await Promise.all([checkStock(), priceInput.value && pricing.refresh()])
    return !stockCheckFailed.value && (!priceInput.value || !!pricing.quote.value)
  },
  {
    when: () => itemsCount.value > 0 && !unfinished.value && !simulated.value,
    busy: () => submitting.value || checkingStock.value || pricing.loading.value,
  },
)
</script>
<template>
  <Card v-if="unfinished" class="p-4 space-y-3">
    <div role="status" class="break-words">
      <div class="flex items-center gap-2 text-primary font-semibold">
        <CheckCircle2 class="size-5" />
        {{ ui('created') }}
      </div>
      <p>{{ errMsg || (attachments.items.value.length ? ui('files') : '') }}</p>
    </div>
    <div v-for="file in attachments.items.value" :key="file.id" class="flex flex-wrap items-center gap-2">
      <span class="break-all">{{ file.file.name }}</span>
      <span>{{ file.linked ? '✓' : file.error ? '×' : (file.progress ?? 0) + '%' }}</span>
      <Button v-if="file.error && !submitting" variant="outline" @click="finishUpload(file.id)">
        {{ t('warehouse.retryUpload') }}
      </Button>
    </div>
    <Button v-if="!submitting && attachments.items.value.length > 1" @click="finishUpload()">
      {{ t('warehouse.retryUpload') }}
    </Button>
    <Button variant="outline" @click="router.replace('/orders/' + unfinished.id)">
      {{ t('pricing.viewOrder') }} →
    </Button>
  </Card>
  <div v-else :inert="submitting">
    <div
      v-if="!isTestOrder && !simulated && itemsCount"
      class="sticky top-[calc(3.25rem+env(safe-area-inset-top))] z-10 flex items-center gap-3 bg-background py-2 text-xs text-primary sm:hidden"
    >
      <div class="h-1 flex-1 rounded-full bg-muted"><div class="h-full w-2/3 rounded-full bg-primary" /></div>
      {{ t('customer.checkout.stepLabel') }}
    </div>
    <header
      class="max-sm:hidden glass relative overflow-hidden rounded-2xl border border-border/60 bg-card px-4 sm:px-6 py-4 sm:py-5 mb-4"
    >
      <div class="relative flex items-start gap-2">
        <Button size="icon" variant="ghost" class="h-8 w-8 shrink-0 -ml-1" @click="goBack">
          <ArrowLeft class="h-4 w-4" />
        </Button>
        <div class="min-w-0 flex-1">
          <div class="flex items-baseline gap-2 flex-wrap">
            <h1 class="text-base sm:text-lg font-semibold tracking-tight leading-tight">
              {{ t('customer.checkout.stepTitle') }}
            </h1>
            <span class="text-[10px] font-semibold tracking-wider text-primary uppercase">
              {{ t('customer.checkout.stepLabel') }}
            </span>
          </div>
          <p class="text-xs text-muted-foreground mt-0.5 leading-snug max-w-xl">
            {{ t('customer.checkout.stepHint') }}
          </p>
        </div>
      </div>

      <!-- 步骤条：购物车(✓) → 确认(当前) → 报价 -->
      <ol class="relative mt-4 grid grid-cols-[auto_1fr_auto_1fr_auto] items-center gap-2 text-[11px]">
        <!-- 步骤 1 -->
        <li class="flex items-center gap-1.5 text-muted-foreground">
          <span class="h-5 w-5 rounded-full bg-primary/10 text-primary flex items-center justify-center">
            <CheckCircle2 class="h-3 w-3" />
          </span>
          <span class="font-medium hidden sm:inline">{{ t('customer.checkout.stepCart') }}</span>
        </li>
        <li><span class="block h-px bg-border" /></li>
        <!-- 步骤 2（当前） -->
        <li class="flex items-center gap-1.5 text-foreground">
          <span
            class="h-5 w-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-[10px] font-bold shadow-sm shadow-primary/30"
          >
            2
          </span>
          <span class="font-semibold hidden sm:inline">{{ t('customer.checkout.stepConfirm') }}</span>
        </li>
        <li><span class="block h-px bg-border" /></li>
        <!-- 步骤 3 -->
        <li v-if="!isTestOrder" class="flex items-center gap-1.5 text-muted-foreground">
          <span class="h-5 w-5 rounded-full border bg-background flex items-center justify-center">
            <Circle class="h-2 w-2 text-muted-foreground/60" />
          </span>
          <span class="hidden sm:inline">{{ t('customer.checkout.stepPay') }}</span>
        </li>
      </ol>
    </header>

    <!-- ===================== 空购物车 ===================== -->
    <p v-if="isTestOrder" class="mb-3 rounded-lg bg-primary/10 px-3 py-2 text-sm text-primary">
      {{ t('testCustomer.notice') }}
    </p>
    <Card v-if="simulated" class="p-6 text-center">
      <h2 role="status" class="text-lg font-semibold">{{ t('testCustomer.complete') }}</h2>
      <Button class="mt-4" @click="router.push('/catalog')">{{ t('customer.checkout.emptyCartBack') }}</Button>
    </Card>
    <Card v-else-if="itemsCount === 0" class="overflow-hidden">
      <CardContent class="py-10 px-6 text-center space-y-4">
        <div class="mx-auto h-20 w-20 rounded-full bg-muted/50 flex items-center justify-center">
          <ShoppingCart class="h-10 w-10 text-muted-foreground/40" />
        </div>
        <div class="space-y-1">
          <p class="font-semibold text-sm">{{ t('customer.checkout.emptyCartTitle') }}</p>
          <p class="text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
            {{ t('customer.checkout.emptyCartHint') }}
          </p>
        </div>
        <div class="flex items-center justify-center gap-2 pt-0.5">
          <Button v-if="!isTestOrder" size="sm" variant="outline" @click="router.push('/orders')">
            {{ t('orders.title') }}
          </Button>
          <Button size="sm" @click="router.push('/catalog')">
            {{ t('customer.checkout.emptyCartBack') }}
            <ChevronRight class="ml-1 h-3.5 w-3.5" />
          </Button>
        </div>
      </CardContent>
    </Card>

    <!-- ===================== 主区：左侧「订单表单」+ 右侧「结算面板」 ===================== -->
    <div
      v-else
      class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_clamp(340px,30vw,420px)] gap-5 lg:gap-6 pb-[72px] md:pb-16 lg:pb-0"
    >
      <!-- ============ 左侧：订单表单（单一容器，4 个 section） ============ -->
      <Card data-page-motion class="overflow-hidden">
        <CardContent class="p-0">
          <!-- 顶部：表单标题 + 摘要信息（数量 / 体积） -->
          <div class="hidden sm:flex px-5 sm:px-6 py-4 border-b bg-muted/20 items-center gap-3">
            <div class="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <Receipt class="h-4 w-4 text-primary" />
            </div>
            <div class="min-w-0 flex-1">
              <p class="text-sm font-semibold leading-tight">{{ t('customer.checkout.title') }}</p>
              <p class="text-[11px] text-muted-foreground leading-snug">
                {{ t('customer.checkout.stepHint') }}
              </p>
            </div>
            <div class="hidden sm:flex items-center gap-3 text-right shrink-0">
              <div>
                <p class="text-[9px] uppercase tracking-wider text-muted-foreground leading-none">
                  {{ t('customer.checkout.itemsCount') }}
                </p>
                <p class="text-sm font-bold tabular-nums leading-tight mt-0.5">
                  {{ itemsCount }}
                </p>
              </div>
              <div class="h-7 w-px bg-border" />
              <div>
                <p class="text-[9px] uppercase tracking-wider text-muted-foreground leading-none">
                  {{ t('customer.checkout.totalM2') }}
                </p>
                <p class="text-sm font-bold tabular-nums leading-tight mt-0.5">
                  {{ fmtM2(totalM2) }}
                </p>
              </div>
            </div>
          </div>

          <!-- Section 1：商品明细 -->
          <section class="px-5 sm:px-6 py-5 border-b">
            <div class="flex items-center gap-2 mb-3">
              <span
                class="h-5 w-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-[10px] font-bold shrink-0"
              >
                1
              </span>
              <Package class="h-3.5 w-3.5 text-primary" />
              <h2 class="text-sm font-semibold text-foreground">
                {{ t('customer.checkout.items') }}
              </h2>
            </div>

            <p v-if="checkingStock" role="status" class="mb-3 text-sm text-muted-foreground">
              {{ t('orderingUi.checking') }}
            </p>
            <div
              v-if="stockIssues.size || stockCheckFailed"
              ref="stockNotice"
              role="alert"
              class="mb-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p v-if="stockIssues.size">{{ t('orderingUi.stockChanged') }}</p>
                  <p v-if="stockCheckFailed">{{ t('orderingUi.checkFailed') }}</p>
                </div>
                <Button
                  v-if="!pullEnabled"
                  size="sm"
                  variant="outline"
                  :disabled="checkingStock || submitting"
                  @click="checkStock"
                >
                  {{ t('common.refresh') }}
                </Button>
              </div>
            </div>

            <ul class="divide-y divide-border/50">
              <li
                v-for="{ item: i, key, quote, before, areaPerBox, available } in lines"
                :key="key"
                class="flex flex-wrap items-center gap-3 py-4 transition"
              >
                <!-- ============ 缩略图 ============ -->
                <div
                  class="relative shrink-0 h-14 w-14 sm:h-16 sm:w-16 rounded-xl overflow-hidden bg-muted/40 ring-1 ring-border/50"
                >
                  <ProductImage :url="productImageMap.get(i.product_id)" :model="i.model" compact catalog />
                </div>

                <!-- ============ 主体 ============ -->
                <div class="min-w-0 flex-1">
                  <p class="font-mono text-sm font-semibold truncate" :title="i.model">
                    {{ i.model }}
                  </p>
                  <p class="mt-1 text-xs leading-relaxed text-muted-foreground tabular-nums break-words">
                    {{ t('customer.checkout.colorCode') }} {{ shadeLabel(i.color_code, t) }}
                    <span class="opacity-50 mx-1">·</span>
                    {{ t('customer.checkout.stockLevel') }} {{ i.stock_level }}
                    <span class="opacity-50 mx-1">·</span>
                    {{ areaPerBox }}
                    {{ t('customer.checkout.m2PerBox') }}
                  </p>
                </div>

                <!-- ============ 右侧：单行计算式 ============ -->
                <div class="shrink-0 text-right leading-tight">
                  <p class="text-sm font-bold tabular-nums text-primary">
                    {{ fmtM2(i.boxes * areaPerBox) }}
                  </p>
                  <p class="text-[10px] text-muted-foreground tabular-nums leading-tight mt-0.5">
                    {{ fmtQuantity(i.boxes) }} ×
                    {{ areaPerBox }}
                  </p>
                </div>
                <p
                  v-if="!isTestOrder && (isOnBehalf || selectedSub?.can_view_prices !== false)"
                  class="flex w-full flex-wrap justify-end gap-x-5 gap-y-1 text-xs text-right tabular-nums"
                >
                  <template
                    v-if="
                      before &&
                      quote &&
                      (before.price_snapshot?.sales_rate?.per_usd !== quote.price_snapshot?.sales_rate?.per_usd ||
                        before.unit_price !== quote.unit_price ||
                        before.line_total !== quote.line_total)
                    "
                  >
                    <del class="w-full text-muted-foreground">
                      {{ t('orders.colUnitPrice') }}
                      {{ displayMoney(before.unit_price, before.price_snapshot?.sales_rate, true) }}/{{
                        t('common.m2')
                      }}
                      <span class="ml-3">
                        {{ t('orders.colLineTotal') }}
                        {{ displayMoney(before.line_total, before.price_snapshot?.sales_rate) }}
                      </span>
                    </del>
                  </template>
                  <template v-if="quote?.unit_price != null">
                    <span class="inline-flex flex-wrap justify-end items-baseline gap-x-2">
                      <span class="text-muted-foreground">{{ t('orders.colUnitPrice') }}</span>
                      <span class="whitespace-nowrap">
                        {{ displayMoney(quote.unit_price, quote.price_snapshot?.sales_rate, true) }}/{{
                          t('common.m2')
                        }}
                      </span>
                    </span>
                    <span class="inline-flex flex-wrap justify-end items-baseline gap-x-2">
                      <span class="text-muted-foreground">{{ t('orders.colLineTotal') }}</span>
                      <strong class="whitespace-nowrap text-sm">
                        {{ displayMoney(quote.line_total, quote.price_snapshot?.sales_rate) }}
                      </strong>
                    </span>
                  </template>
                  <template v-else-if="!selectedSub">{{ buyerText('choose') }}</template>
                  <template v-else-if="quote?.price_snapshot?.reason === 'country_required'">
                    {{ t('pricing.needRegion') }}
                  </template>
                  <template v-else-if="quote?.price_snapshot?.reason === 'customer_manual'">
                    {{ t('pricing.manual') }}
                  </template>
                  <template v-else-if="pricing.scopeDenied.value">—</template>
                  <template v-else>{{ t(pricing.loading.value ? 'pricing.loading' : 'pricing.pending') }}</template>
                </p>
                <div
                  v-if="available !== undefined"
                  class="flex w-full flex-wrap items-center justify-between gap-2 rounded-md bg-destructive/5 px-3 py-2"
                >
                  <p class="text-sm text-destructive">
                    {{ t('orderingUi.stockLine', { requested: i.boxes, available: available }) }}
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    class="min-h-10"
                    :disabled="checkingStock"
                    @click="acceptStock(i)"
                  >
                    {{ available ? t('orderingUi.useAvailable', { n: available }) : t('orderingUi.removeLine') }}
                  </Button>
                </div>
              </li>
            </ul>
          </section>

          <CheckoutAccountPicker
            id="checkout-account"
            tabindex="-1"
            class="scroll-mt-24"
            v-model:picked-parent-id="pickedParentId"
            v-model:sub-id="subId"
            :is-on-behalf="isOnBehalf"
            :parents="parents"
            :parents-loaded="parentsLoaded"
            :selected-parent="selectedParent"
            :subs="subs"
            :subs-loaded="subsLoaded"
          />

          <section
            v-if="selectedSub && !isTestOrder"
            class="border-b bg-primary/5 px-5 py-3 text-sm [overflow-wrap:anywhere]"
          >
            <strong>{{ oc('check') }} · {{ selectedSub.account_name }}</strong>
            <p class="tabular-nums">
              {{ selectedSub.inn }} · {{ t('orders.colBoxes') }} {{ totalBoxes }} · {{ fmtM2(totalM2) }}
            </p>
          </section>
          <section v-if="pricing.scopeDenied.value" class="space-y-2 border-b px-5 py-4">
            <p class="text-sm text-destructive" role="alert">{{ t('pricing.scopeDenied') }}</p>
            <Button v-if="!pullEnabled" variant="outline" @click="pricing.refresh">{{ t('common.refresh') }}</Button>
          </section>
          <section
            v-else-if="!isTestOrder && (isOnBehalf || selectedSub?.can_view_prices !== false)"
            class="px-5 py-4 border-b space-y-2"
          >
            <template
              v-if="
                country ||
                (pricing.error.value && !publicAccount) ||
                pricing.quote.value?.items.some((line) => line.price_snapshot?.reason === 'country_required')
              "
            >
              <label for="pricing-country" class="block text-sm">{{ t('pricing.country') }}</label>
              <input
                id="pricing-country"
                v-model="country"
                maxlength="128"
                class="border rounded-md px-3 py-2 w-full"
                :placeholder="t('pricing.countryHint')"
              />
            </template>
            <p class="text-xs text-muted-foreground">
              {{ publicAccount && !missingRate ? t('pricing.publicBasis') : t('pricing.basis') }}
              <span v-if="salesRate" class="block tabular-nums">
                {{ t('pricing.salesRate') }} · {{ salesRate.eff_date }} · 1 USD =
                {{ orderMoney(salesRate.per_usd, 'UZS') }}
              </span>
            </p>
            <p v-if="missingRate && !pricing.error.value" role="alert">{{ t('pricing.noRate') }}</p>
            <p v-else-if="pricing.error.value" role="alert" class="text-sm text-destructive">
              {{ t('pricing.submitPending') }}
            </p>
            <Button
              v-if="!pullEnabled && (pricing.error.value || missingRate)"
              variant="outline"
              @click="pricing.refresh"
            >
              {{ t('common.refresh') }}
            </Button>
          </section>

          <label v-if="!isTestOrder" class="block px-5 py-3 text-sm font-semibold">
            {{ t('workspace.plate') }}
            <span class="text-destructive">*</span>
            <input
              id="truck-no"
              v-model="truckNo"
              required
              maxlength="32"
              autocapitalize="characters"
              :placeholder="t('workspace.requiredPlate')"
              class="field-control mt-2 block h-11 w-full px-3 text-base uppercase"
            />
          </label>
          <CheckoutAttachments
            v-model:remark="remark"
            :attachments="attachments"
            :parent-account-id="parentAccountId"
          />
          <p
            v-if="existingOrder && !errMsg"
            role="status"
            class="m-5 flex flex-wrap gap-2 rounded-xl bg-muted p-3 text-sm"
          >
            {{ buyerText('cancelled') }}
            <RouterLink class="text-primary underline" :to="'/orders/' + existingOrder.id">
              {{ t('pricing.viewOrder') }} · {{ existingOrder.number }}
            </RouterLink>
          </p>
          <div
            v-if="errMsg"
            ref="errorPanel"
            class="mx-5 sm:mx-6 my-5 flex gap-2.5 border border-destructive/30 bg-destructive/5 text-destructive rounded-lg p-2.5 text-xs"
          >
            <AlertCircle class="h-4 w-4 shrink-0 mt-0.5" />
            <div role="alert">
              <p class="leading-relaxed">{{ errMsg }}</p>
              <p v-if="priorQuote && pricing.quote.value" class="mt-1 tabular-nums">
                {{ t('orders.colTotal') }} ·
                <del>
                  {{
                    orderMoney(
                      displayTotal(priorQuote.items, priorQuote.items[0]?.price_snapshot?.sales_rate),
                      priorQuote.items[0]?.price_snapshot?.sales_rate ? 'UZS' : 'USD',
                    )
                  }}
                </del>
                → {{ orderMoney(priceTotal, salesRate ? 'UZS' : 'USD') }}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
      <CheckoutSummary
        :needs-plate="!isTestOrder && !truckNo.trim()"
        @locate="locateField"
        v-model:site-price="sitePrice"
        :site-available="!!pricing.quote.value?.site_available"
        :total-boxes="totalBoxes"
        :total-m2="totalM2"
        :price-total="priceTotal"
        :pricing-loading="pricing.loading.value"
        :scope-denied="pricing.scopeDenied.value"
        :pricing-failed="pricing.error.value"
        :price-currency="salesRate ? 'UZS' : 'USD'"
        :is-test-order="isTestOrder"
        :is-on-behalf="isOnBehalf"
        :selected-parent="selectedParent"
        :selected-sub="selectedSub"
        :can-submit="canSubmit"
        :submitting="submitting"
        :submit-status="submitStatus"
        @submit="onSubmit"
      />
    </div>
  </div>
  <p class="sr-only" role="status">{{ submitting && !unfinished ? submitStatus : '' }}</p>
</template>
