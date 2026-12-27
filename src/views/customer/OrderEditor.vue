<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import { shadeLabel } from '@/lib/shadeLabel'

import Skeleton from '@/components/ui/Skeleton.vue'
import { displayIdentity, orderCustomer } from '@/lib/orderCustomer'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Plus, ArrowLeft, X, RefreshCw, Trash2, Undo2 } from 'lucide-vue-next'
import type { OrderRow } from '@/composables/useOrders'

import { accountRpc } from '@/lib/accountRpc'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { invalidatePages } from '@/lib/pageCache'
import { fmtQuantity } from '@/lib/formatters'
import { fixedNumber, useI18n } from '@/lib/i18n'
import ProductThumbnail from '@/components/product/ProductThumbnail.vue'
import Select from '@/components/ui/Select.vue'
import Button from '@/components/ui/Button.vue'
const props = defineProps<{ order: OrderRow; revision: number; history: boolean; visible: boolean }>()
const emit = defineEmits<{ close: []; submitted: [] }>()
const { t, locale } = useI18n()
type Spec = Awaited<ReturnType<typeof accountRpc<'order_edit_catalog'>>>[number]
type Row = { key: string; spec: Spec; boxes: number; original?: Spec; initial: number; removed: boolean }
const dialog = ref<HTMLDialogElement>()
const catalog = ref<Spec[]>([])
const records = ref<Awaited<ReturnType<typeof accountRpc<'order_edit_history'>>>>([])
const eventTitles: Record<string, string> = {
  submitted: 'orders.submitted',
  approved: 'child.approved',
  rejected: 'child.rejected',
  accounted: 'orders.status.accounted',
  shipped: 'orders.status.shipped',
  declined: 'modify.declined',
  voided: 'modify.voided',
  replace_items: 'dispatch.edit',
}
const rows = ref<Row[]>([])
const note = ref(props.order.remark ?? '')
const loading = ref(true),
  busy = ref(false),
  error = ref('')
const page = ref<'edit' | 'pick' | 'check'>('edit')
const target = ref<Row>()
const query = ref(''),
  limit = ref(36),
  keepArea = ref(false)
