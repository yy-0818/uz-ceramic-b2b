<script setup lang="ts">
import { buyerText } from '@/lib/buyerText'
import { vChange } from '@/directives/change'
import CheckoutBalance from './CheckoutBalance.vue'
import { useAuth } from '@/composables/useAuth'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { computed, ref, watch } from 'vue'
import { CheckCircle2, Loader2, Receipt, Star } from 'lucide-vue-next'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import { fmtBoxes, fmtM2 } from '@/lib/formatters'
import { useI18n } from '@/lib/i18n'
import { orderMoney } from '@/lib/orderPricing'
import type { PickupAccount } from './useCheckoutAccounts'

const sitePrice = defineModel<boolean>('sitePrice', { required: true })
const props = defineProps<{
  siteAvailable: boolean
  totalBoxes: number
  totalM2: number
  priceTotal: number | null
  pricingLoading: boolean
  pricingFailed: boolean
  scopeDenied: boolean
  priceCurrency: 'USD' | 'UZS'
  isTestOrder: boolean
  isOnBehalf: boolean
  selectedParent?: PickupAccount
  selectedSub?: PickupAccount
  needsPlate: boolean
  canSubmit: boolean
  submitting: boolean
  submitStatus?: string
}>()
const emit = defineEmits<{ submit: []; locate: [id: string] }>()
const { t } = useI18n()
const nextField = computed(() => {
  if (props.isTestOrder || props.submitting) return null
  if (!props.selectedSub) return { id: 'checkout-account', label: buyerText('choose') }
  if (props.needsPlate) return { id: 'truck-no', label: buyerText('plate') }
  return null
})
const priceLabel = computed(() => {
  if (!props.selectedSub && !props.isTestOrder) return buyerText('choose')
  if (!props.selectedSub || (!props.isOnBehalf && props.selectedSub.can_view_prices === false)) return '—'
  if (props.scopeDenied) return t('pricing.notAssigned')
  if (props.pricingFailed) return t('pricing.pending')
  if (props.pricingLoading) return t('pricing.loading')
  return props.priceTotal === null ? t('pricing.pending') : orderMoney(props.priceTotal, props.priceCurrency)
})
const { account } = useAuth()
const childId = computed(() =>
  !props.isTestOrder && !props.isOnBehalf && account.value?.parent_id ? account.value.id : null,
)
const review = ref<boolean | null>(null)
watch(
  childId,
  async (id, _, cleanup) => {
    review.value = null
    if (!id) return
    let stale = false
    cleanup(() => {
      stale = true
    })
    try {
      const result = await invokeCustomerService<{ review?: boolean }>({ action: 'order-review' })
      if (!stale && typeof result?.review === 'boolean') review.value = result.review
    } catch {
      /* Approval is enforced at submission even when this preview is unavailable. */
    }
  },
  { immediate: true },
)
const submitLabel = computed(() =>
  props.submitting
    ? props.submitStatus || t('customer.checkout.submitting')
    : t(props.isTestOrder ? 'testCustomer.submit' : review.value ? 'trade.review' : 'customer.checkout.submit'),
)
</script>
<template>
  <aside class="lg:sticky lg:top-24 lg:self-start space-y-3">
    <Card class="glass overflow-hidden">
      <CardContent class="p-0">
        <!-- header：与小卡片保持同语言 -->
        <div class="px-5 py-4 border-b border-border/50 bg-muted/25">
          <div class="flex items-center gap-2">
            <div class="h-7 w-7 rounded-lg bg-primary/10 flex items-center justify-center">
              <Receipt class="h-3.5 w-3.5 text-primary" />
            </div>
            <div class="min-w-0">
              <p class="text-sm font-semibold leading-tight">
                {{ t('customer.checkout.summaryTitle') }}
              </p>
              <p class="mt-1 text-xs text-muted-foreground leading-relaxed">
                {{ t(scopeDenied ? 'pricing.scopeDenied' : 'customer.checkout.summarySubtitle') }}
              </p>
            </div>
          </div>
        </div>

        <!-- 数据汇总 -->
        <div class="px-5 py-4 space-y-2 text-xs">
          <div class="flex flex-wrap gap-2 justify-between items-baseline">
            <span class="text-muted-foreground">{{ t('customer.checkout.totalBoxes') }}</span>
            <span class="font-semibold tabular-nums text-sm">{{ fmtBoxes(totalBoxes) }}</span>
          </div>
          <div class="flex flex-wrap gap-2 justify-between items-baseline">
            <span class="text-muted-foreground">{{ t('customer.checkout.totalM2') }}</span>
            <span class="font-semibold tabular-nums text-sm">{{ fmtM2(totalM2) }}</span>
          </div>
          <div
            v-if="isOnBehalf || selectedSub?.can_view_prices !== false"
            class="border-t pt-2.5 mt-2 flex flex-wrap gap-2 justify-between items-baseline"
          >
            <span class="text-muted-foreground text-xs">
              {{ t('customer.checkout.totalAmount') }}
            </span>
            <button
              v-if="nextField && !selectedSub"
              type="button"
              class="text-sm text-primary underline"
              @click="emit('locate', nextField.id)"
            >
              {{ nextField.label }}
            </button>
            <Badge
              v-else
              class="trade-metric max-w-[65%] whitespace-normal rounded-lg bg-primary/10 text-sm text-primary"
            >
              {{ priceLabel }}
            </Badge>
          </div>
        </div>

        <!-- 选中状态：代客父客户 + 收货子账号（共享同一块视觉区域） -->
        <div v-if="isOnBehalf || selectedSub" class="px-5 pb-4 space-y-2">
          <p v-if="selectedSub && !isTestOrder" class="text-xs font-medium text-primary">{{ t('trade.confirm') }}</p>
          <!-- 代客父客户 -->
          <div v-if="isOnBehalf && selectedParent" class="rounded-md border bg-primary/5 border-primary/20 p-2.5">
            <p class="text-xs text-primary mb-1 font-semibold">{{ t('customer.checkout.parentAccountLabel') }}</p>
            <p class="font-mono text-xs font-semibold text-foreground break-words">
              {{ selectedParent.account_name }}
            </p>
          </div>

          <!-- 收货子账号 -->
          <div v-if="selectedSub" class="rounded-md border bg-muted/40 p-2.5">
            <p class="text-xs text-muted-foreground mb-1 font-semibold">
              {{ t('customer.checkout.subAccountLabel') }}
            </p>
            <div class="flex items-center gap-1.5">
              <span class="break-words min-w-0 text-sm font-semibold">
                {{ selectedSub.account_name }}
              </span>
              <Star v-if="selectedSub.is_main" class="h-3 w-3 text-amber-500 fill-current shrink-0" />
            </div>
            <p v-if="selectedSub.contract_company" class="mt-1 break-words text-xs">
              {{ t('funds.company') }} · {{ selectedSub.contract_company }}
            </p>
          </div>

          <button
            v-if="(siteAvailable || sitePrice) && (isOnBehalf || selectedSub?.can_view_prices !== false)"
            type="button"
            role="switch"
            :aria-checked="sitePrice"
            class="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-sm font-medium"
            :class="sitePrice ? 'bg-primary/10 text-primary border-primary' : ''"
            :disabled="submitting"
            @click="sitePrice = !sitePrice"
          >
            {{ t('pricing.site') }}
            <span
              class="flex w-10 rounded-full p-0.5"
              :class="sitePrice ? 'justify-end bg-primary' : 'bg-muted-foreground'"
            >
              <span class="size-5 rounded-full bg-white shadow-sm" />
            </span>
          </button>
          <CheckoutBalance
            v-if="
              !isTestOrder && selectedSub?.ledger_customer_id && (isOnBehalf || selectedSub.can_view_balance !== false)
            "
            :sub-id="selectedSub.id"
            :ledger-id="selectedSub.ledger_customer_id"
            :currency="priceCurrency"
            :total="
              (!isOnBehalf && selectedSub.can_view_prices === false) || pricingFailed || pricingLoading
                ? null
                : priceTotal
            "
          />
          <!-- 提示：父客户 / 子账号未选 -->
          <div
            v-if="isOnBehalf && !selectedParent"
            class="rounded-md border border-dashed bg-muted/30 p-2.5 text-[11px] text-muted-foreground"
          >
            {{ t('customer.checkout.parentAccountHint') }}
          </div>
          <div
            v-else-if="!selectedSub"
            class="rounded-md border border-dashed bg-muted/30 p-2.5 text-[11px] text-muted-foreground"
          >
            {{ t('customer.checkout.subAccountPick') }}
          </div>
        </div>

        <p
          v-if="childId && review !== false"
          role="status"
          class="mx-5 mb-3 rounded-lg bg-primary/10 p-3 text-xs text-primary"
        >
          {{ t(review ? 'trade.reviewHint' : 'trade.fallback') }}
        </p>
        <!-- 提交按钮 -->
        <div class="hidden px-5 pb-5 lg:block">
          <button
            v-if="nextField && selectedSub"
            type="button"
            class="mb-2 min-h-10 text-sm font-medium text-primary underline underline-offset-4"
            @click="emit('locate', nextField.id)"
          >
            {{ nextField.label }} →
          </button>
          <Button
            class="w-full h-11 text-sm font-semibold shadow-sm"
            size="lg"
            :aria-busy="submitting"
            :disabled="!canSubmit || submitting"
            @click="emit('submit')"
          >
            <Loader2 v-if="submitting" class="mr-1.5 h-4 w-4 animate-spin" />
            <CheckCircle2 v-else class="mr-1.5 h-4 w-4" />
            {{ submitLabel }}
          </Button>
          <p
            v-if="!childId || review === false"
            class="text-xs text-muted-foreground text-center leading-relaxed mt-1.5"
          >
            {{ t(isTestOrder ? 'testCustomer.notice' : 'customer.checkout.submitHint') }}
          </p>
        </div>
      </CardContent>
    </Card>
  </aside>

  <!-- 与底部导航对齐的悬浮结算卡片 -->
  <div
    class="checkout-actions fixed inset-x-2 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 flex items-center gap-3 rounded-3xl border border-border/70 bg-card px-2 py-1.5 md:left-[15rem] md:right-4 lg:hidden"
  >
    <div class="min-w-0 flex-1 pl-2">
      <button
        v-if="nextField"
        type="button"
        class="relative block w-full text-left text-xs font-semibold text-primary underline underline-offset-2 after:absolute after:inset-x-0 after:top-0 after:h-11"
        @click="emit('locate', nextField.id)"
      >
        <span class="block truncate">{{ nextField.label }} →</span>
      </button>
      <p
        v-if="selectedSub && !isTestOrder && !nextField"
        class="truncate text-xs font-semibold"
        :title="selectedSub.account_name"
      >
        {{ selectedSub.account_name }}
      </p>
      <p
        v-if="selectedSub && !isTestOrder && (isOnBehalf || selectedSub.can_view_prices !== false)"
        class="truncate text-sm font-semibold tabular-nums"
        aria-live="polite"
        :title="priceLabel"
        v-change="priceLabel"
      >
        {{ priceLabel }}
      </p>
      <p
        class="truncate text-xs leading-5 tabular-nums"
        :class="isTestOrder ? 'font-semibold text-foreground' : 'text-muted-foreground'"
      >
        {{ fmtBoxes(totalBoxes) }} · {{ fmtM2(totalM2) }}
      </p>
    </div>
    <Button
      class="min-h-11 h-auto max-w-[58%] shrink-0 gap-1.5 rounded-2xl whitespace-normal px-3 py-2 text-xs font-semibold leading-4 shadow-none sm:text-sm"
      size="lg"
      :aria-busy="submitting"
      :disabled="!canSubmit || submitting"
      @click="emit('submit')"
    >
      <Loader2 v-if="submitting" class="h-4 w-4 shrink-0 animate-spin" />
      <CheckCircle2 v-else class="h-4 w-4 shrink-0" />
      {{ submitLabel }}
    </Button>
  </div>
</template>
<style scoped>
.checkout-actions {
  box-shadow:
    inset 0 1px 0 var(--glass-highlight),
    var(--shadow-float);
}
</style>
