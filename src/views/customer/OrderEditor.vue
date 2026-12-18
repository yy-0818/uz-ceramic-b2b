<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Plus, ArrowLeft, X, RefreshCw, Trash2, Undo2, Package } from 'lucide-vue-next'
import type { OrderRow } from '@/composables/useOrders'
import type { EditSnapshot } from '@/types/database'
import { accountRpc } from '@/lib/accountRpc'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { invalidatePages } from '@/lib/pageCache'
import { useI18n } from '@/lib/i18n'
import { productImageUrl } from '@/lib/productImages'
import Button from '@/components/ui/Button.vue'
const props = defineProps<{ order: OrderRow; revision: number; history: boolean; visible: boolean }>()
const emit = defineEmits<{ close: []; submitted: [] }>()
const { t } = useI18n()
type Spec = Awaited<ReturnType<typeof accountRpc<'order_edit_catalog'>>>[number]
type Row = { key: string; spec: Spec; boxes: number; original?: Spec; initial: number; removed: boolean }
const dialog = ref<HTMLDialogElement>()
const catalog = ref<Spec[]>([])
const records = ref<Awaited<ReturnType<typeof accountRpc<'order_edit_history'>>>>([])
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
const label = (s: Spec) => [s.model, 'L' + s.stock_level, s.color_code].join(' · ')
const describe = (lines: EditSnapshot[]) =>
  lines.map((l) => [l.model, 'L' + l.level, l.color, l.boxes + ' ' + t('modify.qty')].join(' · ')).join(' / ')
