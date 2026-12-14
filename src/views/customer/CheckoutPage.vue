<script setup lang="ts">
import { ref, computed, nextTick } from 'vue'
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
import { useCart } from '@/composables/useCart'
import { useOrders, resetOrders } from '@/composables/useOrders'
import { useAuth } from '@/composables/useAuth'
import { orderMoney, quotedTotal } from '@/lib/orderPricing'
import { useI18n } from '@/lib/i18n'
import { fmtM2 } from '@/lib/formatters'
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
const remark = ref('')
const submitting = ref(false)
const errMsg = ref<string | null>(null)

const totalBoxes = computed(() => cart.totalBoxes())
const country = ref('')
const priceInput = computed(() =>
  !isTestOrder.value && parentAccountId.value && subId.value && cart.items.value.length
    ? {
        accountId: parentAccountId.value,
        subAccountId: subId.value,
        country: country.value,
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
const priceTotal = computed(() => quotedTotal(pricing.quote.value?.items))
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
    !checkingStock.value &&
    stockIssues.value.size === 0,
)

const onSubmit = async () => {
  if (itemsCount.value === 0 || submitting.value || checkingStock.value || stockIssues.value.size > 0) return
  if (!parentAccountId.value) {
    errMsg.value = isOnBehalf.value ? '请先选择要代下单的客户账号。' : '当前账号尚未关联客户，请联系管理员。'
    return
  }
  if (!subId.value) {
    errMsg.value = '请选择收货子账号。'
    return
  }
  submitting.value = true
  errMsg.value = null
  try {
    if (!(await checkStock())) {
      await nextTick()
      stockNotice.value?.scrollIntoView({ block: 'center' })
      return
    }
    if (isTestOrder.value) {
      simulated.value = true
      cart.clear()
      attachments.reset()
      return
    }
    const order = await orders.submit(
      parentAccountId.value,
      cart.items.value.map((c) => ({
        product_id: c.product_id,
        model: c.model,
        boxes: c.boxes,
        conversion_rate: c.conversion_rate,
        color_code: c.color_code || undefined,
        stock_level: c.stock_level ?? 1,
      })),
      remark.value.trim() || null,
      subId.value,
      country.value.trim(),
    )

    // 创建订单后才有附件的最终存储路径。
    if (attachments.items.value.length > 0) {
      try {
        await attachments.uploadAll(order.id, parentAccountId.value, auth.account.value?.id ?? null)
      } catch (upErr: any) {
        errMsg.value = `订单已创建 (${order.id}), 但附件上传失败: ${upErr?.message ?? upErr}。请联系客服处理。`
      }
    }

    cart.clear()
    attachments.reset()
    resetOrders()
    router.replace(`/orders/${order.id}/pay`)
  } catch (e: unknown) {
    errMsg.value = e instanceof Error ? e.message : String(t('customer.checkout.submitFail'))
  } finally {
    submitting.value = false
  }
}
</script>
<template>
  <header
    class="glass relative overflow-hidden rounded-2xl border border-border/60 bg-card px-4 sm:px-6 py-4 sm:py-5 mb-4"
  >
    <div class="relative flex items-start gap-2">
      <Button size="icon" variant="ghost" class="h-8 w-8 shrink-0 -ml-1" @click="goBack">
        <ArrowLeft class="h-4 w-4" />
      </Button>
      <div class="min-w-0 flex-1">
        <div class="flex items-baseline gap-2 flex-wrap">
          <h1 class="text-xl sm:text-2xl font-semibold tracking-tight leading-tight">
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
  <div v-else class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-5 lg:gap-6 pb-16 lg:pb-0">
    <!-- ============ 左侧：订单表单（单一容器，4 个 section） ============ -->
    <Card class="overflow-hidden">
      <CardContent class="p-0">
        <!-- 顶部：表单标题 + 摘要信息（数量 / 体积） -->
        <div class="px-5 sm:px-6 py-4 border-b bg-muted/20 flex items-center gap-3">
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
              <Button size="sm" variant="outline" :disabled="checkingStock || submitting" @click="checkStock">
                {{ t('common.refresh') }}
              </Button>
            </div>
          </div>

          <ul class="divide-y divide-border/50">
            <li
              v-for="{ item: i, key, quote, areaPerBox, available } in lines"
              :key="key"
              class="flex flex-wrap items-center gap-3 py-4 transition"
            >
              <!-- ============ 缩略图（48×48） ============ -->
              <div
                class="relative shrink-0 h-14 w-14 sm:h-16 sm:w-16 rounded-xl overflow-hidden bg-muted/40 ring-1 ring-border/50"
              >
                <ProductImage :url="productImageMap.get(i.product_id)" :model="i.model" compact />
              </div>

              <!-- ============ 主体 ============ -->
              <div class="min-w-0 flex-1">
                <p class="font-mono text-sm font-semibold truncate" :title="i.model">
                  {{ i.model }}
                </p>
                <p class="mt-1 text-xs leading-relaxed text-muted-foreground tabular-nums break-words">
                  {{ t('customer.checkout.colorCode') }} {{ i.color_code }}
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
                  {{ i.boxes }} ×
                  {{ areaPerBox }}
                </p>
              </div>
              <p v-if="!isTestOrder" class="w-full text-xs text-right tabular-nums">
                <template v-if="quote?.unit_price != null">
                  {{ orderMoney(quote.unit_price, 'USD', 4) }}/{{ t('common.m2') }} ·
                  {{ orderMoney(quote.line_total, 'USD') }}
                </template>
                <template v-else>{{ t(pricing.loading.value ? 'pricing.loading' : 'pricing.pending') }}</template>
              </p>
              <div
                v-if="available !== undefined"
                class="flex w-full flex-wrap items-center justify-between gap-2 rounded-md bg-destructive/5 px-3 py-2"
              >
                <p class="text-sm text-destructive">
                  {{ t('orderingUi.stockLine', { requested: i.boxes, available: available }) }}
                </p>
                <Button size="sm" variant="outline" class="min-h-10" :disabled="checkingStock" @click="acceptStock(i)">
                  {{ available ? t('orderingUi.useAvailable', { n: available }) : t('orderingUi.removeLine') }}
                </Button>
              </div>
            </li>
          </ul>
        </section>

        <CheckoutAccountPicker
          v-model:picked-parent-id="pickedParentId"
          v-model:sub-id="subId"
          :is-on-behalf="isOnBehalf"
          :parents="parents"
          :parents-loaded="parentsLoaded"
          :selected-parent="selectedParent"
          :subs="subs"
          :subs-loaded="subsLoaded"
        />

        <section v-if="!isTestOrder" class="px-5 py-4 border-b space-y-2">
          <label for="pricing-country" class="block text-sm">{{ t('pricing.country') }}</label>
          <input
            id="pricing-country"
            v-model="country"
            maxlength="128"
            class="border rounded-md px-3 py-2 w-full"
            :placeholder="t('pricing.countryHint')"
          />
          <p class="text-xs text-muted-foreground">{{ t('pricing.basis') }}</p>
          <p v-if="pricing.error.value" role="alert" class="text-sm text-destructive">{{ t('pricing.failed') }}</p>
          <Button v-if="pricing.error.value" variant="outline" @click="pricing.refresh">
            {{ t('common.refresh') }}
          </Button>
        </section>

        <CheckoutAttachments v-model:remark="remark" :attachments="attachments" :parent-account-id="parentAccountId" />
        <!-- 错误条（贴近 section 下方） -->
        <div
          v-if="errMsg"
          class="mx-5 sm:mx-6 my-5 flex gap-2.5 border border-destructive/30 bg-destructive/5 text-destructive rounded-lg p-2.5 text-xs"
        >
          <AlertCircle class="h-4 w-4 shrink-0 mt-0.5" />
          <p class="leading-relaxed">{{ errMsg }}</p>
        </div>
      </CardContent>
    </Card>
    <CheckoutSummary
      :total-boxes="totalBoxes"
      :total-m2="totalM2"
      :price-total="priceTotal"
      :pricing-loading="pricing.loading.value"
      :is-test-order="isTestOrder"
      :is-on-behalf="isOnBehalf"
      :selected-parent="selectedParent"
      :selected-sub="selectedSub"
      :can-submit="canSubmit"
      :submitting="submitting"
      @submit="onSubmit"
    />
  </div>
</template>
