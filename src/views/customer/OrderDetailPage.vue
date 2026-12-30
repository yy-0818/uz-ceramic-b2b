<!--
  src/views/customer/OrderDetailPage.vue
  客户/员工通用订单详情页
  - 客户：只读
  - 财务/仓库：根据角色显示操作按钮
-->
<script setup lang="ts">
import TaskState from '@/components/ui/TaskState.vue'
import { vChange } from '@/directives/change'
import ProgressivePhoto from '@/components/product/ProgressivePhoto.vue'
import { vLoadingSurface } from '@/directives/loadingSurface'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { allows } from '@/lib/staffPermissions'
import FulfillmentPanel from '@/components/FulfillmentPanel.vue'
import { useFulfillmentWords, currentInvoice, type Fulfillment } from '@/lib/fulfillment'
import OrderJourney from './OrderJourney.vue'
import { shadeLabel } from '@/lib/shadeLabel'

import { historyStatus, historyLabel, orderProgress } from '@/lib/orderProgress'
import Skeleton from '@/components/ui/Skeleton.vue'
import { displayIdentity, orderCustomer } from '@/lib/orderCustomer'
import LedgerOrderStatus from './LedgerOrderStatus.vue'
import { invalidatePages } from '@/lib/pageCache'

import { supabase } from '@/lib/supabase'
import { orderMoney, displayMoney, displayTotal } from '@/lib/orderPricing'
import { reviewShipping } from '@/lib/shippingReview'
import { confirmAction, notify } from '@/composables/useFeedback'
import { ref, reactive, computed, watch, defineAsyncComponent } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fixedNumber, useI18n } from '@/lib/i18n'
import { fmtQuantity, fmtBoxes, fmtM2, formatFileSize } from '@/lib/formatters'
import { oc } from '@/lib/orderCenter'
import {
  Check,
  CirclePlay,
  Loader2,
  User,
  Box,
  History,
  Image as ImageIcon,
  MessageSquare,
  Send,
} from 'lucide-vue-next'

import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import Badge from '@/components/ui/Badge.vue'
import Table from '@/components/ui/Table.vue'
import TableHeader from '@/components/ui/TableHeader.vue'
import TableBody from '@/components/ui/TableBody.vue'
import TableRow from '@/components/ui/TableRow.vue'
import TableHead from '@/components/ui/TableHead.vue'
import TableCell from '@/components/ui/TableCell.vue'

import { useAuth } from '@/composables/useAuth'
import { useOrders, type OrderRow } from '@/composables/useOrders'
import { useFinance } from '@/composables/useFinance'
import {
  attachmentPublicUrl,
  attachmentSignedUrl,
  fetchOrderAttachments,
  type OrderAttachmentRow,
} from '@/composables/useOrderAttachments'
import { sendMessage } from '@/composables/chat/messaging'
import { useOrderStatusCache } from '@/composables/useOrderStatusCache'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const RepeatOrder = defineAsyncComponent(() => import('./RepeatOrder.vue'))
const login = useAuth()
const priceVisible = computed(
  () =>
    login.role.value !== 'customer' ||
    (!!login.account.value && (!login.account.value.parent_id || login.account.value.can_view_prices === true)),
)
const { appUser, isAdmin } = login
const reviewing = ref(false)
async function review(approve: boolean) {
  if (!order.value || reviewing.value) return
  const target = order.value.id
  if (!approve && !(await confirmAction({ title: t('child.release'), destructive: true }))) return
  if (
    approve &&
    !(await confirmAction({
      title: t('child.approve'),
      description: [
        order.value.order_no,
        orderCustomer(order.value).name,
        totalBoxes.value + ' ' + t('orders.colBoxes'),
        fmtM2(totalM2.value),
      ].join(' · '),
    }))
  )
    return
  if (target !== order.value?.id || reviewing.value || order.value.parent_review !== 'pending') return
  reviewing.value = true
  try {
    const { error } = await supabase.rpc('review_child_order' as never, { target, approve } as never)
    if (error) notify.error(error.message)
    else invalidatePages('orders', 'inventory')
    await refresh()
  } finally {
    reviewing.value = false
  }
}
const ordersApi = useOrders(() => login.role.value === 'customer' && !!login.account.value?.parent_id)
const finance = useFinance()

