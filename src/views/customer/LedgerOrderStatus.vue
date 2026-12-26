<script setup lang="ts">
import { oc, boxDifferences } from '@/lib/orderCenter'
import { shadeLabel, gradeLabel } from '@/lib/shadeLabel'

import type { OrderRow } from '@/composables/useOrders'
import { memberControl } from '@/lib/members'
import { useAuth } from '@/composables/useAuth'
import { watch, computed, onMounted, onUnmounted, ref } from 'vue'
import { accountRpc } from '@/lib/accountRpc'
import { orderMoney } from '@/lib/orderPricing'
import { fmtQuantity } from '@/lib/formatters'
import { useI18n } from '@/lib/i18n'
import { confirmAction } from '@/composables/useFeedback'
import { defineAsyncComponent } from 'vue'
const OrderEditor = defineAsyncComponent(() => import('./OrderEditor.vue'))
import Button from '@/components/ui/Button.vue'

const props = defineProps<{ id: string; order: OrderRow }>()
const emit = defineEmits<{ phase: [value: string | null, cancel: boolean]; prices: []; reload: [] }>()
const { t } = useI18n()
const status = ref<Awaited<ReturnType<typeof accountRpc<'ledger_order_status'>>>>()
const phases = ['unqueued', 'waiting', 'ready', 'sending', 'received', 'converted', 'cancelled', 'failed']
const phaseLabel = computed(() => {
  const phase = status.value?.phase
  return t(phase && phases.includes(phase) ? 'dispatch.' + phase : 'dispatch.unknown')
})
const busy = ref(false)
const failed = ref(false)
const edit = ref(false)
const login = useAuth()
const editors = ref<string[]>([])
async function presence(op: string) {
  if (login.role.value !== 'customer' || login.account.value?.parent_id) return
  try {
    editors.value = (await memberControl<string[]>(op, props.id)) ?? []
  } catch {
    editors.value = []
  }
}
watch(edit, (v) => void presence(v ? 'edit' : 'leave'))
function closeEditor() {
  edit.value = false
}
async function submitted() {
  edit.value = false
  await refresh()
}
const counts = ref<Record<string, number>>({})
const note = ref('')
const version = ref(0)
function startEdit() {
  version.value = status.value?.revision ?? 0
  counts.value = Object.fromEntries((props.order.items ?? []).map((i) => [i.id, i.boxes]))
  note.value = props.order.remark ?? ''
  edit.value = true
}
const valid = computed(
  () =>
    Object.values(counts.value).every((n) => Number.isInteger(n) && n >= 0 && n < 1e8) &&
    Object.values(counts.value).some((n) => n > 0),
)
async function change(action: 'approve' | 'edit' | 'cancel') {
  const revision = action === 'edit' ? version.value : status.value?.revision
  if (
    revision == null ||
    busy.value ||
    !(await confirmAction({ title: t('dispatch.' + action), destructive: action === 'cancel' })) ||
    disposed
  )
    return
  busy.value = true
  try {
    await accountRpc('request_order_change', {
      p_id: props.id,
      p_revision: revision,
      p_action: action,
      p_boxes: action === 'edit' ? counts.value : {},
      p_remark: note.value,
    })
    edit.value = false
  } catch {
    failed.value = true
    return
  } finally {
    busy.value = false
  }
  await refresh()
}
const actualTotal = computed(() => {
  const lines = status.value?.tracking?.actual
  if (
    !status.value?.visible ||
    !status.value.tracking?.doc ||
    !status.value.tracking.accounted_at ||
    props.order.status === 'cancelled' ||
    status.value.tracking?.cancelled_by ||
    !lines?.length ||
    !lines.every((l) => Number.isFinite(l.usd))
  )
    return null
  return lines.reduce((sum, l) => sum + Math.round(l.usd! * 100), 0) / 100
})
const mismatch = computed(() => {
  const actual = status.value?.tracking?.actual
  if (!Array.isArray(actual)) return !!status.value?.tracking?.number && !status.value.tracking.cancelled_by
  const balances = new Map<string, number>()
  function add(
    model: string | undefined,
    grade: string,
    color: string | null | undefined,
    boxes: number,
    area: number,
    price?: number | null,
  ) {
    const key = JSON.stringify([model, gradeLabel(grade), color || '无色号'])
    for (const [k, v] of [
      ['boxes', boxes],
      ['sqm', area],
      ['usd', price ?? 0],
    ] as const)
      balances.set(key + k, (balances.get(key + k) ?? 0) + v)
  }
  for (const i of props.order.items ?? [])
    add(
      i.product?.model,
      i.stock_level + '级',
      i.color_code,
      i.boxes,
      i.boxes * i.m2_per_box,
      status.value?.visible ? i.line_total : null,
    )
  for (const i of actual) add(i.model, i.grade, i.color, -i.boxes, -i.sqm, -(i.usd ?? 0))
  return [...balances.values()].some((v) => Math.abs(v) > 0.0001)
})
let timer: number
let disposed = false

