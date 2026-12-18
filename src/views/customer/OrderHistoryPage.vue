<!--
  src/views/customer/OrderHistoryPage.vue
  客户订单历史
-->
<script setup lang="ts">
import { orderCustomer } from '@/lib/orderCustomer'
import { usePageBack } from '@/composables/usePageBack'
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from '@/lib/i18n'
import { fmtM2 } from '@/lib/formatters'
import { Eye, Loader2, History, ArrowLeft, Search } from 'lucide-vue-next'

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
import TableEmpty from '@/components/ui/TableEmpty.vue'
import Skeleton from '@/components/ui/Skeleton.vue'

import { useAuth } from '@/composables/useAuth'
import { useOrders } from '@/composables/useOrders'

const { t, locale } = useI18n()
const router = useRouter()
const login = useAuth()
const ordersApi = useOrders(() => login.role.value === 'customer' && !!login.account.value?.parent_id)
const statusFilter = ref<'all' | 'pending' | 'accounted' | 'shipped' | 'cancelled'>('all')
const STATUSES = ['all', 'pending', 'accounted', 'shipped', 'cancelled'] as const
const keyword = ref('')

const delayed = ref(false)
let timer: ReturnType<typeof setTimeout>
let sequence = 0
const refresh = async (more = false, force = false) => {
  const token = ++sequence
  clearTimeout(timer)
  delayed.value = false
  timer = setTimeout(() => {
    delayed.value = true
  }, 8000)
  try {
    const target =
      statusFilter.value === 'all'
        ? undefined
        : statusFilter.value === 'pending'
          ? (['pending', 'audited'] as const)
          : statusFilter.value
    await ordersApi.fetchByStatus(target, more ? 'more' : 'first', false, force)
  } finally {
    if (sequence === token) {
      clearTimeout(timer)
      delayed.value = false
    }
  }
}
onMounted(() => refresh())
onBeforeUnmount(() => clearTimeout(timer))

const selectStatus = (status: (typeof STATUSES)[number]) => {
  statusFilter.value = status
  void refresh()
}

const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' }) : '—'

const goBack = usePageBack()

// 各状态计数 — 仅展示"全部"总数；其他 chip 不再计数
// 因为 items 是按 statusFilter 过滤后的，过滤后统计"待审核有几条"等于 items.length，
// 没有信息量。要展示各状态真实数量需要再发一次全量查询，权衡后只保留「全部」总数。
const totalCount = computed(() => {
  return ordersApi.items.value.length
})

const filteredOrders = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  if (!q) return ordersApi.items.value
  return ordersApi.items.value.filter(
    (o) =>
      (o.order_no ?? '').toLowerCase().includes(q) ||
      (q.replaceAll('-', '') !== '' && o.order_no.replaceAll('-', '').toLowerCase().includes(q.replaceAll('-', ''))) ||
      orderCustomer(o).company.toLowerCase().includes(q) ||
      orderCustomer(o).inn.includes(q) ||
      (o.account?.account_name ?? '').toLowerCase().includes(q) ||
      (o.account?.company_name ?? '').toLowerCase().includes(q) ||
      (o.sub_account?.account_name ?? '').toLowerCase().includes(q) ||
      (o.status ?? '').toLowerCase().includes(q),
  )
})
</script>