const id = (s: Spec) => JSON.stringify([s.product_id, s.stock_level, s.color_code])
const label = (s: Spec) => [s.model, 'L' + s.stock_level, shadeLabel(s.color_code, t)].join(' · ')
const customer = computed(() => {
  const identity = records.value[0]?.customer
  const saved = orderCustomer(props.order)
  const company = saved.company || displayIdentity(identity?.company)
  const name = displayIdentity(identity?.name) || saved.name || company
  return {
    name,
    inn: saved.inn || displayIdentity(identity?.inn),
    company: company === name ? '' : company,
  }
})
const matches = computed(() =>
  catalog.value.filter((s) =>
    [s.model, s.category, s.color_code, shadeLabel(s.color_code, t)]
      .join(' ')
      .toLowerCase()
      .includes(query.value.trim().toLowerCase()),
  ),
)
const byProduct = computed(() => {
  const groups = new Map<string, Spec[]>()
  for (const spec of catalog.value) {
    const group = groups.get(spec.product_id) ?? []
    group.push(spec)
    groups.set(spec.product_id, group)
  }
  return groups
})
const options = (r: Row) => byProduct.value.get(r.spec.product_id) ?? []
function levels(r: Row) {
  return [...new Set([r.spec.stock_level, ...options(r).map((s) => s.stock_level)])]
    .sort((a, b) => a - b)
    .map((value) => ({
      value,
      label: 'L' + value,
      disabled: !options(r).some((s) => s.stock_level === value && s.available > 0),
    }))
}
function colors(r: Row) {
  const specs = options(r).filter((s) => s.stock_level === r.spec.stock_level)
  if (!specs.includes(r.spec)) specs.unshift(r.spec)
  return specs.map((s) => ({
    value: s.color_code,
    label: shadeLabel(s.color_code, t),
    disabled: s.available < 1,
    available: s.available,
  }))
}
function changeSpec(r: Row, level: number, color?: string) {
  const specs = options(r).filter((s) => s.stock_level === level && s.available > 0)
  r.spec = specs.find((s) => s.color_code === (color ?? r.spec.color_code)) ?? specs[0] ?? r.spec
}
const active = computed(() => rows.value.filter((r) => !r.removed))
const merged = computed(() => {
  const map = new Map<string, { spec: Spec; boxes: number }>()
  for (const r of active.value) {
    const key = id(r.spec)
    map.set(key, { spec: r.spec, boxes: (map.get(key)?.boxes ?? 0) + Number(r.boxes) })
  }
  return [...map.values()]
})
const total = computed(() => merged.value.reduce((s, r) => s + r.boxes, 0))
const sqm = computed(() => merged.value.reduce((s, r) => s + r.boxes * r.spec.area, 0))
const changed = (r: Row) => !r.original || r.removed || r.boxes !== r.initial || id(r.spec) !== id(r.original)
const dirty = computed(() => rows.value.some(changed) || note.value !== (props.order.remark ?? ''))
const short = (s: Spec) => merged.value.some((m) => id(m.spec) === id(s) && m.boxes > s.available)
const valid = computed(
  () =>
    dirty.value &&
    merged.value.length > 0 &&
    merged.value.length <= 500 &&
    active.value.every((r) => Number.isInteger(r.boxes) && r.boxes > 0 && r.spec.area > 0 && !short(r.spec)),
)
const previous = document.body.style.overflow
onMounted(async () => {
  dialog.value?.showModal()
  document.body.style.overflow = 'hidden'
  try {
    if (props.history) {
      records.value = await accountRpc('order_edit_history', { p_id: props.order.id })
      return
    }
    catalog.value = await accountRpc('order_edit_catalog', { p_id: props.order.id })
    rows.value = (props.order.items ?? []).map((i) => {
      const original = catalog.value.find(
        (s) =>
          s.product_id === i.product_id &&
          s.stock_level === i.stock_level &&
          s.color_code === (i.color_code || '无色号'),
      ) ?? {
        product_id: i.product_id,
        model: i.product?.model ?? '',
        category: '',
        stock_level: i.stock_level,
        color_code: i.color_code || '无色号',
        area: i.m2_per_box,
        image: null,
        pallet: null,
        available: 0,
      }
      return { key: i.id, spec: original, original, initial: i.boxes, boxes: i.boxes, removed: false }
    })
  } catch {
    error.value = t('modify.failed')
  } finally {
    loading.value = false
  }
})
onUnmounted(() => {
  document.body.style.overflow = previous
})
const leaving = ref(false)
function back() {
  if (busy.value) return
  if (page.value !== 'edit') {
    page.value = 'edit'
    return
  }
  if (!dirty.value) emit('close')
  else leaving.value = !leaving.value
}
const selection = ref(new Map<string, Spec>())
function addSelection() {
  for (const spec of selection.value.values())
    rows.value.push({ key: crypto.randomUUID(), spec, initial: 0, boxes: 1, removed: false })
  page.value = 'edit'
}
function pick(row?: Row) {
  selection.value.clear()
  target.value = row
  query.value = ''
  limit.value = 36
  keepArea.value = false
  page.value = 'pick'
}
function choose(s: Spec) {
  const r = target.value
  if (r) {
    if (keepArea.value) r.boxes = Math.ceil((r.boxes * r.spec.area) / s.area - 1e-9)
    r.spec = s
  } else {
    if (selection.value.has(id(s))) selection.value.delete(id(s))
    else selection.value.set(id(s), s)
    return
  }
  page.value = 'edit'
}
function undo(r: Row) {
  if (!r.original) {
    rows.value = rows.value.filter((x) => x.key !== r.key)
    return
  }
  r.spec = r.original
  r.boxes = r.initial
  r.removed = false
}
function after(record: (typeof records.value)[number]) {
  if (record.after) return record.after
  return record.before.map((l) => ({ ...l, boxes: record.boxes?.[l.id] ?? l.boxes })).filter((l) => l.boxes > 0)
}
const amount = ref<number | null>(null)
async function submit(previewOnly = false) {
  if (previewOnly) {
    page.value = 'check'
    amount.value = null
    if (!props.visible) return
  }
  if (!valid.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await invokeCustomerService<{ accepted?: boolean; amount?: number | null }>({
      previewOnly,
      action: 'edit-order',
      orderId: props.order.id,
      revision: props.revision,
      accountId: props.order.account_id,
      subAccountId: props.order.sub_account_id,
      remark: note.value,
      items: merged.value.map(({ spec, boxes }) => ({
        product_id: spec.product_id,
        color_code: spec.color_code,
        stock_level: spec.stock_level,
        boxes,
      })),
    })
    if (previewOnly) {
      amount.value = result.amount ?? null
      return
    }
    if (!result.accepted) throw Error()
    invalidatePages('orders', 'inventory')
    emit('submitted')
  } catch (e) {
    error.value = String(e).includes('STOCK_SHORTAGE') ? t('modify.short') : t('modify.failed')
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    :class="{ 'history-dialog': history }"
    class="editor bg-background text-foreground"
    :aria-label="t(history ? 'modify.history' : 'dispatch.edit')"
    @cancel.prevent="back"
  >
    <div class="flex max-h-[inherit] flex-col">
      <header class="flex items-center gap-2 border-b px-3 py-2">
        <button v-if="page !== 'edit'" :disabled="busy" :aria-label="t('common.cancel')" @click="back">
          <ArrowLeft />
        </button>
        <div class="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3">
          <h2 class="text-base font-semibold">
            {{
              t(
                history
                  ? 'modify.history'
                  : page === 'pick'
                    ? target
                      ? 'modify.swap'
                      : 'modify.add'
                    : page === 'check'
                      ? 'modify.confirm'
                      : 'dispatch.edit',
              )
            }}
          </h2>
          <span class="text-xs text-muted-foreground">
            {{ order.order_no }}
          </span>
        </div>
        <Button
          v-if="!history && page === 'edit' && !loading && catalog.length"
          variant="outline"
          class="px-3 text-xs"
          @click="pick()"
        >
          <Plus class="size-4" />
          {{ t('modify.add') }}
        </Button>
        <button v-if="page === 'edit'" :aria-label="t('common.cancel')" @click="back"><X /></button>
      </header>
      <div v-if="leaving" class="flex flex-wrap items-center justify-between p-3 bg-muted">
        <strong>{{ t('modify.leave') }}</strong>
        <Button variant="outline" @click="leaving = false">{{ t('common.cancel') }}</Button>
        <Button @click="emit('close')">{{ t('common.confirm') }}</Button>
      </div>
      <section :key="page" class="min-h-0 overflow-y-auto overscroll-contain p-2 sm:p-3 space-y-2">
        <div v-loading-surface v-if="loading" role="status" class="space-y-2">
          <span class="sr-only">{{ t('common.loading') }}</span>
          <Skeleton class="h-12" />
          <Skeleton v-for="i in 3" :key="i" class="h-20 rounded-xl" />
        </div>
        <template v-else-if="history">
          <p v-if="!records.length && !error">{{ t('modify.empty') }}</p>
          <div
            v-if="records.length && (customer.name || customer.inn)"
            class="rounded-xl bg-primary/5 px-3 py-2 [overflow-wrap:anywhere]"
          >
            <div class="flex flex-wrap items-center gap-x-3">
              <strong class="text-base text-primary">{{ customer.name }}</strong>
              <span v-if="customer.inn" class="font-mono text-xs">
                {{ t('admin.accounts.subInnLabel') }} · {{ customer.inn }}
              </span>
            </div>
            <p v-if="customer.company" class="text-xs text-muted-foreground">{{ customer.company }}</p>
          </div>
          <article
            v-for="(h, eventIndex) in records"
            :key="eventIndex"
            class="rounded-xl border p-3 space-y-2 [overflow-wrap:anywhere]"
          >
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <strong>
                {{ t(eventTitles[h.action] ?? 'dispatch.' + h.action) }}
              </strong>
              <span class="rounded-full bg-muted px-2 py-0.5 text-xs">
                {{ t('modify.' + (h.outcome ?? 'pending')) }}
              </span>
              <time v-if="h.at" class="ml-auto text-xs text-muted-foreground">
                {{ new Date(h.at).toLocaleString(locale) }}
              </time>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <span class="text-muted-foreground">{{ t('modify.actor') }}</span>
              <strong
                v-if="h.actorRole || !displayIdentity(h.actor)"
                class="rounded-md bg-primary/10 px-2 py-1 text-primary"
              >
                {{ t('modify.roles.' + (h.actorRole || 'unknown')) }}
              </strong>
              <span v-if="displayIdentity(h.actor)">{{ displayIdentity(h.actor) }}</span>
            </div>
            <div v-if="h.action === 'edit' || h.action === 'replace_items'" class="grid gap-2 sm:grid-cols-2">
              <div
                v-for="part in [
                  { title: 'modify.before', lines: h.before, note: h.oldNote },
                  { title: 'modify.after', lines: after(h), note: h.note },
                ]"
                :key="part.title"
                class="rounded-lg p-2 text-xs"
                :class="part.title === 'modify.before' ? 'bg-muted/60 text-muted-foreground' : 'bg-primary/5'"
              >
                <strong>{{ t(part.title) }}</strong>
                <div v-for="(line, index) in part.lines" :key="index" class="mt-1 flex justify-between gap-2">
                  <span>
                    {{ line.model }} · {{ t('share.grade') }} L{{ line.level }}
                    <template v-if="line.color">· {{ t('share.color') }} {{ shadeLabel(line.color, t) }}</template>
                  </span>
                  <b class="tabular-nums whitespace-nowrap">×{{ fmtQuantity(line.boxes) }} {{ t('share.boxes') }}</b>
                </div>
                <p v-if="part.note" class="mt-1 whitespace-pre-wrap">{{ part.note }}</p>
              </div>
            </div>
          </article>
        </template>
        <template v-else-if="page === 'pick'">
          <div class="sticky top-0 z-10 bg-background pb-2 space-y-2">
            <template v-if="target">
              <p>{{ t('modify.current') }} · {{ label(target.spec) }} × {{ fmtQuantity(target.boxes) }}</p>
              <label>
                <input v-model="keepArea" type="checkbox" />
                {{ t('modify.keepArea') }} · {{ fixedNumber(target.boxes * target.spec.area) }} ㎡
              </label>
            </template>
            <input v-model="query" class="w-full" type="search" :placeholder="t('modify.search')" @input="limit = 36" />
          </div>
          <div class="grid gap-2 sm:grid-cols-2">
            <button
              v-for="s in matches.slice(0, limit)"
              :key="id(s)"
              :disabled="s.available < 1 || !s.area"
              class="flex items-center gap-3 rounded-xl border p-3 text-left hover:border-primary disabled:opacity-40"
              :aria-pressed="!target && selection.has(id(s))"
              :class="{ 'bg-primary/10 border-primary': selection.has(id(s)) }"
              @click="choose(s)"
            >
              <ProductThumbnail :url="s.image" class="size-14" />
              <span>
                <b>{{ label(s) }}</b>
                <br />
                {{ t('modify.stock') }} {{ fmtQuantity(s.available) }} · {{ s.area }} ㎡
                <span v-if="target && keepArea">
                  → {{ Math.ceil((target.boxes * target.spec.area) / s.area - 1e-9) }} {{ t('modify.qty') }}
                </span>
              </span>
            </button>
          </div>
          <Button v-if="matches.length > limit" variant="outline" @click="limit += 36">{{ t('modify.more') }}</Button>
        </template>
        <template v-else-if="page === 'edit'">
          <article
            v-for="r in rows"
            :key="r.key"
            class="space-y-1 rounded-xl border p-2"
            :class="{ 'bg-muted/40': changed(r) }"
          >
            <div class="flex items-center gap-2">
              <ProductThumbnail :url="r.spec.image" class="size-9" />
              <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <strong :class="{ 'line-through': r.removed }">{{ r.spec.model }}</strong>
                <span v-if="changed(r)" class="ml-2 text-xs text-primary">
                  {{ t(r.removed ? 'modify.remove' : r.original ? 'modify.changed' : 'modify.add') }}
                </span>
                <p v-if="changed(r) && r.original" class="text-xs text-muted-foreground">
                  {{ t('modify.before') }} · {{ label(r.original) }} × {{ r.initial }}
                </p>
                <span
                  v-if="!r.removed"
                  class="block text-xs"
                  :class="short(r.spec) ? 'text-destructive' : 'text-muted-foreground'"
                >
                  {{ t(short(r.spec) ? 'modify.short' : 'modify.stock') }} · {{ fmtQuantity(r.spec.available) }}
                </span>
              </div>
              <div class="flex flex-wrap items-center justify-end gap-x-2 text-xs">
                <template v-if="!r.removed">
                  <button class="text-primary" @click="pick(r)">
                    <RefreshCw class="inline size-4" />
                    {{ t('modify.swap') }}
                  </button>
                  <button class="text-destructive" @click="r.original ? (r.removed = true) : undo(r)">
                    <Trash2 class="inline size-4" />
                    {{ t('dispatch.remove') }}
                  </button>
                </template>
                <button v-if="changed(r)" class="text-primary" @click="undo(r)">
                  <Undo2 class="inline size-4" />
                  {{ t('dispatch.undo') }}
                </button>
              </div>
            </div>
            <template v-if="!r.removed">
              <div class="flex flex-wrap items-center gap-1">
                <Select
                  :portal-target="dialog"
                  class="h-9 w-[4.25rem] gap-1 px-2"
                  :model-value="r.spec.stock_level"
                  :options="levels(r)"
                  :aria-label="r.spec.model + ' L'"
                  @update:model-value="changeSpec(r, Number($event))"
                />
                <Select
                  :portal-target="dialog"
                  class="h-9 w-[5.5rem] gap-1 px-2"
                  :model-value="r.spec.color_code"
                  :options="colors(r)"
                  :aria-label="r.spec.model + ' · ' + shadeLabel(r.spec.color_code, t)"
                  @update:model-value="changeSpec(r, r.spec.stock_level, String($event))"
                >
                  <template #option-extra="{ option }">
                    <span class="ml-3 text-xs tabular-nums text-muted-foreground">
                      {{ t('modify.stock') }} · {{ fmtQuantity(option.available) }}
                    </span>
                  </template>
                </Select>
                <div class="flex items-center gap-1">
                  <button :disabled="r.boxes <= 1" @click="r.boxes--">−</button>
                  <input
                    v-model.number="r.boxes"
                    class="w-16 text-center"
                    :aria-label="t('modify.qty')"
                    type="number"
                    inputmode="numeric"
                    min="1"
                    :max="r.spec.available"
                  />
                  <button :disabled="r.boxes >= r.spec.available" @click="r.boxes++">＋</button>
                </div>
                <button
                  v-if="r.spec.pallet"
                  :disabled="r.boxes + r.spec.pallet > r.spec.available"
                  @click="r.boxes += r.spec.pallet"
                >
                  +{{ r.spec.pallet }} · {{ t('modify.pallet') }}
                </button>
                <span class="ml-auto font-semibold tabular-nums">{{ fixedNumber(r.boxes * r.spec.area) }} ㎡</span>
              </div>
            </template>
          </article>
          <p v-if="!active.length">{{ t('modify.invalid') }}</p>
          <p v-if="active.length !== merged.length">{{ t('modify.merge') }}</p>
          <label class="block">
            {{ t('orders.detail.remark') }}
            <textarea v-model="note" maxlength="1000" rows="1" class="mt-1 block w-full" />
          </label>
        </template>
        <template v-else>
          <h3>{{ t('modify.before') }}</h3>
          <div class="rounded-xl bg-muted p-3">
            <p v-for="r in rows.filter((x) => x.original)" :key="r.key">{{ label(r.original!) }} × {{ r.initial }}</p>
            <p>{{ order.remark }}</p>
            <p v-if="visible && order.total_amount != null && order.currency === 'USD'">
              USD {{ fixedNumber(Number(order.total_amount)) }}
            </p>
          </div>
          <h3>{{ t('modify.after') }}</h3>
          <div class="rounded-xl bg-primary/10 p-3">
            <p v-for="m in merged" :key="id(m.spec)">
              {{ label(m.spec) }} × {{ fmtQuantity(m.boxes) }} · {{ fixedNumber(m.boxes * m.spec.area) }} ㎡
            </p>
            <p>{{ note }}</p>
            <p v-if="visible">
              {{ busy ? t('common.loading') : amount == null ? t('pricing.pending') : '≈ USD ' + fixedNumber(amount) }}
            </p>
          </div>
        </template>
      </section>
      <p v-if="error" role="alert" class="p-3 text-destructive">{{ error }}</p>
      <footer v-if="page === 'pick' && !target" class="flex justify-end shrink-0 border-t p-2">
        <Button :disabled="!selection.size" @click="addSelection">{{ t('modify.add') }} · {{ selection.size }}</Button>
      </footer>
      <footer v-if="!history && page !== 'pick'" class="shrink-0 border-t p-2">
        <p
          v-if="['approved', 'pending'].includes(order.parent_review ?? '')"
          class="mb-2 text-xs text-muted-foreground"
        >
          {{ t('dispatch.again') }}
        </p>
        <div class="flex items-center justify-between gap-2">
          <strong>{{ fmtQuantity(total) }} {{ t('modify.qty') }} · {{ fixedNumber(sqm) }} ㎡</strong>
          <Button :disabled="busy || !valid" @click="submit(page === 'edit')">
            {{ t(page === 'edit' ? 'modify.confirm' : 'dispatch.save') }}
          </Button>
        </div>
      </footer>
    </div>
  </dialog>
</template>
<style scoped>
.editor {
  margin: auto;
  width: min(46rem, 96vw);
  height: fit-content;
  max-width: 100%;
  max-height: 90dvh;
  border-radius: 1.4rem;
  padding: 0;
  font-size: 14px;
}
.editor.history-dialog {
  position: fixed;
  inset: 50% auto auto 50%;
  transform: translate(-50%, -50%);
  margin: 0;
  width: min(46rem, calc(100vw - 1.5rem));
  max-height: min(90dvh, calc(100dvh - 2rem));
  overflow: hidden;
}
.history-dialog header {
  flex-shrink: 0;
}
.editor::backdrop {
  background: #071b1966;
  backdrop-filter: blur(5px);
}
.editor :is(input:not([type='checkbox']), textarea) {
  border: 1px solid hsl(var(--border));
  border-radius: 0.75rem;
  background: transparent;
  padding: 0.35rem;
  min-height: 36px;
  max-width: 100%;
}
.editor button {
  min-height: 36px;
  min-width: 32px;
}
.editor button:disabled {
  opacity: 0.45;
}
.editor footer {
  padding-bottom: max(0.5rem, env(safe-area-inset-bottom));
}
@media (max-width: 640px) {
  .editor {
    width: 100%;
    max-height: 100dvh;
    border-radius: 1rem;
  }
  .editor input,
  .editor textarea {
    font-size: 16px;
  }
}
</style>