const statusCache = useOrderStatusCache()

const orderId = computed(() => route.params.id as string)
const ledger = ref<
  { direction: 'debit' | 'credit'; amount: number; currency?: string; memo: string | null; recorded_at: string }[]
>([])
const attachments = ref<OrderAttachmentRow[]>([])

// 不再依赖 useOrders 模块级单例的 items 数组 — 详情页有自己的订单 ref，
// 由 fetchById 直接按 ID 拉取（避免「items 单例还没装好 → 订单不存在」）。
const dispatchCancel = ref(false)
function updateDispatch(phase: string | null, cancel: boolean) {
  dispatchPhase.value = phase
  dispatchCancel.value = cancel
}
function refreshPrices() {
  if (order.value?.items?.some((i) => i.unit_price == null)) {
    invalidatePages('orders', 'inventory')
    void refresh()
  }
}
const dispatchPhase = ref<string | null>(null)
const OrderEditor = defineAsyncComponent(() => import('./OrderEditor.vue'))
const showHistory = ref(false)
const order = ref<OrderRow | null>(null)

let generation = 0
const filesLoading = ref(false)
const readyMedia = reactive(new Set<string>())
const attachmentFailed = ref(false)
import { useOrderUpdates } from '@/composables/useOrderUpdates'
useOrderUpdates(
  () => orderId.value,
  async () => {
    await refresh()
  },
)
const refresh = async () => {
  const version = ++generation
  const id = orderId.value
  const row = await ordersApi.fetchById(id)
  if (version !== generation || orderId.value !== id) return
  order.value = row
  ledger.value = []
  filesLoading.value = !!row
  readyMedia.clear()
  attachments.value = []
  attachmentFailed.value = false
  if (!row) return
  statusCache.setImmediate(row.id, row.status, row.total_amount ?? null, row.order_no, row.currency)
  const [entries, files] = await Promise.allSettled([finance.fetchByOrder(id), fetchOrderAttachments(id)])
  if (version !== generation || orderId.value !== id) return
  filesLoading.value = false
  if (entries.status === 'fulfilled') ledger.value = entries.value
  if (files.status === 'fulfilled') attachments.value = files.value
  else attachmentFailed.value = true
  return entries.status === 'fulfilled' && files.status === 'fulfilled'
}
watch(
  orderId,
  () => {
    dispatchCancel.value = false
    dispatchPhase.value = null
    showHistory.value = false
    order.value = null
    void refresh()
  },
  { immediate: true },
)

const salesRate = computed(() =>
  order.value?.currency === 'USD' ? order.value.items?.[0]?.price_snapshot?.sales_rate : undefined,
)
const fmt = (n: number | null, decimals = 2) =>
  n != null && !Number.isFinite(n)
    ? '—'
    : salesRate.value
      ? displayMoney(n, salesRate.value, decimals === 4)
      : orderMoney(n, order.value?.currency ?? 'UZS', decimals)

const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' }) : '—'

/**
 * 选 signed URL 兜底（早期订单 bucket 是 private / 路径漂移 / reset bug 删过 storage）
 */
/** signed URL 兜底 (private bucket / 老路径) */
const urlMap = ref<Record<string, string>>({})

/** 已确认 storage 对象丢失的附件 — UI 显示「附件丢失」占位 */
const brokenAttachments = reactive(new Set<string>())

const onMediaError = async (att: OrderAttachmentRow) => {
  // public URL 失败, 试试 signed URL (private bucket / 老路径)
  if (urlMap.value[att.id]) {
    // 已走过 signed 兜底 (或者失败过), 不再尝试
    brokenAttachments.add(att.id)
    return
  }
  // 诊断: 打印 path 和 public URL 到 console
  const publicUrl = attachmentPublicUrl(att.storage_path)

  console.warn('[attachment] public URL 加载失败:', {
    storage_path: att.storage_path,
    publicUrl,
    mime: att.mime,
    size: att.size_bytes,
  })
  const signed = await attachmentSignedUrl(att.storage_path)
  if (signed) {
    console.info('[attachment] signed URL 兜底成功:', att.storage_path)
    urlMap.value = { ...urlMap.value, [att.id]: signed }
  } else {
    console.error('[attachment] signed URL 也失败 — storage 对象已物理丢失:', att.storage_path)
    brokenAttachments.add(att.id)
  }
}