const matches = computed(() =>
  catalog.value.filter((s) =>
    [s.model, s.category, s.color_code].join(' ').toLowerCase().includes(query.value.trim().toLowerCase()),
  ),
)
const options = (r: Row) => catalog.value.filter((s) => s.product_id === r.spec.product_id)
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
    class="editor bg-background text-foreground"
    :aria-label="t(history ? 'modify.history' : 'dispatch.edit')"
    @cancel.prevent="back"
  >
    <div class="flex h-full flex-col">
      <header class="flex items-center gap-3 border-b p-4">
        <button v-if="page !== 'edit'" :disabled="busy" :aria-label="t('common.cancel')" @click="back">
          <ArrowLeft />
        </button>
        <div class="flex-1">
          <h2 class="text-lg font-semibold">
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
            {{ order.order_no }} · V{{ order.ledger_progress?.revision ?? 0 }}
          </span>
        </div>
        <button v-if="page === 'edit'" :aria-label="t('common.cancel')" @click="back"><X /></button>
      </header>
      <div v-if="leaving" class="flex flex-wrap items-center justify-between p-3 bg-muted">
        <strong>{{ t('modify.leave') }}</strong>
        <Button variant="outline" @click="leaving = false">{{ t('common.cancel') }}</Button>
        <Button @click="emit('close')">{{ t('common.confirm') }}</Button>
      </div>
      <section :key="page" class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5 space-y-3">
        <p v-if="loading">{{ t('common.loading') }}</p>
        <template v-else-if="history">
          <p v-if="!records.length && !error">{{ t('modify.empty') }}</p>
          <article v-for="h in records" :key="h.at" class="rounded-xl border p-3 space-y-2">
            <strong>
              V{{ h.revision }} · {{ t(h.action === 'replace_items' ? 'dispatch.edit' : 'dispatch.' + h.action) }} ·
              {{ t('modify.' + (h.outcome ?? 'pending')) }}
            </strong>
            <p class="text-xs text-muted-foreground">{{ h.actor }} · {{ new Date(h.at).toLocaleString() }}</p>
            <template v-if="h.action === 'edit' || h.action === 'replace_items'">
              <p class="text-muted-foreground">{{ t('modify.before') }} · {{ describe(h.before) }} · {{ h.oldNote }}</p>
              <p>{{ t('modify.after') }} · {{ describe(after(h)) }} · {{ h.note }}</p>
            </template>
          </article>
        </template>
        <template v-else-if="page === 'pick'">
          <div class="sticky top-0 z-10 bg-background pb-2 space-y-2">
            <template v-if="target">
              <p>{{ t('modify.current') }} · {{ label(target.spec) }} × {{ target.boxes }}</p>
              <label>
                <input v-model="keepArea" type="checkbox" />
                {{ t('modify.keepArea') }} · {{ (target.boxes * target.spec.area).toFixed(2) }} ㎡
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
              <img
                v-if="s.image"
                :src="productImageUrl(s.image, 'list') ?? undefined"
                alt=""
                loading="lazy"
                class="size-14 rounded-lg object-cover"
              />
              <Package v-else class="text-muted-foreground" />
              <span>
                <b>{{ label(s) }}</b>
                <br />
                {{ t('modify.stock') }} {{ s.available }} · {{ s.area }} ㎡
                <span v-if="target && keepArea">
                  → {{ Math.ceil((target.boxes * target.spec.area) / s.area - 1e-9) }} {{ t('modify.qty') }}
                </span>
              </span>
            </button>
          </div>
          <Button v-if="matches.length > limit" variant="outline" @click="limit += 36">{{ t('modify.more') }}</Button>
        </template>
        <template v-else-if="page === 'edit'">
          <div class="flex justify-end">
            <Button variant="outline" @click="pick()">
              <Plus class="size-4" />
              {{ t('modify.add') }}
            </Button>
          </div>
          <article
            v-for="r in rows"
            :key="r.key"
            class="space-y-2 rounded-2xl border p-3"
            :class="{ 'bg-muted/40': changed(r) }"
          >
            <div class="flex items-center gap-2">
              <img
                v-if="r.spec.image"
                :src="productImageUrl(r.spec.image, 'list') ?? undefined"
                alt=""
                class="size-11 rounded-lg object-cover"
              />
              <div class="flex-1">
                <strong :class="{ 'line-through': r.removed }">{{ r.spec.model }}</strong>
                <span v-if="changed(r)" class="ml-2 text-xs text-primary">
                  {{ t(r.removed ? 'modify.remove' : r.original ? 'modify.changed' : 'modify.add') }}
                </span>
                <p v-if="changed(r) && r.original" class="text-xs text-muted-foreground">
                  {{ t('modify.before') }} · {{ label(r.original) }} × {{ r.initial }}
                </p>
              </div>
              <button v-if="changed(r)" class="text-primary" @click="undo(r)">
                <Undo2 class="inline size-4" />
                {{ t('dispatch.undo') }}
              </button>
            </div>
            <template v-if="!r.removed">
              <div class="flex flex-wrap items-center gap-2">
                <select
                  :value="r.spec.stock_level"
                  :aria-label="r.spec.model + ' L'"
                  @change="
                    r.spec =
                      options(r).find(
                        (s) => s.stock_level === Number(($event.target as HTMLSelectElement).value) && s.available > 0,
                      ) ?? r.spec
                  "
                >
                  <option
                    v-for="level in new Set(options(r).map((s) => s.stock_level))"
                    :key="level"
                    :value="level"
                    :disabled="!options(r).some((s) => s.stock_level === level && s.available > 0)"
                  >
                    L{{ level }}
                  </option>
                </select>
                <select v-model="r.spec" :aria-label="r.spec.model + ' · ' + r.spec.color_code">
                  <option
                    v-for="s in options(r).filter((s) => s.stock_level === r.spec.stock_level)"
                    :key="id(s)"
                    :value="s"
                    :disabled="s.available < 1"
                  >
                    {{ s.color_code }}
                  </option>
                </select>
                <div class="flex items-center gap-1">
                  <button :disabled="r.boxes <= 1" @click="r.boxes--">−</button>
                  <input
                    v-model.number="r.boxes"
                    class="w-20 text-center"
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
                <span class="ml-auto font-semibold tabular-nums">{{ (r.boxes * r.spec.area).toFixed(2) }} ㎡</span>
              </div>
              <div class="flex items-center gap-3 text-sm">
                <span class="flex-1" :class="short(r.spec) ? 'text-destructive' : 'text-muted-foreground'">
                  {{ t(short(r.spec) ? 'modify.short' : 'modify.stock') }} · {{ r.spec.available }}
                </span>
                <button class="text-primary" @click="pick(r)">
                  <RefreshCw class="inline size-4" />
                  {{ t('modify.swap') }}
                </button>
                <button class="text-destructive" @click="r.original ? (r.removed = true) : undo(r)">
                  <Trash2 class="inline size-4" />
                  {{ t('dispatch.remove') }}
                </button>
              </div>
            </template>
          </article>
          <p v-if="!active.length">{{ t('modify.invalid') }}</p>
          <p v-if="active.length !== merged.length">{{ t('modify.merge') }}</p>
          <label class="block">
            {{ t('orders.detail.remark') }}
            <textarea v-model="note" maxlength="1000" class="mt-2 block w-full" />
          </label>
        </template>
        <template v-else>
          <h3>{{ t('modify.before') }}</h3>
          <div class="rounded-xl bg-muted p-3">
            <p v-for="r in rows.filter((x) => x.original)" :key="r.key">{{ label(r.original!) }} × {{ r.initial }}</p>
            <p>{{ order.remark }}</p>
            <p v-if="visible && order.total_amount != null && order.currency === 'USD'">
              USD {{ Number(order.total_amount).toFixed(2) }}
            </p>
          </div>
          <h3>{{ t('modify.after') }}</h3>
          <div class="rounded-xl bg-primary/10 p-3">
            <p v-for="m in merged" :key="id(m.spec)">
              {{ label(m.spec) }} × {{ m.boxes }} · {{ (m.boxes * m.spec.area).toFixed(2) }} ㎡
            </p>
            <p>{{ note }}</p>
            <p v-if="visible">
              {{ busy ? t('common.loading') : amount == null ? t('pricing.pending') : '≈ USD ' + amount.toFixed(2) }}
            </p>
          </div>
        </template>
      </section>
      <p v-if="error" role="alert" class="p-3 text-destructive">{{ error }}</p>
      <footer v-if="page === 'pick' && !target" class="flex justify-end border-t p-3">
        <Button :disabled="!selection.size" @click="addSelection">{{ t('modify.add') }} · {{ selection.size }}</Button>
      </footer>
      <footer v-if="!history && page !== 'pick'" class="border-t p-3">
        <p
          v-if="['approved', 'pending'].includes(order.parent_review ?? '')"
          class="mb-2 text-xs text-muted-foreground"
        >
          {{ t('dispatch.again') }}
        </p>
        <div class="flex items-center justify-between gap-2">
          <strong>{{ total }} {{ t('modify.qty') }} · {{ sqm.toFixed(2) }} ㎡</strong>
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
  height: min(48rem, 90dvh);
  max-width: 100%;
  max-height: 100dvh;
  border-radius: 1.4rem;
  padding: 0;
  font-size: 14px;
}
.editor::backdrop {
  background: #071b1966;
  backdrop-filter: blur(5px);
}
.editor :is(select, input:not([type='checkbox']), textarea) {
  border: 1px solid hsl(var(--border));
  border-radius: 0.75rem;
  background: transparent;
  padding: 0.55rem;
  min-height: 40px;
  max-width: 100%;
}
.editor button {
  min-height: 40px;
  min-width: 32px;
}
.editor button:disabled {
  opacity: 0.45;
}
.editor footer {
  padding-bottom: max(0.85rem, env(safe-area-inset-bottom));
}
@media (max-width: 640px) {
  .editor {
    width: 100%;
    height: 100dvh;
    border-radius: 0;
  }
  .editor input,
  .editor select,
  .editor textarea {
    font-size: 16px;
  }
}
</style>