function instant(value?: string | null) {
  if (!value) return null
  const time = Date.parse(value)
  return Number.isNaN(time) ? value : time
}

async function refresh(push = false) {
  if (disposed || busy.value) return
  busy.value = true
  try {
    const previous = status.value
    status.value = await accountRpc('ledger_order_status', { p_id: props.id, p_push: push })
    if (!disposed) {
      emit('phase', status.value?.phase ?? null, status.value?.can_cancel ?? !status.value)
      const remote = status.value?.tracking
      const local = props.order.ledger_progress
      if (
        remote &&
        ((status.value?.revision ?? 0) !== (local?.revision ?? 0) ||
          (remote.review ?? null) !== (local?.review ?? null) ||
          (remote.number ?? null) !== (local?.number ?? null) ||
          (remote.doc ?? null) !== (local?.doc ?? null) ||
          (remote.cancelled_by ?? null) !== (local?.cancelled_by ?? null) ||
          (remote.invoice ?? null) !== (local?.invoice ?? null) ||
          instant(remote.accounted_at) !== instant(local?.accounted_at) ||
          instant(remote.shipped_at) !== instant(local?.shipped_at))
      ) {
        edit.value = false
        emit('reload')
      } else if (
        status.value?.phase === 'converted' &&
        status.value.visible &&
        status.value.manual &&
        status.value.price_pending === false &&
        previous?.price_pending !== false
      )
        emit('prices')
    }
    failed.value = false
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
async function send() {
  if (await confirmAction({ title: t('dispatch.send') })) await refresh(true)
}
onMounted(() => {
  void refresh()
  void presence('view')
  timer = window.setInterval(() => {
    if (!document.hidden && status.value?.editing) void presence(edit.value ? 'edit' : 'view')
    if (!document.hidden && status.value?.phase !== 'cancelled') void refresh()
  }, 15000)
})
onUnmounted(() => {
  if (edit.value) void presence('leave')
  disposed = true
  window.clearInterval(timer)
})
</script>
<template>
  <div v-if="status || failed" class="flex flex-wrap items-center gap-2 border-b px-5 py-3 text-sm" role="status">
    <span v-if="editors.length" class="w-full text-amber-600">
      {{ t('members.editing') }} · {{ editors.join(', ') }}
    </span>
    <template v-if="status">
      <span v-if="status.revision != null && status.revision > 0" class="rounded-md bg-muted px-2 py-1 text-xs">
        {{ oc('revision') }} {{ status.revision }}
      </span>
      <span
        v-if="
          status.phase === 'received' &&
          !status.tracking?.doc &&
          !status.tracking?.cancelled_by &&
          !status.changing &&
          status.tracking?.review !== 'pending'
        "
        class="text-muted-foreground"
      >
        {{ oc('received') }}
      </span>
      <span v-if="status.phase === 'failed'" role="alert" class="text-destructive">{{ oc('retry') }}</span>
      <strong
        v-if="
          !status.tracking?.doc ||
          status.phase !== 'converted' ||
          status.tracking.cancelled_by ||
          status.changing ||
          status.tracking.review === 'pending'
        "
      >
        {{ t('bridge.title') }} ·
        {{
          status.tracking?.cancelled_by
            ? t('dispatch.cancelled')
            : status.tracking?.review === 'pending'
              ? t('dispatch.waiting')
              : status.tracking?.number && status.phase === 'received'
                ? t('dispatch.handoff')
                : phaseLabel
        }}
        {{ status.number }}
      </strong>
      <span
        v-if="status.manual && !status.tracking?.cancelled_by && (!status.tracking?.doc || status.price_pending)"
        class="text-muted-foreground"
      >
        {{
          t(
            status.tracking?.doc && status.tracking.accounted_at
              ? status.price_pending && !status.tracking?.actual?.length
                ? 'dispatch.syncing'
                : 'dispatch.final'
              : 'dispatch.manual',
          )
        }}
      </span>
      <span v-if="status.tracking?.doc && status.tracking.doc !== order.ledger_progress?.doc" class="font-mono">
        {{ status.tracking.doc }}
      </span>
      <span v-if="status.tracking?.cancelled_by">
        {{
          status.tracking.cancelled_by === 'staff'
            ? t(status.tracking.number ? 'modify.voided' : 'modify.declined')
            : t('dispatch.bycustomer')
        }}
      </span>
      <span v-if="status.conflict" class="text-destructive">{{ t('dispatch.conflict') }}</span>
      <span v-if="status.changing" role="status">{{ t('dispatch.changing') }}</span>
      <OrderEditor
        v-if="edit && status.tracking?.full_edit"
        :order="order"
        :revision="version"
        :history="false"
        :visible="status.visible"
        @close="closeEditor"
        @submitted="submitted"
      />
      <template v-if="status.editing && !status.changing">
        <Button v-if="status.reviewable" :disabled="busy" @click="change('approve')">
          {{ t('dispatch.approve') }}
        </Button>
        <Button variant="outline" :disabled="busy" @click="startEdit">{{ t('dispatch.edit') }}</Button>
        <Button variant="outline" :disabled="busy" @click="change('cancel')">{{ t('dispatch.cancel') }}</Button>
        <form
          v-if="edit && !status.tracking?.full_edit"
          class="w-full space-y-3 rounded-xl bg-muted/40 p-3"
          @submit.prevent="change('edit')"
        >
          <div v-for="i in order.items" :key="i.id" class="flex flex-wrap items-center gap-2">
            <label :for="i.id" class="flex-1">
              {{ i.product?.model }} · L{{ i.stock_level }} · {{ shadeLabel(i.color_code, t) }} ·
              {{ t('orders.colBoxes') }}
            </label>
            <input
              :id="i.id"
              v-model.number="counts[i.id]"
              type="number"
              min="0"
              max="99999999"
              required
              class="w-24 rounded-lg border bg-background p-2"
            />
            <button type="button" class="text-destructive p-2" @click="counts[i.id] = counts[i.id] === 0 ? i.boxes : 0">
              {{ t(counts[i.id] === 0 ? 'dispatch.undo' : 'dispatch.remove') }}
            </button>
          </div>
          <label class="block">
            {{ t('orders.detail.remark') }}
            <textarea v-model="note" maxlength="1000" class="block w-full rounded-lg border bg-background p-2" />
          </label>
          <p v-if="order.parent_review === 'approved'">{{ t('dispatch.again') }}</p>
          <div class="flex gap-2">
            <Button type="button" variant="outline" @click="edit = false">{{ t('common.cancel') }}</Button>
            <Button type="submit" :disabled="busy || !valid">{{ t('dispatch.save') }}</Button>
          </div>
        </form>
      </template>
      <p v-if="mismatch" class="w-full text-amber-700 dark:text-amber-300">{{ t('dispatch.delta') }}</p>
      <strong v-if="actualTotal !== null" class="w-full text-right tabular-nums">
        {{ t('workspace.final') }} · {{ orderMoney(actualTotal, 'USD') }}
      </strong>
      <details v-if="status.tracking?.actual?.length" class="w-full" :open="mismatch">
        <summary class="cursor-pointer font-medium">{{ t('dispatch.actual') }}</summary>
        <p
          v-if="order.items?.length && boxDifferences(order, status.tracking.actual).length"
          class="font-medium tabular-nums"
        >
          {{ oc('delta') }} ·
          {{
            fmtQuantity(
              status.tracking.actual.reduce((n, i) => n + Number(i.boxes), 0) -
                order.items.reduce((n, i) => n + Number(i.boxes), 0),
            )
          }}
        </p>
        <template v-if="order.items?.length">
          <p
            v-for="(r, idx) in boxDifferences(order, status.tracking.actual)"
            :key="idx"
            class="text-amber-800 dark:text-amber-300"
          >
            {{ r.model }} · {{ gradeLabel(r.grade) }} · {{ shadeLabel(r.color, t) }} · {{ r.delta > 0 ? '+' : ''
            }}{{ r.delta }}
          </p>
        </template>
        <div
          v-for="(l, index) in status.tracking.actual"
          :key="index"
          class="flex flex-wrap justify-between gap-2 border-t py-2 tabular-nums"
        >
          <span>{{ l.model }} · {{ gradeLabel(l.grade) }} · {{ shadeLabel(l.color, t) }} · {{ l.bin }}</span>
          <span>{{ t('orders.colBoxes') }} {{ fmtQuantity(l.boxes) }} · {{ fmtQuantity(l.sqm) }} ㎡</span>
          <span v-if="status.visible">{{ l.price }} USD/㎡ · {{ l.usd }} USD</span>
        </div>
      </details>
      <span v-if="status.error">{{ status.error }}</span>
      <Button v-if="status.allowed" variant="outline" :disabled="busy" @click="send">{{ t('dispatch.send') }}</Button>
    </template>
    <span v-if="failed" class="text-destructive">{{ t('dispatch.problem') }} · {{ oc('retry') }}</span>
    <Button v-if="failed" variant="outline" :disabled="busy" @click="refresh()">{{ t('common.refresh') }}</Button>
  </div>
</template>