const attUrl = (att: OrderAttachmentRow) => urlMap.value[att.id] ?? attachmentPublicUrl(att.storage_path)

const isBroken = (att: OrderAttachmentRow) => brokenAttachments.has(att.id)

const sharing = ref(false)
const openChat = async (family = false, share = false) => {
  const o = order.value
  if (!o || sharing.value) return
  const target = family
    ? 'f:' + o.account_id + ':' + o.sub_account_id
    : 's:' + (isAdmin.value ? (o.sub_account_id ?? o.account_id) : login.account.value?.id)
  const attach = family || (!share && ['approved', 'not_required'].includes(o.parent_review ?? ''))
  sharing.value = true
  try {
    if (share) await sendMessage({ target, nonce: crypto.randomUUID(), content: '', card: o.id }, appUser.value!.id)
    await router.push({ path: '/chat', query: { room: target, ...(attach ? { order: o.id, no: o.order_no } : {}) } })
  } catch {
    notify.error(t('chat.sendFailed'))
  } finally {
    sharing.value = false
  }
}
const canAccount = computed(
  () =>
    !order.value?.ledger_progress &&
    (!dispatchPhase.value || dispatchPhase.value === 'unqueued') &&
    (appUser.value?.role === 'finance' || (isAdmin.value && allows(appUser.value, 'finance'))) &&
    order.value?.parent_review !== 'pending' &&
    ['pending', 'audited'].includes(order.value?.status ?? ''),
)
const canShip = computed(
  () =>
    !order.value?.ledger_progress &&
    (appUser.value?.role === 'warehouse' || (isAdmin.value && allows(appUser.value, 'warehouse'))) &&
    order.value?.status === 'accounted',
)
const canCancel = computed(
  () =>
    (appUser.value?.role === 'customer' || isAdmin.value) &&
    dispatchCancel.value &&
    !login.account.value?.parent_id &&
    order.value?.status === 'pending' &&
    order.value.parent_review !== 'pending',
)

const acting = ref(false)
const doTransition = async (to: 'accounted' | 'shipped' | 'cancelled') => {
  if (acting.value) return
  const id = orderId.value
  acting.value = true
  try {
    if (to === 'shipped' && (!order.value || order.value.id !== id || !(await reviewShipping(order.value)))) return
    if (id !== orderId.value) return
    await ordersApi.transition(id, to)
    await refresh()
  } catch (e: unknown) {
    notify.error(e instanceof Error ? e.message : t('customer.order.statusChangeFail'))
  } finally {
    acting.value = false
  }
}

const total = computed(() => displayTotal(order.value?.items, salesRate.value))
const totalBoxes = computed(() => (order.value?.items ?? []).reduce((s, i) => s + Number(i.boxes ?? 0), 0))
const totalM2 = computed(() => (order.value?.items ?? []).reduce((s, i) => s + Number(i.m2_total ?? 0), 0))

const fw = useFulfillmentWords()
const fulfillment = ref<Fulfillment>()
const unverified = ref(false)
function updateFulfillment(value: Fulfillment | undefined, pending: boolean) {
  fulfillment.value = value
  unverified.value = pending
}
watch(
  () => order.value?.id,
  () => {
    fulfillment.value = undefined
    unverified.value = false
  },
  { flush: 'sync' },
)
const displayed = computed<OrderRow | null>(() => {
  const o = order.value,
    f = fulfillment.value
  if (!o?.ledger_progress || (!f && !unverified.value)) return o
  const phase = f ? currentInvoice(f) : 'unknown'
  return {
    ...o,
    ledger_progress: {
      ...o.ledger_progress,
      doc: f?.doc ?? '',
      invoice: phase === 'signed' || phase === 'signing' || phase === 'invoicing' ? phase : undefined,
    },
  }
})
const progress = computed(() => (displayed.value ? orderProgress(displayed.value) : []))
const currentStep = computed(() => progress.value.filter((part) => part.done).at(-1))

const pullEnabled = onPageRefresh(async () => !!(await refresh()), {
  busy: () => reviewing.value || acting.value || filesLoading.value || ordersApi.detailLoading.value,
  when: () => !showHistory.value,
})
</script>

