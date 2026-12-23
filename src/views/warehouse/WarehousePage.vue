<!--
  src/views/warehouse/WarehousePage.vue
  仓库：对 accounted 订单进行发货（点击后状态机转移至 shipped，整单校验预占）
-->
<script setup lang="ts">
import { shadeLabel } from '@/lib/shadeLabel'

import { reviewShipping } from '@/lib/shippingReview'
import { notify } from '@/composables/useFeedback'
import { ref, onMounted } from 'vue'
import { useI18n } from '@/lib/i18n'
import { fmtQuantity, fmtM2 } from '@/lib/formatters'
import { RefreshCw, Loader2, Truck, Package } from 'lucide-vue-next'

import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import Table from '@/components/ui/Table.vue'
import TableHeader from '@/components/ui/TableHeader.vue'
import TableBody from '@/components/ui/TableBody.vue'
import TableRow from '@/components/ui/TableRow.vue'
import TableHead from '@/components/ui/TableHead.vue'
import TableCell from '@/components/ui/TableCell.vue'
import TableEmpty from '@/components/ui/TableEmpty.vue'
import Skeleton from '@/components/ui/Skeleton.vue'

import { useOrders, type OrderRow } from '@/composables/useOrders'

const { t } = useI18n()
const ordersApi = useOrders()

const refresh = async (force = true) => {
  await ordersApi.fetchByStatus('accounted', undefined, false, force)
}
onMounted(() => refresh(false))

const acting = ref<Set<string>>(new Set())
const onShip = async (o: OrderRow) => {
  if (acting.value.has(o.id)) return
  const s = new Set(acting.value)
  s.add(o.id)
  acting.value = s
  try {
    if (!(await reviewShipping(o))) return
    await ordersApi.transition(o.id, 'shipped')
    notify.success(t('feedback.updated'))
    await refresh()
  } catch (e: unknown) {
    notify.error(e instanceof Error ? e.message : t('warehouse.shipFail'))
  } finally {
    const s2 = new Set(acting.value)
    s2.delete(o.id)
    acting.value = s2
  }
}

const totalM2 = (o: OrderRow) => (o.items ?? []).reduce((s, i) => s + Number(i.m2_total ?? 0), 0)
</script>

<template>
  <div class="space-y-4">
    <!-- ===================== 主区：单一卡片 ===================== -->
    <Card class="overflow-hidden">
      <CardContent class="p-0">
        <div class="flex flex-wrap items-center gap-2 border-b bg-muted/20 p-2 sm:px-4 sm:py-3">
          <div class="flex min-w-0 flex-1 items-center gap-2">
            <Truck class="hidden size-5 shrink-0 text-primary sm:block" />
            <h1 class="text-sm font-semibold">{{ t('warehouse.ready') }}</h1>
            <Badge v-if="ordersApi.items.value.length" variant="secondary" class="tabular-nums">
              {{ ordersApi.items.value.length }}
            </Badge>
          </div>
          <Button
            size="sm"
            variant="outline"
            class="size-10 shrink-0 p-0 sm:w-auto sm:px-3"
            :aria-label="t('common.refresh')"
            :disabled="ordersApi.loading.value"
            @click="refresh()"
          >
            <Loader2 v-if="ordersApi.loading.value" class="h-4 w-4 animate-spin" />
            <RefreshCw v-else class="h-4 w-4" />
            <span class="hidden sm:inline">{{ t('common.refresh') }}</span>
          </Button>
        </div>

        <Table class="order-lines">
          <TableHeader>
            <TableRow>
              <TableHead>{{ t('orders.colNo') }}</TableHead>
              <TableHead>{{ t('orders.colAccount') }}</TableHead>
              <TableHead>{{ t('orders.colItems') }}</TableHead>
              <TableHead>{{ t('orders.colM2') }}</TableHead>
              <TableHead class="text-right">{{ t('orders.colAction') }}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow v-for="o in ordersApi.items.value" :key="o.id">
              <TableCell :data-label="t('orders.colNo')" class="font-mono text-sm">{{ o.order_no }}</TableCell>
              <TableCell :data-label="t('orders.colAccount')">{{ o.account?.account_name }}</TableCell>
              <TableCell :data-label="t('orders.colItems')" class="tabular-nums">
                <p v-for="line in o.items" :key="line.id" class="whitespace-normal break-words">
                  {{ line.product?.model || line.product_id }} · {{ t('share.grade') }} {{ line.stock_level }} ·
                  {{ t('share.color') }} {{ shadeLabel(line.color_code, t) }} · {{ fmtQuantity(line.boxes) }}
                  {{ t('share.boxes') }}
                </p>
              </TableCell>
              <TableCell :data-label="t('orders.colM2')" class="tabular-nums">{{ fmtM2(totalM2(o)) }}</TableCell>
              <TableCell :data-label="t('orders.colAction')" class="text-right">
                <Button size="sm" :disabled="acting.has(o.id)" class="shadow-md shadow-primary/20" @click="onShip(o)">
                  <Loader2 v-if="acting.has(o.id)" class="h-4 w-4 mr-1 animate-spin" />
                  <Package v-else class="h-4 w-4 mr-1" />
                  {{ t('warehouse.shipBtn') }}
                </Button>
              </TableCell>
            </TableRow>
            <TableEmpty :columns="5" v-if="ordersApi.loading.value && ordersApi.items.value.length === 0">
              <div class="space-y-2 py-2">
                <div v-for="i in 5" :key="i" class="flex items-center gap-3">
                  <Skeleton class="h-4 w-24" />
                  <Skeleton class="h-3 w-28" />
                  <Skeleton class="h-3 w-16" />
                  <Skeleton class="h-3 w-20" />
                  <Skeleton class="h-8 w-20 rounded-md" />
                </div>
              </div>
            </TableEmpty>
            <TableEmpty :columns="5" v-else-if="ordersApi.error.value">{{ ordersApi.error.value }}</TableEmpty>
            <TableEmpty :columns="5" v-else-if="ordersApi.items.value.length === 0">
              {{ t('warehouse.empty') }}
            </TableEmpty>
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  </div>
</template>