<template>
  <div class="space-y-4">
    <!-- ===================== 顶部 hero ===================== -->
    <header class="glass relative overflow-hidden rounded-2xl border px-4 sm:px-6 py-4 sm:py-5">
      <div class="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-primary/10 blur-2xl" />
      <div class="pointer-events-none absolute -right-4 top-1/2 h-24 w-24 rounded-full bg-primary/5" />

      <div class="relative flex items-start gap-2 flex-wrap">
        <Button size="icon" variant="ghost" class="h-8 w-8 shrink-0 -ml-1" @click="goBack">
          <ArrowLeft class="h-4 w-4" />
        </Button>
        <div class="min-w-0 flex-1">
          <div class="flex items-baseline gap-2 flex-wrap">
            <h1 class="text-2xl sm:text-3xl font-semibold tracking-tight leading-tight">
              {{ t('orders.title') }}
            </h1>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          class="shrink-0"
          :disabled="ordersApi.loading.value && !delayed"
          :aria-label="t('common.refresh')"
          @click="refresh(false, true)"
        >
          <Loader2 v-if="ordersApi.loading.value" class="h-4 w-4 animate-spin" />
          <History v-else class="h-4 w-4" />
          <span class="hidden sm:inline ml-1">{{ t('common.refresh') }}</span>
        </Button>
      </div>
    </header>

    <!-- ===================== 主区：单一卡片 ===================== -->
    <Card class="overflow-hidden">
      <CardContent class="p-0">
        <!-- 搜索 + 状态过滤 -->
        <div class="px-3 sm:px-6 py-4 border-b bg-primary/5 flex flex-col gap-3">
          <!-- 搜索 -->
          <div class="relative flex-1 min-w-0">
            <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              v-model="keyword"
              type="text"
              :placeholder="t('orders.searchPlaceholder')"
              class="w-full pl-8 pr-3 py-3 text-sm rounded-full bg-card border border-transparent focus:border-primary/40 focus:bg-background outline-none"
            />
          </div>
          <Button
            v-if="
              login.role.value === 'admin' ||
              (['customer', 'fin_customer'].includes(login.role.value ?? '') &&
                login.account.value &&
                !login.account.value.parent_id)
            "
            class="self-start"
            variant="outline"
            size="sm"
            @click="router.push({ name: 'inventory', query: { tab: 'reserved', q: keyword.trim() || undefined } })"
          >
            {{ t(login.role.value === 'admin' ? 'inventory.reserved' : 'inventory.own') }} →
          </Button>
          <!-- chips -->
          <div class="flex flex-wrap gap-2 shrink-0">
            <Button
              v-for="s in STATUSES"
              :key="s"
              size="sm"
              :variant="statusFilter === s ? 'default' : 'outline'"
              class="shrink-0"
              @click="selectStatus(s)"
            >
              {{ t(`orders.status.${s}`) }}
              <Badge
                v-if="s === 'all' && totalCount > 0"
                variant="secondary"
                class="ml-1.5 text-[10px] tabular-nums px-1.5"
              >
                {{ totalCount }}
              </Badge>
            </Button>
          </div>
        </div>

        <p v-if="delayed || ordersApi.error.value" role="alert" class="p-4 text-destructive">
          {{ delayed ? t('orders.slow') : ordersApi.error.value }}
        </p>
        <!-- 表格 -->
        <div v-if="filteredOrders.length" class="lg:hidden divide-y">
          <RouterLink
            v-for="o in filteredOrders"
            :key="o.id"
            :to="'/orders/' + o.id"
            class="block p-4 pr-12 space-y-2 hover:bg-accent [overflow-wrap:anywhere]"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <strong>
                {{ o.order_no }}
                <Badge v-if="o.parent_review && ['pending', 'approved', 'rejected'].includes(o.parent_review)">
                  {{ t('child.' + o.parent_review) }}
                </Badge>
              </strong>
              <Badge :data-order-status="o.status">{{ t('orders.status.' + o.status) }}</Badge>
            </div>
            <p class="text-xs text-muted-foreground">
              {{ fmtDate(o.created_at) }} · {{ orderCustomer(o).name || '—' }}
              <span class="ml-2 inline-block font-mono text-xs">
                {{ t('admin.accounts.subInnLabel') }} · {{ orderCustomer(o).inn || '—' }}
              </span>
            </p>
            <p v-if="orderCustomer(o).company" class="break-words text-xs text-muted-foreground">
              {{ orderCustomer(o).company }}
            </p>
            <div class="flex justify-between text-sm tabular-nums">
              <span>{{ t('orders.colItems') }} · {{ o.items?.length ?? 0 }}</span>
              <strong>{{ fmtM2((o.items ?? []).reduce((sum, i) => sum + Number(i.m2_total ?? 0), 0)) }} ›</strong>
            </div>
          </RouterLink>
        </div>
        <div :class="{ 'hidden lg:block': filteredOrders.length }">
          <Table>
            <colgroup>
              <col style="width: 130px" />
              <col style="width: 130px" />
              <col style="width: 120px" />
              <col style="width: 70px" />
              <col style="width: 90px" />
              <col style="width: 90px" />
              <col style="width: 60px" />
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead>{{ t('orders.colNo') }}</TableHead>
                <TableHead>{{ t('orders.colDate') }}</TableHead>
                <TableHead>{{ t('customer.orderHistory.subAccount') }}</TableHead>
                <TableHead>{{ t('orders.colItems') }}</TableHead>
                <TableHead>{{ t('orders.colM2') }}</TableHead>
                <TableHead>{{ t('orders.colStatus') }}</TableHead>
                <TableHead class="text-right">{{ t('orders.colAction') }}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="o in filteredOrders" :key="o.id">
                <TableCell class="font-mono text-sm">
                  {{ o.order_no }}
                  <Badge v-if="o.parent_review && ['pending', 'approved', 'rejected'].includes(o.parent_review)">
                    {{ t('child.' + o.parent_review) }}
                  </Badge>
                </TableCell>
                <TableCell class="text-xs text-muted-foreground">{{ fmtDate(o.created_at) }}</TableCell>
                <TableCell>
                  <div class="max-w-xs whitespace-normal text-xs [overflow-wrap:anywhere]">
                    <strong>{{ orderCustomer(o).name || '—' }}</strong>
                    <span class="ml-2 inline-block font-mono text-xs text-muted-foreground">
                      {{ t('admin.accounts.subInnLabel') }} · {{ orderCustomer(o).inn || '—' }}
                    </span>
                    <p v-if="orderCustomer(o).company" class="mt-0.5 text-muted-foreground">
                      {{ orderCustomer(o).company }}
                    </p>
                  </div>
                </TableCell>
                <TableCell>{{ o.items?.length ?? 0 }}</TableCell>
                <TableCell>
                  {{ fmtM2((o.items ?? []).reduce((s, i) => s + Number(i.m2_total ?? 0), 0)) }}
                </TableCell>
                <TableCell>
                  <Badge :data-order-status="o.status">
                    {{ t(`orders.status.${o.status}`) }}
                  </Badge>
                </TableCell>
                <TableCell class="text-right">
                  <Button size="sm" variant="ghost" @click="router.push(`/orders/${o.id}`)">
                    <Eye class="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
              <!-- skeleton -->
              <TableEmpty
                :columns="7"
                v-if="!delayed && !ordersApi.fetched.value && ordersApi.items.value.length === 0"
              >
                <table class="w-full">
                  <tr v-for="i in 5" :key="i" class="border-b">
                    <td class="p-4"><Skeleton class="h-4 w-24" /></td>
                    <td class="p-4"><Skeleton class="h-3 w-28" /></td>
                    <td class="p-4"><Skeleton class="h-3 w-20" /></td>
                    <td class="p-4"><Skeleton class="h-3 w-10" /></td>
                    <td class="p-4"><Skeleton class="h-3 w-16" /></td>
                    <td class="p-4"><Skeleton class="h-6 w-16 rounded-full" /></td>
                    <td class="p-4 text-right"><Skeleton class="h-8 w-8 rounded" /></td>
                  </tr>
                </table>
              </TableEmpty>
              <TableEmpty :columns="7" v-else-if="filteredOrders.length === 0 && ordersApi.items.value.length > 0">
                <div class="py-8 text-center">
                  <p class="text-sm text-muted-foreground">{{ t('orders.noResults') }}</p>
                  <p class="text-[11px] text-muted-foreground mt-1">换个关键词试试</p>
                </div>
              </TableEmpty>
              <TableEmpty :columns="7" v-else-if="ordersApi.items.value.length === 0">
                <div class="space-y-2 py-3 text-center">
                  <p v-if="!ordersApi.error.value && !delayed">{{ t('orders.empty') }}</p>
                </div>
              </TableEmpty>
            </TableBody>
          </Table>
        </div>
        <Button
          v-if="ordersApi.hasMore.value"
          class="m-3"
          :disabled="ordersApi.loading.value"
          variant="outline"
          @click="refresh(true)"
        >
          {{ t('orders.moreRows') }}
        </Button>
      </CardContent>
    </Card>
  </div>
</template>