<template>
  <div class="space-y-4">
    <OrderEditor
      v-if="showHistory && order"
      :order="order"
      :revision="order.ledger_progress?.revision ?? 0"
      history
      :visible="priceVisible"
      @close="showHistory = false"
    />

    <!-- 加载/未找到态 -->
    <Card v-loading-surface v-if="ordersApi.detailLoading.value && !order" class="overflow-hidden">
      <div role="status" data-testid="detail-loading" class="divide-y">
        <span class="sr-only">{{ t('common.loading') }}</span>
        <div class="flex items-center gap-2 px-3 py-3 sm:px-5">
          <Skeleton class="size-4" />
          <Skeleton class="h-5 w-2/5 max-w-48" />
          <Skeleton class="h-5 w-14 rounded-full" />
          <Skeleton class="ml-auto size-11 rounded-lg" />
        </div>
        <div class="grid gap-1 px-3 py-3 sm:px-5 md:grid-cols-4">
          <Skeleton v-for="i in 4" :key="i" class="h-11 rounded-lg" />
        </div>
        <div class="space-y-4 px-3 py-3 sm:px-5">
          <Skeleton class="h-5 w-28" />
          <div v-for="i in 4" :key="i" class="flex items-center gap-4">
            <div class="min-w-0 flex-1 space-y-2">
              <Skeleton class="h-4 w-4/5 max-w-48" />
              <Skeleton class="h-3 w-2/5 max-w-20" />
            </div>
            <Skeleton class="h-4 w-1/5 max-w-20" />
            <Skeleton class="h-4 w-1/5 max-w-16" />
          </div>
        </div>
        <div class="grid gap-4 px-3 py-3 sm:px-5 md:grid-cols-2">
          <Skeleton class="h-28" />
          <Skeleton class="h-28" />
        </div>
      </div>
    </Card>
    <Card v-else-if="!order" class="overflow-hidden">
      <TaskState
        :kind="ordersApi.detailError.value ? 'error' : 'orders'"
        :title="ordersApi.detailError.value ? oc('failed') : t('orders.detail.notFound')"
      >
        <Button variant="outline" @click="router.push('/orders')">{{ t('orders.title') }}</Button>
        <Button v-if="ordersApi.detailError.value" @click="refresh">{{ t('common.refresh') }}</Button>
      </TaskState>
    </Card>

    <!-- ===================== 主区 ===================== -->
    <Card v-else data-page-motion data-critical class="overflow-hidden shadow-none rounded-xl">
      <header class="px-3 py-3 sm:px-5 border-b flex flex-wrap items-center justify-between gap-2">
        <div class="min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1 max-md:flex-1 max-md:basis-40">
          <h2 class="flex min-w-0 items-center gap-2 text-base font-semibold">
            <Box class="size-4 shrink-0 text-primary" />
            <span class="sr-only">{{ t('orders.detail.items') }}</span>
            <span class="tabular-nums [overflow-wrap:anywhere]">{{ order.order_no }}</span>
          </h2>
          <Badge
            v-if="order.parent_review !== 'pending'"
            v-change="historyStatus(displayed ?? order)"
            :data-order-status="historyStatus(displayed ?? order)"
            class="text-xs"
          >
            {{ t(historyLabel(displayed ?? order)) }}
          </Badge>
          <time v-if="order.status === 'cancelled'" :datetime="order.created_at" class="text-xs text-muted-foreground">
            {{ fmtDate(order.created_at) }}
          </time>
          <span class="text-xs tabular-nums text-muted-foreground">
            {{ order.items?.length ?? 0 }} {{ t('orders.colItems') }}
          </span>
        </div>
        <div class="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          <OrderJourney :key="order.id" :order="displayed ?? order">
            <Button
              variant="outline"
              class="shrink-0 gap-1 text-xs max-md:size-11 max-md:p-0"
              :aria-label="t('modify.history')"
              @click="showHistory = true"
            >
              <History class="size-4" />
              <span class="action-label max-md:hidden">{{ t('modify.history') }}</span>
            </Button>
          </OrderJourney>
          <RepeatOrder
            v-if="
              !unverified &&
              order.items?.length &&
              appUser &&
              ['customer', 'fin_customer'].includes(appUser.role) &&
              login.account.value &&
              (login.account.value.parent_id
                ? order.sub_account_id === login.account.value.id
                : order.account_id === login.account.value.id)
            "
            :key="order.id + appUser.id"
            :items="order.items"
          />
        </div>
      </header>
      <div
        v-if="order.parent_review && ['pending', 'approved', 'rejected'].includes(order.parent_review)"
        class="px-3 py-2 sm:px-5 flex flex-wrap gap-2 items-center text-sm border-b"
        :class="
          order.parent_review === 'pending'
            ? 'bg-amber-500/10 text-amber-900 dark:text-amber-200'
            : order.parent_review === 'rejected'
              ? 'bg-destructive/5 text-destructive'
              : 'text-primary'
        "
      >
        <strong class="mr-auto">{{ t('child.' + order.parent_review) }}</strong>
        <Button
          v-if="order.sub_account_id && appUser?.role === 'customer'"
          variant="outline"
          :disabled="sharing"
          @click="openChat(true)"
        >
          {{ t('chat.discussApproval') }}
        </Button>

        <template
          v-if="
            !order.ledger_progress &&
            order.parent_review === 'pending' &&
            appUser?.role === 'customer' &&
            appUser.account_id === order.account_id
          "
        >
          <Button
            variant="outline"
            class="max-sm:flex-1 whitespace-normal h-auto min-h-11 text-destructive hover:text-destructive hover:bg-destructive/10"
            :disabled="reviewing"
            @click="review(false)"
          >
            {{ t('child.reject') }}
          </Button>
          <Button class="max-sm:flex-1 whitespace-normal h-auto min-h-11" :disabled="reviewing" @click="review(true)">
            {{ t('child.approve') }}
          </Button>
        </template>
      </div>
      <CardContent class="p-0">
        <FulfillmentPanel
          v-if="order.ledger_progress && order.status !== 'cancelled'"
          class="m-3 sm:m-5"
          :key="order.id"
          :order="order.id"
          :ordered="order.items"
          @snapshot="updateFulfillment"
        />
        <LedgerOrderStatus
          @phase="updateDispatch"
          @prices="refreshPrices"
          v-if="!unverified && (order.status !== 'cancelled' || order.ledger_progress)"
          :order="order"
          @reload="refresh"
          :key="order.id + order.parent_review"
          :id="order.id"
        />
        <ol
          v-if="progress.length"
          :aria-label="oc('stage')"
          class="order-timeline grid border-b px-4 py-3 sm:px-5 md:grid-cols-4"
        >
          <li
            v-for="step in progress"
            :key="step.key"
            v-change="step.done"
            :aria-current="step === currentStep ? 'step' : undefined"
            class="relative flex min-h-12 min-w-0 items-start gap-3 py-2 text-sm [overflow-wrap:anywhere] md:flex-col md:gap-1 md:pr-3"
            :class="step.done ? 'text-primary' : 'text-muted-foreground'"
          >
            <span
              class="relative z-[1] grid size-5 shrink-0 place-items-center rounded-full border"
              :class="
                step.done ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/50 bg-card'
              "
              aria-hidden="true"
            >
              <Check v-if="step.done" class="size-3.5" :stroke-width="3" />
            </span>
            <div class="min-w-0 flex-1">
              <strong :class="step.done ? 'text-primary' : 'font-medium'">{{ t(step.key) }}</strong>
              <span class="sr-only">· {{ oc(step.done ? 'recorded' : 'unconfirmed') }}</span>
              <p v-if="step.doc" class="text-xs break-all font-mono">{{ step.doc }}</p>
              <p
                v-if="step.key === 'orders.status.accounted' && displayed?.ledger_progress?.invoice"
                class="text-xs font-medium"
              >
                {{ t('workspace.' + displayed.ledger_progress.invoice) }}
              </p>
              <p v-if="step.date" class="text-xs text-muted-foreground">{{ fmtDate(step.date) }}</p>
            </div>
          </li>
        </ol>
        <p v-if="order.truck_no || order.customer_snapshot?.truck_no" class="px-5 pt-3 text-sm">
          {{ t('workspace.plate') }} ·
          <strong>{{ order.truck_no || order.customer_snapshot?.truck_no }}</strong>
        </p>
        <!-- 上：商品明细 -->
        <section class="px-3 sm:px-5 py-3 border-b">
          <h3 v-if="fulfillment" class="font-semibold mb-2">{{ fw('ordered') }} · {{ orderCustomer(order).name }}</h3>
          <div class="overflow-x-auto">
            <Table class="order-lines">
              <TableHeader>
                <TableRow>
                  <TableHead>{{ t('orders.colModel') }}</TableHead>
                  <TableHead>{{ t('orders.colBoxes') }}</TableHead>
                  <TableHead>{{ t('orders.colM2') }}</TableHead>
                  <TableHead v-if="priceVisible" class="text-right">{{ t('orders.colUnitPrice') }}</TableHead>
                  <TableHead v-if="priceVisible" class="text-right">{{ t('orders.colLineTotal') }}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow v-for="i in order.items" :key="i.id">
                  <TableCell :data-label="t('orders.colModel')">
                    <p class="font-mono text-sm">{{ i.product?.model }}</p>
                    <p>
                      {{ t('share.grade') }} {{ i.stock_level }} · {{ t('share.color') }}
                      {{ shadeLabel(i.color_code, t) }}
                    </p>
                    <p class="text-xs text-muted-foreground">{{ i.product?.category }}</p>
                  </TableCell>
                  <TableCell :data-label="t('orders.colBoxes')" class="tabular-nums">
                    {{ fmtQuantity(i.boxes) }}
                  </TableCell>
                  <TableCell :data-label="t('orders.colM2')" class="tabular-nums">
                    {{ fixedNumber(Number(i.m2_total)) }}
                  </TableCell>
                  <TableCell v-if="priceVisible" class="md:text-right" :data-label="t('orders.colUnitPrice')">
                    <span v-if="i.unit_price != null" class="tabular-nums">
                      {{ fmt(Number(i.unit_price), 4) }}
                      <span class="text-xs ml-1">
                        {{ i.price_basis === 'm2' ? '/' + t('common.m2') : t('pricing.boxUnit') }}
                      </span>
                    </span>
                    <span v-else class="text-muted-foreground text-xs">—</span>
                  </TableCell>
                  <TableCell
                    v-if="priceVisible"
                    :data-label="t('orders.colLineTotal')"
                    class="font-medium tabular-nums md:text-right"
                  >
                    {{ i.line_total == null ? t('pricing.pending') : fmt(Number(i.line_total)) }}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>

          <!-- 汇总 -->
          <div class="mt-3 pt-3 border-t space-y-1.5">
            <div class="flex justify-between text-xs">
              <span class="text-muted-foreground">{{ t('orders.detail.totalBoxes') }}</span>
              <span class="tabular-nums font-medium">{{ fmtBoxes(totalBoxes) }}</span>
            </div>
            <div class="flex justify-between text-xs">
              <span class="text-muted-foreground">{{ t('orders.detail.totalM2') }}</span>
              <span class="tabular-nums font-medium">{{ fmtM2(totalM2) }}</span>
            </div>
            <div v-if="priceVisible" class="flex justify-between text-sm font-semibold pt-1.5 border-t">
              <div>
                {{ t('workspace.estimate') }}
                <p v-if="salesRate" class="text-xs font-normal text-muted-foreground">
                  {{ salesRate.eff_date }} · 1 USD = {{ salesRate.per_usd }} UZS
                </p>
              </div>
              <span class="tabular-nums">
                {{
                  total === null
                    ? t('pricing.pending')
                    : orderMoney(total, salesRate ? 'UZS' : (order?.currency ?? 'UZS'))
                }}
              </span>
            </div>
          </div>
        </section>

        <!-- 2列：账户信息 + 附件/流水 -->
        <div class="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x border-t">
          <!-- 左：账户信息 + 备注 -->
          <section class="px-5 sm:px-6 py-5">
            <div class="flex items-center gap-2 mb-3">
              <span class="h-5 w-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center">
                <User class="h-3 w-3" />
              </span>
              <h2 class="text-sm font-semibold text-foreground">{{ t('orders.detail.account') }}</h2>
            </div>
            <div class="space-y-2">
              <div>
                <p class="text-sm font-semibold">
                  {{
                    displayIdentity(order.account?.account_name) || displayIdentity(order.account?.company_name) || '—'
                  }}
                </p>
              </div>
              <div class="space-y-1 border-t border-dashed pt-2 text-xs [overflow-wrap:anywhere]">
                <p v-if="order.sub_account && orderCustomer(order).name" class="font-semibold">
                  {{ t('customer.order.orderSubAccount') }} · {{ orderCustomer(order).name }}
                </p>
                <p>
                  <span class="text-muted-foreground">{{ t('funds.company') }} ·</span>
                  {{ orderCustomer(order).company || '—' }}
                </p>
                <p class="font-mono">
                  {{ t('admin.accounts.subInnLabel') }} (INN) · {{ orderCustomer(order).inn || '—' }}
                </p>
              </div>
            </div>

            <div v-if="order.remark" class="mt-4 pt-4 border-t border-dashed">
              <div class="flex items-center gap-2 mb-2">
                <span class="h-4 w-4 rounded-full bg-muted text-muted-foreground flex items-center justify-center">
                  <MessageSquare class="h-2.5 w-2.5" />
                </span>
                <h3 class="text-xs font-semibold text-foreground">{{ t('orders.detail.remark') }}</h3>
              </div>
              <p class="text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{{ order.remark }}</p>
            </div>
          </section>

          <!-- 右：附件 + 流水 -->
          <div class="px-5 sm:px-6 py-5 space-y-5">
            <!-- 附件 -->
            <p v-if="attachmentFailed || finance.error.value" role="alert">
              {{ t('feedback.failed') }}
              <Button v-if="!pullEnabled" variant="outline" @click="refresh">{{ t('common.refresh') }}</Button>
            </p>
            <div v-loading-surface v-if="filesLoading" role="status" class="grid grid-cols-3 gap-2">
              <span class="sr-only">{{ t('common.loading') }}</span>
              <Skeleton v-for="i in 3" :key="i" class="aspect-square rounded-lg" />
            </div>
            <section v-else-if="attachments.length > 0">
              <div class="flex items-center gap-2 mb-3">
                <span class="h-5 w-5 rounded-full bg-muted text-muted-foreground flex items-center justify-center">
                  <ImageIcon class="h-3 w-3" />
                </span>
                <h2 class="text-sm font-semibold text-foreground">{{ t('orders.detail.attachments') }}</h2>
                <Badge variant="secondary" class="ml-auto text-[10px] tabular-nums">{{ attachments.length }}</Badge>
              </div>
              <div class="grid grid-cols-3 gap-2">
                <template v-for="att in attachments" :key="att.id">
                  <a
                    v-if="!isBroken(att)"
                    :href="attUrl(att)"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="group block"
                  >
                    <div
                      class="relative aspect-square rounded-lg overflow-hidden border bg-muted/30 hover:ring-2 hover:ring-primary/40 transition"
                    >
                      <div v-loading-surface v-if="!readyMedia.has(att.id)" class="absolute inset-0" role="status">
                        <span class="sr-only">{{ t('common.loading') }}</span>
                        <Skeleton class="h-full w-full" />
                      </div>
                      <video
                        v-if="att.mime?.startsWith('video/')"
                        :src="attUrl(att)"
                        muted
                        playsinline
                        preload="metadata"
                        class="w-full h-full object-cover"
                        :aria-label="att.caption || t('orders.detail.attachments')"
                        @loadedmetadata="readyMedia.add(att.id)"
                        @error="onMediaError(att)"
                      />
                      <ProgressivePhoto
                        v-else
                        @load="readyMedia.add(att.id)"
                        :src="attUrl(att)"
                        :alt="att.caption ?? 'attachment'"
                        loading="lazy"
                        class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        @error="onMediaError(att)"
                      />
                      <CirclePlay
                        v-if="att.mime?.startsWith('video/') && readyMedia.has(att.id)"
                        class="absolute inset-0 m-auto size-9 rounded-full bg-black/50 text-white"
                      />
                    </div>
                    <p v-if="att.caption" class="mt-1 text-[10px] text-foreground/80 line-clamp-2 leading-snug">
                      {{ att.caption }}
                    </p>
                    <p class="text-[9px] text-muted-foreground tabular-nums mt-0.5">
                      {{ formatFileSize(att.size_bytes) }}
                    </p>
                  </a>
                  <div v-else class="block">
                    <div
                      class="aspect-square rounded-lg border border-dashed bg-muted/10 flex flex-col items-center justify-center text-muted-foreground p-2"
                    >
                      <ImageIcon class="h-6 w-6 opacity-40" />
                    </div>
                    <p class="text-[9px] text-muted-foreground mt-1">
                      {{ t('orders.detail.attachmentLost') }}
                    </p>
                  </div>
                </template>
              </div>
            </section>

            <!-- 财务流水 -->
            <section v-if="appUser?.role !== 'customer' && ledger.length > 0">
              <div class="flex items-center gap-2 mb-3">
                <span class="h-5 w-5 rounded-full bg-muted text-muted-foreground flex items-center justify-center">
                  <History class="h-3 w-3" />
                </span>
                <h2 class="text-sm font-semibold text-foreground">{{ t('orders.detail.ledger') }}</h2>
                <Badge variant="secondary" class="ml-auto text-[10px] tabular-nums">{{ ledger.length }}</Badge>
              </div>
              <div class="space-y-1.5">
                <div
                  v-for="(l, idx) in ledger"
                  :key="idx"
                  class="flex items-center gap-3 py-1.5 border-b border-dashed last:border-0"
                >
                  <Badge :variant="l.direction === 'credit' ? 'default' : 'secondary'" class="text-[10px] shrink-0">
                    {{ l.direction === 'credit' ? t('orders.detail.credit') : t('orders.detail.debit') }}
                  </Badge>
                  <span class="text-sm font-medium tabular-nums flex-1">
                    {{ orderMoney(l.amount, l.currency ?? order?.currency ?? 'UZS') }}
                  </span>
                  <span class="text-[11px] text-muted-foreground truncate flex-1">{{ l.memo || '—' }}</span>
                  <span class="text-[10px] text-muted-foreground tabular-nums shrink-0">
                    {{ fmtDate(l.recorded_at) }}
                  </span>
                </div>
              </div>
            </section>
          </div>
        </div>

        <!-- 操作按钮 -->
        <div
          v-if="canAccount || canShip || canCancel || order"
          class="px-5 sm:px-6 py-4 flex flex-wrap gap-2 bg-muted/20 border-t"
        >
          <Button
            v-if="canAccount"
            :disabled="acting || total === null"
            @click="doTransition('accounted')"
            class="shadow-md shadow-primary/20"
          >
            {{ t('orders.action.account') }}
          </Button>
          <Button
            v-if="canShip"
            :disabled="acting"
            @click="doTransition('shipped')"
            class="shadow-md shadow-primary/20"
          >
            {{ t('orders.action.ship') }}
          </Button>
          <Button v-if="canCancel" variant="outline" :disabled="acting" @click="doTransition('cancelled')">
            {{ t('orders.action.cancel') }}
          </Button>
          <div class="flex-1" />
          <Button v-if="allows(appUser, 'chat')" variant="outline" :disabled="sharing" @click="openChat()">
            <MessageSquare class="h-4 w-4 mr-1" />
            {{ ['approved', 'not_required'].includes(order.parent_review ?? '') ? oc('consult') : t('chat.openChat') }}
          </Button>
          <Button
            v-if="
              allows(appUser, 'chat') &&
              (!order.parent_review || ['not_required', 'approved'].includes(order.parent_review))
            "
            variant="outline"
            :disabled="sharing"
            @click="openChat(false, true)"
          >
            <Send v-if="!sharing" class="h-4 w-4 mr-1" />
            <Loader2 v-else class="h-4 w-4 mr-1 animate-spin" />
            {{ t('chat.shareOrderCard') }}
          </Button>
        </div>
      </CardContent>
    </Card>
  </div>
</template>

<style scoped>
.order-timeline li:not(:last-child)::before {
  content: '';
  position: absolute;
  inset: 1.125rem auto auto 0.6rem;
  height: 100%;
  width: 1px;
  background: hsl(var(--border));
}
.order-timeline [aria-current='step'] > span:first-child {
  box-shadow: 0 0 0 4px hsl(var(--primary) / 0.12);
}
@media (min-width: 768px) {
  .order-timeline li:not(:last-child)::before {
    width: 100%;
    height: 1px;
  }
}
</style>
