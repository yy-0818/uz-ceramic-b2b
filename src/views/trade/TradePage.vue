<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core'
import MobileActions from '@/components/ui/MobileActions.vue'
import { productImageUrl } from '@/lib/productImages'
import ProgressivePhoto from '@/components/product/ProgressivePhoto.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import SuggestionInput from '@/components/ui/SuggestionInput.vue'
import { onPageRefresh } from '@/composables/usePageRefresh'
import { take } from '@/lib/purchaseArchive'
import Select from '@/components/ui/Select.vue'
import PurchaseTour from './PurchaseTour.vue'
import { useSales } from './access'
import { sharedShowroom } from '@/lib/sharedShowroom'
const sales = useSales()
import { ref, computed, shallowRef, onMounted, watch, onBeforeUnmount, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Plus,
  ClipboardList,
  CircleHelp,
  Truck,
  History,
  Search,
  ShoppingCart,
  Star,
  Trash2,
  Copy,
  RefreshCw,
  Store,
  Files,
  FileText,
  ArrowUpRight,
  ChevronDown,
  Check,
  Ellipsis,
  PackageOpen,
  Upload,
  Link2,
  BookOpen,
  Send,
} from 'lucide-vue-next'
import { useI18n, localeOptions } from '@/lib/i18n'
import { useAuth } from '@/composables/useAuth'
import { useOrders } from '@/composables/useOrders'
import { useCart, cartRevision } from '@/composables/useCart'
import { useProducts, type ProductWithColors as Product } from '@/composables/useProducts'
import { supabase } from '@/lib/supabase'
import { allows } from '@/lib/staffPermissions'
import { fits, sizeOf } from '@/components/finder/tools'
import {
  line,
  documentOf,
  emptyBook,
  parse,
  resolve,
  splitLoad,
  project,
  total,
  money,
  type Doc,
  type Line,
  type Book,
  type Link,
  type Unit,
  type Snapshot,
} from './model'
import { excel, readSheet } from './sheets'
import { useTradeWords } from './words'
import Offer from './Offer.vue'
const uuid = () => crypto.randomUUID()
const route = useRoute(),
  router = useRouter(),
  sell = route.path === '/sales',
  kind = sell ? 'sell' : 'buy',
  w = useTradeWords(),
  { locale } = useI18n()
const { appUser, account } = useAuth(),
  user = appUser.value!,
  uid = user.id,
  cart = useCart(),
  orders = useOrders(() => !!account.value?.parent_id)
const customer = user.role !== 'admin',
  mayBuy = allows(user, 'catalog') && allows(user, 'checkout')
const { fetchCatalogSummary, fetchCatalogDetails } = useProducts()
const book = ref<Book>(emptyBook()),
  id = ref(''),
  rev = ref(0),
  scope = ref(''),
  links = ref<Link[]>([]),
  main = ref(false),
  children = ref<{ id: string; name: string; allowed: boolean }[]>([])
const catalog = shallowRef<Product[]>([]),
  details = shallowRef<Product[]>([]),
  loading = ref(true),
  busy = ref(false),
  denied = ref(false),
  conflict = ref(false),
  dirty = ref(false),
  message = ref(''),
  cartAdded = ref(false)
const modal = ref<HTMLDialogElement>(),
  panel = ref(''),
  raw = ref(''),
  unit = ref<Unit>('box'),
  grade = ref<1 | 2>(1),
  q = ref(''),
  marks = ref<string[]>([]),
  picked = ref<string[]>([]),
  factor = ref(100),
  selected = ref<string[]>([]),
  preview = ref<Snapshot>(),
  protect = ref(false),
  rule = ref(''),
  kg = ref(0),
  listName = ref(''),
  adjust = ref<'margin' | 'markup' | 'fixed'>('markup'),
  pct = ref(25)
const current = computed(() => book.value.docs.find((x) => x.id === id.value)!),
  D = current
const uidKey = () => ['tp:trade:2', uid, scope.value, kind].join(':')
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
let alive = true,
  timer: ReturnType<typeof setTimeout> | undefined,
  version = 0
function cache() {
  if (loading.value || !scope.value) return
  try {
    ;(sell ? sessionStorage : localStorage).setItem(
      uidKey(),
      JSON.stringify({ rev: rev.value, body: book.value, id: id.value, dirty: dirty.value }),
    )
  } catch {
    message.value = w('error')
  }
}
onBeforeUnmount(() => {
  alive = false
  clearTimeout(timer)
  cache()
})
const api = async (op: string, arg: Record<string, unknown> = {}, k = kind) => {
  const { data, error } = await (supabase as any).rpc('trade_book', { k, op, arg: { scope: scope.value, ...arg } })
  if (!alive || appUser.value?.id !== uid) throw Error('DENIED')
  if (error || data == null) throw Error(error?.message || 'ERROR')
  return data
}
function report(e: unknown) {
  const text = String(e)
  if (text.includes('CONFLICT')) conflict.value = true
  if (text.includes('DENIED')) {
    denied.value = true
    modal.value?.close()
  }
  message.value = w(
    text.includes('CONFLICT')
      ? 'conflict'
      : text.includes('DENIED')
        ? 'denied'
        : text.includes('WEIGHT')
          ? 'unknown'
          : 'error',
  )
}
async function run(fn: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    await fn()
  } catch (e) {
    report(e)
  } finally {
    busy.value = false
  }
}
async function persist() {
  if (conflict.value) throw Error('CONFLICT')
  const before = JSON.stringify(book.value)
  rev.value = await api('save', { rev: rev.value, body: clone(book.value) })
  if (JSON.stringify(book.value) === before) dirty.value = false
  cache()
}
watch(
  book,
  () => {
    if (loading.value) return
    dirty.value = true
    clearTimeout(timer)
    timer = setTimeout(cache, 200)
  },
  { deep: true, flush: 'sync' },
)
function create(title?: string, lines: Line[] = []) {
  const d = documentOf(title || w(sell ? 'quote' : 'draft') + ' ' + (book.value.docs.length + 1))
  d.language = locale.value
  d.lines = lines
  book.value.docs.unshift(d)
  choose(d.id)
}
function choose(key: string) {
  id.value = key
  selected.value = []
  cartAdded.value = false
  message.value = ''
  cache()
}
async function load(recover: 'auto' | 'copy' | 'reload' = 'auto') {
  loading.value = true
  denied.value = false
  message.value = ''
  try {
    const data = await api('read')
    if (!data.scope) throw Error('DENIED')
    scope.value = data.scope
    main.value = !!data.main
    rev.value = data.rev
    links.value = data.links || []
    children.value = data.children || []
    catalog.value = await fetchCatalogSummary()
    let cached: { body: Book; rev: number; dirty: boolean; id: string } | undefined
    try {
      cached = JSON.parse((sell ? sessionStorage : localStorage).getItem(uidKey()) || 'null')
    } catch {
      /* storage disabled */
    }
    const original = book.value
    book.value = data.body || emptyBook()
    conflict.value = false
    dirty.value = false
    if (recover === 'auto' && cached?.dirty) {
      book.value = cached.body
      dirty.value = true
      conflict.value = cached.rev !== data.rev
      rev.value = cached.rev
      message.value = w(conflict.value ? 'conflict' : 'local')
    }
    if (recover === 'copy') {
      for (const d of original.docs.filter(
        (x) => !book.value.docs.some((y) => y.id === x.id && JSON.stringify(y) === JSON.stringify(x)),
      ))
        book.value.docs.unshift({ ...d, id: crypto.randomUUID(), title: d.title + ' · ' + w('copy') })
      dirty.value = true
    }
    const chosen =
      book.value.docs.find((x) => x.id === (route.query.doc || cached?.id)) ||
      book.value.docs.find((x) => !x.archived) ||
      book.value.docs[0]
    if (chosen) id.value = chosen.id
    else create()
    loading.value = false
    if (recover === 'auto' && !conflict.value) {
      if (!sell && route.query.repeat && mayBuy && allows(user, 'orders') && appUser.value?.id === uid) {
        const imported = take(JSON.stringify([uid, user.account_id, user.role]), route.query.repeat)
        if (imported) {
          create(w('draft') + ' · ' + imported.title, imported.lines)
          message.value = w('addedDraft')
        } else message.value = w('invalid')
        await router.replace(route.path)
      }
      const ids = String(route.query.pick || '')
        .split(',')
        .filter(Boolean)
      if (ids.length) {
        const added = catalog.value.filter((p) => ids.includes(p.product_id)).map((p) => line(p.model))
        if (added.length) {
          if (!chosen) book.value.docs = []
          create(w(sell ? 'quote' : 'draft') + ' · ' + added[0]!.model, added)
          if (sell && route.query.album) {
            D.value.type = 'album'
            D.value.hidden = true
            const scene = sharedShowroom(route.query.scene)
            if (scene) D.value.scene = JSON.stringify({ ...scene, floor: 'main', wall: scene.wall ? 'accent' : '' })
          }
        }
        await router.replace(route.path)
      }
      if (sell && route.query.tool === 'link') open('link')
      if (route.query.tool === 'paste') open('paste')
    }
    await refresh()
    cache()
  } catch (e) {
    report(e)
    loading.value = false
    if (!D.value) denied.value = true
  }
}
onMounted(async () => {
  await load()
  if (
    !alive ||
    !directVisit ||
    route.path !== '/purchase' ||
    !D.value ||
    D.value.lines.length ||
    panel.value ||
    message.value ||
    denied.value ||
    (dirty.value && rev.value > 0)
  )
    return
  try {
    tour.value = localStorage.getItem(tourKey) !== 'seen'
  } catch {
    /* Keep manual tour available */
  }
})
const byModel = computed(() => {
  const map = new Map<string, Product>(),
    ambiguous = new Set<string>()
  for (const p of catalog.value) {
    const k = p.model.toUpperCase()
    if (map.has(k)) ambiguous.add(k)
    map.set(k, { ...p, colors: [] })
  }
  for (const p of details.value) map.set(p.model.toUpperCase(), p)
  ambiguous.forEach((k) => map.delete(k))
  return map
})
async function refresh() {
  const gen = ++version
  const names = new Set(D.value?.lines.map((l) => l.model.toUpperCase().trim()))
  const ids = catalog.value.filter((p) => names.has(p.model.toUpperCase())).map((p) => p.product_id)
  const updated = ids.length ? await fetchCatalogDetails(ids) : []
  if (gen !== version || !alive) return false
  details.value = updated.filter((p) => ids.includes(p.product_id))
  return true
}
watch(
  () => D.value?.lines.map((l) => l.model).join('|'),
  () => {
    if (!loading.value && D.value) refresh().catch(report)
  },
)
const rows = computed(() =>
  resolve(D.value.lines, byModel.value, sell ? [] : cart.items.value, D.value.loss, book.value.weights),
)
const grades = [
  { value: 1, label: 'L1' },
  { value: 2, label: 'L2' },
] as const
const units = computed(
  () =>
    [
      { value: 'box', label: w('boxes') },
      { value: 'm2', label: '㎡' },
      { value: 'pallet', label: w('pallet') },
    ] as const,
)
function shadeOptions(r: (typeof rows.value)[number]) {
  const options = new Map<string, string>()
  options.set('', sell ? w('shade') : w('suggest') + (r.best ? ' ' + r.best.color_code : ''))
  if (r.l.shade) options.set(r.l.shade, r.l.shade + ' · 0')
  for (const o of r.options) if (o.color_code) options.set(o.color_code, o.color_code + ' · ' + o.left)
  return Array.from(options, ([value, label]) => ({ value, label }))
}
const boxes = computed(() => rows.value.reduce((n, x) => n + x.boxes, 0))
const area = computed(() => rows.value.reduce((n, x) => n + x.area, 0))
const vehicle = computed(() => book.value.trucks.find((t) => t.name === D.value.truck))
const capacity = computed(() =>
  vehicle.value ? vehicle.value.capacity - vehicle.value.reserve - vehicle.value.packing : 0,
)
const mass = computed(() => rows.value.reduce((n, x) => n + x.kg, 0))
const unknown = computed(() => rows.value.filter((r) => !r.kg).length)
const quote = computed(() => D.value.type === 'quote')
const amount = computed(() =>
  total(
    rows.value.map((r) => ({ area: r.area, price: r.l.price })),
    D.value.discount,
    D.value.delivery,
  ),
)
const profit = computed(() => money(amount.value - rows.value.reduce((n, r) => n + money((r.l.cost || 0) * r.area), 0)))
const validPrice = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 1e12
const priced = computed(() => rows.value.every((x) => validPrice(x.l.price)))
const valid = computed(
  () =>
    !!D.value.title.trim() &&
    rows.value.length > 0 &&
    rows.value.length <= 100 &&
    rows.value.every((r) => r.p && (!quote.value || r.area > 0)) &&
    (D.value.hidden ||
      priced.value ||
      (!quote.value && rows.value.every((r) => r.l.price === null || validPrice(r.l.price)))) &&
    (!quote.value || [D.value.delivery, D.value.discount, amount.value].every(validPrice)),
)
const fmt = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 }).format(v).replaceAll(',', ' ')
const matches = computed(() =>
  catalog.value
    .filter((p) => (panel.value !== 'collection' || marks.value.includes(p.product_id)) && fits(p, q.value))
    .slice(0, 60),
)
const past = computed(() =>
  orders.items.value.filter(
    (o) =>
      ['accounted', 'audited', 'shipped'].includes(o.ledger_progress?.status || o.status) &&
      o.parent_review !== 'rejected' &&
      o.parent_review !== 'cancelled',
  ),
)
const prior = computed(() =>
  past.value
    .flatMap((o) =>
      (o.items || []).map((x) => ({
        ...x,
        number: o.order_no,
        model: x.product?.model || catalog.value.find((p) => p.product_id === x.product_id)?.model || '',
      })),
    )
    .filter((x) => x.model),
)
const frequent = computed(() => {
  const counts = new Map<string, number>()
  for (const x of prior.value) counts.set(x.model, (counts.get(x.model) || 0) + x.boxes)
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8)
})
const checked = ref(''),
  reviewing = computed(() =>
    selected.value.length
      ? resolve(
          D.value.lines.filter((l) => selected.value.includes(l.id)),
          byModel.value,
          cart.items.value,
          D.value.loss,
          book.value.weights,
        )
      : rows.value,
  ),
  eligible = computed(() => reviewing.value.filter((r) => r.ok))
const fingerprint = () =>
  JSON.stringify([
    cartRevision(),
    eligible.value.map((r) => [r.l.id, r.p?.product_id, r.boxes, r.rate, r.best?.color_code, r.available]),
  ])
function open(name: string) {
  message.value = ''
  panel.value = name
  q.value = ''
  picked.value = []
  if (name === 'preview') {
    if (!valid.value) {
      message.value = w('invalid')
      return
    }
    preview.value = project(D.value, book.value, rows.value)
  }
  modal.value?.showModal()
  if (name === 'history')
    void run(async () => {
      await orders.fetchByStatus(undefined, 'first')
      if (orders.error.value) throw Error()
    })
  if (name === 'collection')
    void run(async () => {
      const { data, error } = await (supabase as any)
        .from('customer_bookmarks')
        .select('product_id')
        .eq('user_id', uid)
        .eq('grade', 0)
      if (error) throw error
      marks.value = data.map((x: any) => x.product_id)
    })
}
function close() {
  modal.value?.close()
}
function append(lines: Line[]) {
  if (!lines.length || D.value.lines.length + lines.length > 500) {
    message.value = w('invalid')
    return
  }
  D.value.lines.push(...lines)
  close()
  cartAdded.value = false
  raw.value = ''
}
function importText() {
  try {
    append(parse(raw.value, grade.value, unit.value))
  } catch {
    message.value = w('invalid')
  }
}
function importCart() {
  create(
    w('cart') + ' · ' + new Date().toLocaleDateString(),
    cart.items.value.map((c) => line(c.model, c.boxes, c.stock_level, c.color_code)),
  )
  close()
}
function duplicate(d: Doc) {
  const copy = clone(d)
  Object.assign(copy, documentOf(d.title + ' · ' + w('copy')), {
    ...clone(d),
    title: d.title + ' · ' + w('copy'),
    id: crypto.randomUUID(),
    number: documentOf('').number,
    archived: false,
    template: false,
  })
  book.value.docs.unshift(copy)
  choose(copy.id)
  close()
}
function move() {
  const chosen = D.value.lines.filter((l) => selected.value.includes(l.id))
  D.value.lines = D.value.lines.filter((l) => !selected.value.includes(l.id))
  create(D.value.title + ' · ' + w('split'), chosen)
  close()
}
function remove() {
  // eslint-disable-next-line no-alert -- require explicit confirmation before permanently deleting a draft
  if (!window.confirm(w('confirmDelete'))) return
  book.value.docs = book.value.docs.filter((x) => x.id !== id.value)
  if (book.value.docs.length) choose(book.value.docs[0]!.id)
  else create()
  close()
}
function split() {
  try {
    const loads = splitLoad(rows.value, capacity.value),
      title = D.value.title,
      truck = D.value.truck
    loads.forEach((lines, i) => {
      create(title + ' · ' + (i + 1) + '/' + loads.length, lines)
      D.value.truck = truck
    })
    close()
    message.value = w('addedDraft')
  } catch (e) {
    report(e)
  }
}
async function check() {
  if (!(await refresh())) return
  checked.value = fingerprint()
  open('review')
}
async function commit() {
  const prior = checked.value
  await api('access')
  if (!(await refresh())) return
  if (prior !== fingerprint() || !cartRevision()) {
    message.value = w('changed')
    checked.value = fingerprint()
    return
  }
  if (!eligible.value.length || !mayBuy) return
  cart.addLines(
    eligible.value.map((r) => ({
      product_id: r.p!.product_id,
      model: r.p!.model,
      stock_level: r.l.level,
      color_code: r.best!.color_code,
      boxes: r.boxes,
      conversion_rate: r.rate,
    })),
  )
  cartAdded.value = true
  close()
  message.value = w('added')
}
const origin = location.origin
function url(l: Link) {
  return origin + '/offer#' + l.token
}
async function publish() {
  if (!preview.value || !valid.value || conflict.value) return
  await persist()
  const l = await api('publish', {
    doc: id.value,
    rev: rev.value,
    snapshot: preview.value,
    days: D.value.days,
    protect: protect.value,
  })
  links.value.forEach((x) => {
    if (x.doc === id.value) x.stopped = true
  })
  links.value.unshift(l)
  panel.value = 'link'
}
// A conversion appends one document. Preserve unsaved edits to other documents
// only when the local copy was based on exactly the revision we appended to.
async function appendRemote(
  target: 'buy' | 'sell',
  data: { scope: string; rev: number; body?: Book },
  doc: ReturnType<typeof documentOf>,
) {
  const next = data.body || emptyBook()
  next.docs.unshift(doc)
  const revision = await api('save', { scope: data.scope, rev: data.rev, body: next }, target)
  try {
    const storage = target === 'buy' ? localStorage : sessionStorage
    const key = ['tp:trade:2', uid, data.scope, target].join(':')
    const local = JSON.parse(storage.getItem(key) || 'null')
    if (local?.dirty && local.rev === data.rev) {
      local.body.docs.unshift(doc)
      local.rev = revision
      storage.setItem(key, JSON.stringify(local))
    }
  } catch {
    /* Keep the original local draft and let the conflict dialog handle recovery. */
  }
}
async function toSale() {
  await persist()
  const data = await api('read', {}, 'sell')
  const draft = documentOf(w('quote') + ' · ' + D.value.lines[0]!.model)
  draft.loss = D.value.loss
  draft.lines = D.value.lines.map((l) => ({ ...line(l.model, l.amount, l.level, l.shade), unit: l.unit }))
  await appendRemote('sell', data, draft)
  await router.push({ path: '/sales', query: { doc: draft.id } })
}
async function convert() {
  if (!mayBuy || !valid.value) return
  await persist()
  const data = await api('read', {}, 'buy')
  const purchase: Book = data.body || emptyBook()
  const d = documentOf(D.value.number)
  d.source = D.value.id
  if (purchase.docs.some((x) => x.source === d.source)) {
    message.value = w('addedDraft')
    return
  }
  d.lines = rows.value.map((r) => line(r.l.model, r.boxes, r.l.level, r.l.shade))
  if (d.lines.some((l) => !l.amount)) throw Error()
  await appendRemote('buy', data, d)
  await router.push({ path: '/purchase', query: { doc: d.id } })
}
function applyPricing() {
  if (!validPrice(pct.value) || (adjust.value === 'margin' && pct.value >= 100)) return
  for (const l of D.value.lines)
    if (validPrice(l.cost)) {
      const n = l.cost!
      l.price = money(
        adjust.value === 'fixed'
          ? n + pct.value
          : adjust.value === 'margin'
            ? n / (1 - pct.value / 100)
            : n * (1 + pct.value / 100),
      )
    }
}
function logo(file?: File) {
  if (!file || file.size > 180000 || !['image/png', 'image/webp', 'image/jpeg'].includes(file.type)) {
    message.value = w('invalid')
    return
  }
  const reader = new FileReader()
  reader.onload = () => (book.value.logo = String(reader.result))
  reader.readAsDataURL(file)
}
const linkLive = (l: Link) => !l.stopped && Date.parse(l.expires) > Date.now()
const sampleList = computed(() => 'A60F101 L1 D8 20 ' + w('boxes') + '\nB12P702 180 m2')
const tradeRoot = ref<HTMLElement>()
const tour = ref(false)
const tourKey = 'tp:purchase-tour:v1:' + uid
const directVisit = !sell && !Object.keys(route.query).length
function finishTour(fill: boolean) {
  tour.value = false
  try {
    localStorage.setItem(tourKey, 'seen')
  } catch {
    /* Private browsing */
  }
  if (fill && !raw.value.trim()) nextTick(tryList)
}
watch(
  () => route.fullPath,
  () => {
    tour.value = false
  },
)
function tryList() {
  if (!raw.value.trim()) raw.value = sampleList.value
  if (panel.value !== 'paste') open('paste')
  nextTick(() => modal.value?.querySelector('textarea')?.focus())
}
const mobile = useMediaQuery('(max-width: 767px)')
const quickActions = ['paste', 'search', ...(customer ? ['collection'] : [])]
const moreActions = computed(() => [
  ...(!sell && allows(user, 'orders') ? ['history'] : []),
  ...(sell ? ['brand', 'link'] : ['truck']),
])
const actions = computed(() => (mobile.value ? quickActions : [...quickActions, ...moreActions.value]))
const icons: Record<string, any> = {
  paste: ClipboardList,
  search: Search,
  collection: Star,
  history: History,
  brand: Store,
  link: Link2,
  truck: Truck,
}
const label = (k: string) => w(k as Parameters<typeof w>[0])
const fileEvent = (e: Event) => (e.target as HTMLInputElement).files?.[0]
async function fileImport(e: Event) {
  const f = fileEvent(e)
  if (f) raw.value = await readSheet(f)
}
async function clipboard(s: string) {
  await navigator.clipboard.writeText(s)
  message.value = w('copy') + ' ✓'
}
function changeCurrency(currency?: string) {
  if (!currency || currency === D.value.currency) return
  if (D.value.discount || D.value.delivery || D.value.lines.some((l) => l.price != null || l.cost != null)) {
    // eslint-disable-next-line no-alert -- avoid discarding manually entered pricing
    if (!window.confirm(w('resetPrices'))) return
  }
  D.value.currency = currency
  D.value.lines.forEach((l) => {
    l.price = null
    l.cost = null
  })
  D.value.discount = D.value.delivery = 0
}
const salesDrafts = computed(() => links.value.filter((l) => linkLive(l) && l.response).length)
const drawerTitle = computed(() => label(panel.value || 'drafts'))
const hasStock = computed(() => rows.value.filter((r) => !r.ok).length)
const modelOptions = computed(() => catalog.value.map((x) => x.model))
function newDoc() {
  create()
  close()
  nextTick(() => document.getElementById('documentTitle')?.focus())
}

const pullEnabled = onPageRefresh(
  async () => {
    const [data, products] = await Promise.all([api('read'), fetchCatalogSummary(true)])
    if (!alive || data.scope !== scope.value || busy.value || loading.value) return false
    catalog.value = products
    links.value = data.links || []
    children.value = data.children || []
    main.value = !!data.main
    // Never replay import actions or replace an edited draft on a pull.
    if (data.rev !== rev.value) {
      if (dirty.value || conflict.value) {
        report(Error('CONFLICT'))
        return false
      }
      const next = data.body as Book | undefined
      if (!next?.docs.some((d) => d.id === id.value)) return false
      loading.value = true
      book.value = next
      rev.value = data.rev
      // Flush the model watcher while loading, then run one stock read below.
      await nextTick()
      loading.value = false
      cache()
    }
    return refresh()
  },
  {
    when: () => !!D.value && !denied.value && !panel.value && !tour.value,
    busy: () => busy.value || loading.value,
  },
)
</script>
<template>
  <section ref="tradeRoot" class="trade" :class="{ sales: sell }">
    <div v-if="loading && mobile" role="status" :aria-label="w('loading')" class="min-w-0 space-y-3">
      <div class="bar">
        <Skeleton class="h-11 w-1/4 rounded-xl" />
        <Skeleton v-if="!sell" class="ml-auto size-11 rounded-xl" />
        <Skeleton class="size-11 rounded-xl" :class="sell ? 'ml-auto' : ''" />
        <Skeleton class="h-11 w-1/5 rounded-xl" />
      </div>
      <div class="card space-y-2 p-2.5">
        <div class="flex items-center gap-2">
          <Skeleton class="h-9 min-w-0 flex-1" />
          <Skeleton class="size-9 rounded-full" />
        </div>
        <Skeleton v-if="sell" class="h-11" />
        <div class="flex gap-1.5"><Skeleton v-for="i in 3" :key="i" class="h-11 flex-1 rounded-xl" /></div>
        <Skeleton class="h-20 rounded-xl" />
        <div class="space-y-3 border-t py-3">
          <Skeleton class="h-5 w-1/3" />
          <Skeleton class="h-11 rounded-xl" />
          <div class="grid grid-cols-2 gap-2"><Skeleton v-for="i in 2" :key="i" class="h-11 rounded-xl" /></div>
        </div>
      </div>
    </div>
    <div v-else-if="loading" class="card loading-state" role="status">
      <span class="sr-only">{{ w('loading') }}</span>
      <div aria-hidden="true" class="skeleton">
        <i class="loading-placeholder bg-muted" />
        <i class="loading-placeholder bg-muted" />
        <i class="loading-placeholder bg-muted" />
        <i class="loading-placeholder bg-muted" />
      </div>
    </div>
    <div v-else-if="denied || !D" class="card p-8">
      {{ message || w('denied') }}
      <button @click="load()">{{ w('refresh') }}</button>
    </div>
    <template v-else>
      <header class="bar">
        <button class="outlined" @click="open('drafts')">
          <Files />
          <span class="max-sm:sr-only">{{ w('drafts') }}</span>
          {{ book.docs.length }}
          <ChevronDown />
        </button>
        <button v-if="!mobile" @click="newDoc">
          <Plus />
          <span class="max-sm:sr-only">{{ w('new') }}</span>
        </button>
        <span class="grow" />
        <button
          :aria-label="w('cart') + ' · ' + cart.totalBoxes()"
          v-if="!sell"
          :disabled="!cart.items.value.length"
          @click="open('cart')"
        >
          <ShoppingCart />
          {{ cart.totalBoxes() }}
        </button>
        <div v-if="mobile" class="relative">
          <MobileActions>
            <button @click="newDoc">
              <Plus />
              {{ w('new') }}
            </button>
            <button v-for="a in moreActions" :key="a" @click="open(a)">
              <component :is="icons[a]" />
              {{ label(a) }}
              <b v-if="a === 'link' && salesDrafts">{{ salesDrafts }}</b>
            </button>
          </MobileActions>
          <span
            v-if="sell && salesDrafts"
            class="pointer-events-none absolute right-1 top-1 size-2 rounded-full bg-primary"
          />
        </div>
        <button v-else class="outlined" @click="open('more')" :aria-label="w('more')"><Ellipsis /></button>
        <button
          :class="dirty || !rev ? 'primary' : 'outlined'"
          :aria-busy="busy"
          :disabled="busy || conflict || (!dirty && !!rev)"
          @click="run(persist)"
        >
          <Check />
          {{ dirty || !rev ? w('save') : w('saved') }}
        </button>
      </header>
      <div v-if="message || conflict" class="notice" role="status">
        {{ conflict ? w('conflict') : message }}
        <template v-if="conflict">
          <button @click="load('copy')">{{ w('copy') }}</button>
          <button @click="load('reload')">{{ w('sync') }}</button>
        </template>
        <RouterLink v-if="cartAdded" to="/checkout">{{ w('checkout') }} →</RouterLink>
      </div>
      <div class="layout" :class="{ solo: !sell && book.docs.filter((d) => !d.archived).length < 2 }">
        <aside class="rail card">
          <b>{{ w('drafts') }}</b>
          <button
            v-for="d in book.docs.filter((x) => !x.archived)"
            :key="d.id"
            :aria-pressed="d.id === id"
            @click="choose(d.id)"
          >
            <FileText />
            <span>
              {{ d.title }}
              <small>
                {{ d.lines.length }} {{ w('lines') }} ·
                {{ d.template ? w('template') : sell ? label(d.type) : w('buy') }}
              </small>
            </span>
          </button>
        </aside>
        <div class="editor">
          <section class="document" :class="{ card: sell }">
            <div class="kicker">
              <span v-if="sell">{{ D.number }}</span>
              <input
                v-else
                data-tour="draft"
                id="documentTitle"
                class="title"
                v-model="D.title"
                maxlength="70"
                :aria-label="w('name')"
              />
              <span v-if="D.archived">{{ w('archive') }}</span>
              <button v-if="!sell" class="guide-btn" :title="w('guide')" :aria-label="w('guide')" @click="tour = true">
                <CircleHelp />
                <span class="hidden sm:inline">{{ w('guide') }}</span>
              </button>
              <button v-if="!sell && !pullEnabled" @click="run(refresh)" :aria-label="w('refresh')">
                <RefreshCw />
              </button>
              <Select
                v-if="sell"
                class="trade-select"
                v-model="D.type"
                @update:model-value="(value) => (D.hidden = value === 'album')"
                :aria-label="w('quote')"
                :options="(['quote', 'album'] as const).map((value) => ({ value, label: w(value) }))"
              />
            </div>
            <input
              v-if="sell"
              id="documentTitle"
              class="title"
              v-model="D.title"
              maxlength="70"
              :aria-label="w('name')"
            />
            <div v-if="sell" class="inline">
              <SuggestionInput
                class="grow"
                v-model="D.customer"
                :label="w('client')"
                :options="book.contacts"
                :maxlength="80"
              />
              <Select
                class="trade-select"
                :model-value="D.currency"
                @update:model-value="changeCurrency"
                aria-label="Currency"
                :options="['UZS', 'USD'].map((value) => ({ value, label: value }))"
              />
              <Select
                class="trade-select"
                v-model="D.days"
                :aria-label="w('expires')"
                :options="[1, 3, 7, 30].map((value) => ({ value, label: value + ' ' + w('days') }))"
              />
            </div>
            <div class="actions">
              <button v-for="a in actions" :data-tour="a" :key="a" @click="open(a)">
                <component :is="icons[a]" />
                {{ label(a) }}
                <b v-if="a === 'link' && salesDrafts">{{ salesDrafts }}</b>
              </button>
            </div>
          </section>
          <PurchaseTour
            v-if="tour && tradeRoot && !sell"
            :root="tradeRoot"
            :sample="sampleList"
            :can-fill="!raw.trim()"
            @finish="finishTour"
          />
          <section v-if="sell || rows.length" class="card lines">
            <div v-if="rows.length" class="bar px-3 py-2">
              <label>
                <input
                  type="checkbox"
                  :checked="!!D.lines.length && selected.length === D.lines.length"
                  @change="selected = selected.length === D.lines.length ? [] : D.lines.map((l) => l.id)"
                />
                {{ D.lines.length }} {{ w('lines') }}
              </label>
              <span class="grow" />
              <button v-if="selected.length" @click="move">{{ w('split') }}</button>
              <button v-else-if="rows.length > 4" @click="open('search')">
                <Plus />
                {{ w('add') }}
              </button>
            </div>
            <div v-if="!rows.length" class="empty">
              <PackageOpen :size="42" />
              <p>{{ w('empty') }}</p>
            </div>
            <article v-for="r in rows" :key="r.l.id">
              <div class="bar">
                <input type="checkbox" v-model="selected" :value="r.l.id" :aria-label="w('select') + ' ' + r.l.model" />
                <span v-if="r.p?.image_url" class="photo">
                  <ProgressivePhoto
                    :src="productImageUrl(r.p.image_url, 'list') ?? undefined"
                    alt=""
                    loading="lazy"
                    decoding="async"
                    class="absolute inset-0 size-full object-cover"
                  />
                </span>
                <div class="grow min-w-0">
                  <b v-if="r.p">{{ r.p.model }}</b>
                  <SuggestionInput v-else v-model.trim="r.l.model" :label="w('search')" :options="modelOptions" />
                  <small v-if="r.p">{{ sizeOf(r.p) }} · {{ r.area ? fmt(r.area) + ' ㎡' : '—' }}</small>
                  <small v-if="r.l.raw">{{ r.l.raw }}</small>
                </div>
                <span class="status" :class="{ warn: !r.ok }" v-if="!sell">{{ r.ok ? w('ready') : w('pending') }}</span>
                <button
                  :aria-label="w('remove') + ' ' + r.l.model"
                  @click="
                    () => {
                      D.lines = D.lines.filter((x) => x.id !== r.l.id)
                      selected = selected.filter((x) => x !== r.l.id)
                    }
                  "
                >
                  <Trash2 />
                </button>
              </div>
              <div class="spec">
                <Select v-model="r.l.level" aria-label="L1 / L2" :options="grades" class="trade-select" />
                <Select v-model="r.l.shade" :aria-label="w('shade')" :options="shadeOptions(r)" class="trade-select" />
                <input
                  type="number"
                  :aria-label="w('amount')"
                  min="0"
                  v-model.number="r.l.amount"
                  @input="r.l.raw = undefined"
                  inputmode="decimal"
                />
                <Select v-model="r.l.unit" :aria-label="w('unit')" :options="units" class="trade-select" />
              </div>
              <div v-if="sell" class="inline mt-2">
                <input v-model="r.l.alias" :placeholder="w('alias')" maxlength="55" />
                <label>
                  {{ w('price') }}
                  <input type="number" min="0" inputmode="decimal" v-model.number="r.l.price" />
                </label>
                <b>{{ validPrice(r.l.price) ? fmt(money(r.area * r.l.price!)) : '—' }}</b>
              </div>
              <div v-else class="bar text-xs mt-2">
                <span :class="{ 'text-destructive': !r.ok }">
                  {{ !r.p || !r.area ? w('missing') : w('available') + ' ' + fmt(r.available) + ' ' + w('boxes') }}
                </span>
                <span class="ml-auto">{{ r.boxes }} {{ w('boxes') }} {{ r.kg ? ' · ' + fmt(r.kg) + ' kg' : '' }}</span>
                <button
                  v-if="!r.ok && r.available && r.area"
                  @click="
                    () => {
                      r.l.amount = r.available
                      r.l.unit = 'box'
                    }
                  "
                >
                  {{ w('replace') }}
                </button>
                <RouterLink
                  v-if="r.p && !r.ok"
                  :to="{ path: '/catalog', query: { product: r.p.product_id, level: r.l.level } }"
                >
                  {{ w('send') }} ↗
                </RouterLink>
              </div>
            </article>
          </section>
          <textarea rows="2" v-model="D.note" :placeholder="w('note')" maxlength="240" />
        </div>
        <div class="summary">
          <section class="card pad">
            <h3>
              {{ sell ? w('quote') : w('total') }}
              <small>{{ sell ? D.currency : w('tip') }}</small>
            </h3>
            <div class="stats" data-tour="total">
              <div>
                <small>{{ w('boxes') }}</small>
                <strong>{{ fmt(boxes) }}</strong>
              </div>
              <div>
                <small>㎡</small>
                <strong>{{ fmt(area) }}</strong>
              </div>
            </div>
            <label class="kv">
              {{ w('loss') }}
              <input type="number" v-model.number="D.loss" min="0" max="100" />
            </label>
            <template v-if="sell">
              <label v-if="quote" class="kv">
                {{ w('discount') }}
                <input v-model.number="D.discount" type="number" min="0" />
              </label>
              <label v-if="quote" class="kv">
                {{ w('delivery') }}
                <input v-model.number="D.delivery" type="number" min="0" />
              </label>
              <label class="kv">
                {{ w('hide') }}
                <input type="checkbox" v-model="D.hidden" />
              </label>
              <Select
                class="trade-select w-full"
                v-model="D.language"
                aria-label="Language"
                :options="localeOptions.map((o) => ({ value: o.code, label: o.native }))"
              />
              <div v-if="quote" class="sum">
                {{ priced ? fmt(amount) : '—' }}
                <small>{{ D.currency }}</small>
              </div>
              <button class="add" @click="open('list')">
                <BookOpen />
                {{ w('list') }}
              </button>
              <button v-if="main" class="add" @click="open('profit')">
                {{ w('profit') }}
                <ArrowUpRight />
              </button>
              <button v-if="mayBuy && quote" class="add" :disabled="busy || !rows.length" @click="run(convert)">
                {{ w('convert') }}
                <ArrowUpRight />
              </button>
            </template>
            <template v-else>
              <button v-if="vehicle || rows.length" class="kv w-full" @click="open('truck')">
                <Truck />
                {{ w('truck') }}
                <ArrowUpRight />
              </button>
              <p v-if="vehicle">
                {{ vehicle.name }} · {{ fmt(mass + Number(vehicle.packing)) }} / {{ fmt(vehicle.capacity) }} kg
              </p>
              <div class="meter" v-if="capacity > 0">
                <i
                  :style="{
                    width: Math.min(100, (mass * 100) / capacity) + '%',
                    background: mass > capacity ? '#c56826' : '',
                  }"
                />
              </div>
              <small v-if="unknown">{{ unknown }} {{ w('unknown') }}</small>
              <small v-else-if="capacity > 0 && rows.length">{{ w('available') }} {{ fmt(capacity - mass) }} kg</small>
              <p v-if="hasStock" class="warn rounded-xl p-2 mt-2">{{ hasStock }} {{ w('pending') }}</p>
              <button v-if="sales && D.lines.length" class="add" :disabled="busy" @click="run(toSale)">
                <Store />
                {{ w('sell') }}
              </button>
            </template>
          </section>
          <div v-if="sell || D.lines.length || tour" class="dock card">
            <div class="min-w-0">
              <small>{{ rows.length }} {{ w('lines') }} · {{ fmt(area) }} ㎡</small>
              <b>{{ sell && quote && priced ? fmt(amount) + ' ' + D.currency : fmt(boxes) + ' ' + w('boxes') }}</b>
            </div>
            <button
              data-tour="check"
              class="primary"
              :disabled="busy || !D.lines.length"
              @click="sell ? open('preview') : run(check)"
            >
              {{ sell ? w('preview') : w('recheck') }}
              <ArrowUpRight />
            </button>
          </div>
        </div>
      </div>
      <dialog ref="modal" @click.self="close" @close="panel = ''">
        <div class="popup">
          <div class="bar top">
            <h3>{{ drawerTitle }}</h3>
            <button :aria-label="w('close')" @click="close">✕</button>
          </div>
          <div v-if="message" class="notice" role="status">{{ message }}</div>
          <template v-if="panel === 'drafts' || panel === 'more'">
            <div v-for="d in book.docs" :key="d.id" class="bar border-b py-2">
              <button
                class="grow !justify-start"
                :aria-pressed="d.id === id"
                @click="
                  () => {
                    choose(d.id)
                    close()
                  }
                "
              >
                {{ d.title }} · {{ d.lines.length }} {{ d.template ? w('template') : d.archived ? w('archive') : '' }}
              </button>
              <button :aria-label="w('copy')" @click="duplicate(d)"><Copy /></button>
              <button v-if="id !== d.id && !sell" @click="append(d.lines.map((l) => ({ ...l, id: uuid() })))">
                {{ w('merge') }}
              </button>
            </div>
            <div class="actions wrap">
              <button @click="newDoc">
                <Plus />
                {{ w('new') }}
              </button>
              <button @click="D.template = !D.template" :aria-pressed="D.template">{{ w('template') }}</button>
              <button @click="D.archived = !D.archived">{{ w(D.archived ? 'restore' : 'archive') }}</button>
              <button v-if="!sell" @click="run(() => excel(D))">{{ w('export') }} Excel</button>
              <button v-if="!links.some((l) => l.doc === id && linkLive(l))" class="text-destructive" @click="remove">
                {{ w('remove') }}
              </button>
            </div>
          </template>
          <template v-if="panel === 'paste'">
            <div v-if="!sell" class="bar">
              <small class="flex-1">{{ w('replaceModels') }}</small>
              <button v-if="!raw.trim()" class="outlined" @click="tryList">{{ w('tryList') }}</button>
            </div>
            <textarea v-model="raw" rows="7" :placeholder="sampleList" :aria-label="w('paste')" maxlength="100000" />
            <div class="actions wrap">
              <label>
                {{ w('default') }}
                <Select
                  v-model="grade"
                  :portal-target="modal"
                  :aria-label="w('default')"
                  :options="grades"
                  class="trade-select"
                />
              </label>
              <Select
                v-model="unit"
                :portal-target="modal"
                :aria-label="w('unit')"
                :options="units"
                class="trade-select"
              />
              <label class="upload">
                <Upload />
                {{ w('file') }}
                <input type="file" accept=".xlsx,.txt,.csv,.tsv" @change="run(() => fileImport($event))" />
              </label>
            </div>
            <small>Excel · CSV · TXT / {{ w('tip') }}</small>
            <button class="primary add" :disabled="!raw.trim() || busy" @click="importText">
              {{ w('add') }} · {{ raw.trim() ? raw.trim().split(/\n/).length : 0 }}
            </button>
          </template>
          <template v-if="panel === 'search' || panel === 'collection'">
            <input class="w-full" type="search" v-model="q" :placeholder="w('search')" />
            <div class="picker">
              <button
                v-for="p in matches"
                :key="p.product_id"
                :aria-pressed="picked.includes(p.product_id)"
                @click="
                  () => {
                    picked = picked.includes(p.product_id)
                      ? picked.filter((v) => v !== p.product_id)
                      : [...picked, p.product_id]
                  }
                "
              >
                <span class="photo">
                  <ProgressivePhoto
                    v-if="p.image_url"
                    :src="productImageUrl(p.image_url, 'list') ?? undefined"
                    alt=""
                    loading="lazy"
                    decoding="async"
                    class="absolute inset-0 size-full object-cover"
                  />
                </span>
                <span>
                  {{ p.model }}
                  <small>{{ sizeOf(p) }}</small>
                </span>
              </button>
            </div>
            <button
              class="primary add sticky bottom-0"
              :disabled="!picked.length"
              @click="append(catalog.filter((p) => picked.includes(p.product_id)).map((p) => line(p.model)))"
            >
              {{ w('add') }} · {{ picked.length }}
            </button>
          </template>
          <template v-if="panel === 'history'">
            <RouterLink to="/orders?archive=1" class="text-primary underline" @click="close">
              {{ w('history') }} ↗
            </RouterLink>
            <b>{{ w('recent') }}</b>
            <div class="actions wrap">
              <button v-for="[m, n] in frequent" :key="m" @click="append([line(m)])">{{ m }} · {{ n }}</button>
            </div>
            <button @click="picked = picked.length ? [] : prior.map((x) => x.id)">{{ w('all') }}</button>
            <label v-for="x in prior" :key="x.id" class="kv border-b py-2">
              <input type="checkbox" :value="x.id" v-model="picked" />
              <span class="grow">
                {{ x.model }} · L{{ x.stock_level }} {{ x.color_code }}
                <small>{{ x.number }}</small>
              </span>
              {{ x.boxes }} {{ w('boxes') }}
            </label>
            <button
              v-if="orders.hasMore.value"
              @click="
                () => {
                  run(async () => {
                    await orders.fetchByStatus(undefined, 'more')
                  })
                }
              "
            >
              {{ w('more') }}
            </button>
            <div class="bar">
              <input class="w-20" type="number" v-model.number="factor" min="1" />
              %
              <button v-for="n in [50, 80, 100, 120]" :key="n" @click="factor = n">{{ n }}%</button>
            </div>
            <button
              class="primary add"
              :disabled="!picked.length || factor <= 0"
              @click="
                () => {
                  append(
                    prior
                      .filter((x) => picked.includes(x.id))
                      .map((x) =>
                        line(x.model, Math.ceil((x.boxes * factor) / 100), x.stock_level, x.color_code || ''),
                      ),
                  )
                }
              "
            >
              {{ w('add') }} · {{ picked.length }}
            </button>
          </template>
          <template v-if="panel === 'cart'">
            <div v-for="c in cart.items.value" :key="cart.keyOf(c)" class="kv">
              {{ c.model }} · L{{ c.stock_level }} {{ c.color_code }}
              <b>{{ c.boxes }} {{ w('boxes') }}</b>
            </div>
            <button class="add" @click="importCart">{{ w('copy') }} → {{ w('draft') }}</button>
            <RouterLink class="primary add" to="/checkout">{{ w('checkout') }}</RouterLink>
          </template>
          <template v-if="panel === 'review'">
            <small>{{ w('tip') }}</small>
            <div v-for="r in reviewing" :key="r.l.id" class="kv py-3 border-b">
              <div>
                {{ r.l.model }} · L{{ r.l.level }} {{ r.best?.color_code || r.l.shade }}
                <small>{{ w('available') }} {{ r.available }} {{ w('boxes') }}</small>
              </div>
              <b>{{ r.boxes }} {{ w('boxes') }}</b>
              <span class="status" :class="{ warn: !r.ok }">
                {{ r.ok ? w('ready') : !r.area ? w('missing') : w('stock') }}
              </span>
            </div>
            <button class="primary add" :disabled="busy || !eligible.length" @click="run(commit)">
              {{ w('confirm') }} · {{ eligible.length }}
            </button>
          </template>
          <template v-if="panel === 'truck'">
            <div class="bar">
              <Select
                v-model="D.truck"
                :portal-target="modal"
                :aria-label="w('vehicle')"
                :options="[
                  { value: '', label: w('vehicle') },
                  ...book.trucks.map((v) => ({ value: v.name, label: v.name })),
                ]"
                class="trade-select grow"
              />
              <button
                @click="
                  () => {
                    D.truck = w('vehicle') + ' ' + (book.trucks.length + 1)
                    book.trucks.push({ name: D.truck, capacity: 0, reserve: 0, packing: 0 })
                  }
                "
              >
                <Plus />
                {{ w('vehicle') }}
              </button>
            </div>
            <div v-if="vehicle" class="fields">
              <label>
                {{ w('capacity') }}
                <input type="number" v-model.number="vehicle.capacity" min="0" />
              </label>
              <label>
                {{ w('packing') }}
                <input type="number" v-model.number="vehicle.packing" min="0" />
              </label>
              <label>
                {{ w('reserve') }}
                <input type="number" v-model.number="vehicle.reserve" min="0" />
              </label>
            </div>
            <details>
              <summary>{{ w('rules') }}</summary>
              <div class="inline">
                <input v-model.trim="rule" placeholder="A12F001 / 12F / 600×1200" />
                <input v-model.number="kg" type="number" min="0" aria-label="kg" />
                <button
                  :disabled="!rule || kg <= 0"
                  @click="
                    () => {
                      book.weights[rule] = kg
                      rule = ''
                    }
                  "
                >
                  {{ w('add') }}
                </button>
              </div>
              <button v-for="(v, k) in book.weights" :key="k" @click="delete book.weights[k]">
                {{ k }} · {{ v }} kg ×
              </button>
            </details>
            <div class="kv">
              <b>{{ w('weight') }}</b>
              <span>{{ w('private') }}</span>
            </div>
            <label class="kv border-b py-2" v-for="r in rows" :key="r.l.id">
              <span class="grow">
                {{ r.l.model }}
                <small>
                  {{
                    r.pack
                      ? Math.floor(r.boxes / r.pack) + ' ' + w('pallet') + ' + ' + (r.boxes % r.pack) + ' ' + w('boxes')
                      : r.boxes + ' ' + w('boxes')
                  }}
                </small>
              </span>
              <input v-model.number="r.l.kg" min="0" type="number" />
              <b>{{ r.kg ? fmt(r.kg) : '—' }} kg</b>
            </label>
            <h3>{{ w('total') }} · {{ fmt(mass) }} kg</h3>
            <small>{{ unknown }} {{ w('unknown') }} · {{ w('estimate') }}</small>
            <button
              class="primary add"
              :disabled="
                !!unknown ||
                !vehicle ||
                !rows.length ||
                capacity <= 0 ||
                ![vehicle.capacity, vehicle.reserve, vehicle.packing].every(validPrice)
              "
              @click="split"
            >
              {{ w('loads') }}
            </button>
            <small>{{ w('splitHint') }}</small>
          </template>
          <template v-if="panel === 'brand'">
            <div class="fields">
              <label>
                {{ w('name') }}
                <input v-model="book.shop" maxlength="60" />
              </label>
              <label>
                {{ w('contact') }}
                <input v-model="book.contact" maxlength="90" />
              </label>
              <label>
                Logo ≤ 180 KB
                <input type="file" accept="image/jpeg,image/webp,image/png" @change="logo(fileEvent($event))" />
              </label>
              <label>
                {{ w('brand') }}
                <input type="color" v-model="book.theme" />
              </label>
            </div>
            <button v-if="book.logo" @click="book.logo = ''">{{ w('remove') }} Logo</button>
            <label>
              {{ w('client') }}
              <input class="w-full" v-model.trim="D.customer" />
            </label>
            <button
              :disabled="!D.customer || book.contacts.includes(D.customer)"
              @click="book.contacts.push(D.customer)"
            >
              <Plus />
              {{ w('client') }}
            </button>
            <button v-for="(c, i) in book.contacts" :key="c" @click="book.contacts.splice(i, 1)">{{ c }} ×</button>
            <template v-if="main && children.length">
              <h3>{{ w('access') }}</h3>
              <small>{{ w('accessHint') }}</small>
              <label class="kv py-2" v-for="c in children" :key="c.id">
                {{ c.name }}
                <input
                  type="checkbox"
                  :checked="c.allowed"
                  :disabled="busy"
                  @click.prevent="
                    run(async () => {
                      await api('grant', { child: c.id, allow: !c.allowed })
                      c.allowed = !c.allowed
                    })
                  "
                />
              </label>
            </template>
            <button
              class="primary add"
              :disabled="busy || conflict"
              @click="
                () => {
                  run(async () => {
                    await persist()
                    close()
                  })
                }
              "
            >
              {{ w('save') }}
            </button>
          </template>
          <template v-if="panel === 'profit' && main">
            <small>{{ w('private') }} · {{ w('priceHint') }}</small>
            <label v-for="r in rows" :key="r.l.id" class="kv border-b py-2">
              {{ r.l.model }} {{ w('cost') }}
              <input type="number" min="0" v-model.number="r.l.cost" />
            </label>
            <div class="inline mt-3">
              <Select
                class="trade-select"
                v-model="adjust"
                :aria-label="w('price')"
                :portal-target="modal"
                :options="(['markup', 'fixed', 'margin'] as const).map((value) => ({ value, label: label(value) }))"
              />
              <input type="number" v-model.number="pct" min="0" />
              <button @click="applyPricing">{{ w('apply') }}</button>
            </div>
            <h3 v-if="priced && rows.every((r) => validPrice(r.l.cost))" :class="{ warn: profit < 0 }">
              {{ w('profit') }} · {{ fmt(profit) }} {{ D.currency }}
              {{ amount > 0 ? fmt((100 * profit) / amount) + '%' : '' }}
            </h3>
          </template>
          <template v-if="panel === 'list'">
            <div class="inline">
              <input v-model.trim="listName" :placeholder="w('name')" />
              <button
                :disabled="!listName || !priced"
                @click="
                  () => {
                    book.lists.push({
                      name: listName,
                      currency: D.currency,
                      prices: Object.fromEntries(rows.map((r) => [r.l.model + '|' + r.l.level, Number(r.l.price)])),
                    })
                    listName = ''
                  }
                "
              >
                {{ w('saveList') }}
              </button>
            </div>
            <div class="kv" v-for="(item, i) in book.lists" :key="i">
              {{ item.name }} · {{ item.currency }}
              <button
                :disabled="item.currency !== D.currency"
                @click="
                  () => {
                    D.lines.forEach((l) => (l.price = item.prices[l.model + '|' + l.level] ?? l.price))
                    close()
                  }
                "
              >
                {{ w('apply') }}
              </button>
              <button @click="book.lists.splice(i, 1)"><Trash2 /></button>
            </div>
          </template>
          <template v-if="panel === 'preview' && preview">
            <Offer :data="preview" />
            <small class="my-3">{{ w('warning') }}</small>
            <label>
              <input type="checkbox" v-model="protect" />
              {{ w('pin') }}
            </label>
            <button class="primary add" :disabled="busy || conflict" @click="run(publish)">
              <Send />
              {{ w('publish') }}
            </button>
          </template>
          <template v-if="panel === 'link'">
            <div v-for="l in links" :key="l.token" class="border-b py-4 space-y-2">
              <b>{{ book.docs.find((d) => d.id === l.doc)?.title }} · v{{ l.version }}</b>
              <small>
                {{ l.expires.slice(0, 10) }} · {{ l.views }} {{ w('views') }} ·
                {{ l.response ? label(l.response) : '' }}
              </small>
              <template v-if="linkLive(l)">
                <input class="w-full" readonly :value="url(l)" @focus="($event.target as HTMLInputElement).select()" />
                <div class="bar">
                  <button @click="run(() => clipboard(url(l)))">
                    <Copy />
                    {{ w('copy') }}
                  </button>
                  <button v-if="l.pin" @click="run(() => clipboard(l.pin!))">{{ w('copy') }} {{ w('pin') }}</button>
                  <button
                    :disabled="busy"
                    @click="
                      () => {
                        run(async () => {
                          await api('stop', { token: l.token })
                          l.stopped = true
                        })
                      }
                    "
                  >
                    {{ w('revoke') }}
                  </button>
                </div>
              </template>
              <small v-else>{{ w('expired') }}</small>
            </div>
            <button
              class="add"
              @click="
                () => {
                  run(async () => {
                    links = (await api('read')).links || []
                  })
                }
              "
            >
              <RefreshCw />
              {{ w('refresh') }}
            </button>
          </template>
        </div>
      </dialog>
    </template>
  </section>
</template>
<style scoped>
.trade {
  --tone: var(--primary);
  display: grid;
  gap: 14px;
  min-width: 0;
  font-size: 14px;
  line-height: 1.45;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  padding-bottom: 12px;
}
.sales {
  --tone: 171 67% 26%;
}
.card,
.trade textarea,
.popup {
  @apply border bg-card rounded-2xl shadow-sm min-w-0;
}
.bar,
.kv,
.inline,
.actions,
.dock,
.kicker {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}
button,
.upload,
.primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 40px;
  padding: 7px 11px;
  border-radius: 12px;
  font-size: 14px;
  font-weight: 550;
  cursor: pointer;
  color: hsl(var(--primary));
}
button:hover,
button[aria-pressed='true'],
.actions button,
.upload {
  @apply bg-primary/10 text-primary;
}
.actions button:hover,
.primary,
.primary:hover {
  background: hsl(var(--tone));
  color: white;
}
:deep(svg) {
  flex-shrink: 0;
}
button > svg,
.upload svg,
.primary svg {
  width: 17px;
  height: 17px;
}
button:disabled {
  opacity: 0.48;
  cursor: default;
}
.outlined {
  @apply border bg-card;
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(244px, 26%);
  gap: 14px;
  align-items: start;
  min-width: 0;
}
.editor,
.summary,
.rail {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.rail {
  display: none;
  padding: 12px;
  gap: 4px;
  max-height: 70dvh;
  overflow: auto;
}
.rail > b {
  padding: 8px;
}
.rail button {
  justify-content: flex-start;
  text-align: left;
}
@media (min-width: 1300px) {
  .layout {
    grid-template-columns: 18% minmax(0, 1fr) 25%;
  }
  .rail {
    display: grid;
  }
}
.summary,
.rail {
  position: sticky;
  top: 98px;
}
.document,
.pad {
  padding: 16px;
}
.document {
  border-top: 3px solid hsl(var(--tone));
}
.kicker,
.kv,
.dock,
.top {
  justify-content: space-between;
}
.kicker {
  @apply text-muted-foreground text-xs tracking-wide font-medium;
}
.kicker :is(button, select) {
  min-height: 30px;
  padding: 4px 9px;
  font-size: 13px;
}
input:not([type='checkbox']),
select,
textarea {
  @apply bg-background border rounded-xl text-foreground;
  min-height: 40px;
  padding: 7px 10px;
  min-width: 0;
  max-width: 100%;
}
input[type='checkbox'] {
  width: 18px;
  height: 18px;
  accent-color: hsl(var(--primary));
  vertical-align: middle;
}
.trade input.title {
  width: 100%;
  font-size: 22px;
  letter-spacing: -0.03em;
  font-weight: 680;
  padding: 3px 0;
  background: none;
  border: 0;
  margin-bottom: 6px;
}
textarea {
  width: 100%;
  resize: vertical;
}
.inline > input,
.inline > label,
.inline > .trade-select,
.inline > .suggestion-input {
  flex: 1 1 100px;
  min-width: 0;
}
.inline > label {
  font-size: 12px;
}
.inline > label input {
  width: 100%;
  display: block;
}
.actions {
  margin-top: 12px;
  flex-wrap: nowrap;
  overflow-x: auto;
  scrollbar-width: thin;
}
.actions > * {
  flex-shrink: 0;
}
.actions.wrap {
  flex-wrap: wrap;
  margin-bottom: 12px;
}
article {
  @apply border-t;
  padding: 14px 16px;
}
article .photo,
.picker .photo {
  position: relative;
  overflow: hidden;
  flex-shrink: 0;
  width: 50px;
  height: 50px;
  object-fit: cover;
  border-radius: 9px;
}
article .bar {
  flex-wrap: nowrap;
}
article .bar button {
  padding: 7px;
}
small {
  @apply text-muted-foreground;
  display: block;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.55;
}
.status {
  @apply bg-primary/10 text-primary;
  border-radius: 99px;
  font-size: 12px;
  padding: 4px 9px;
  white-space: nowrap;
}
.warn,
.notice {
  background: #fff0d9;
  color: #91430f;
}
.notice {
  padding: 10px 12px;
  border-radius: 12px;
}
.notice a {
  font-weight: bold;
  text-decoration: underline;
}
.spec {
  display: grid;
  gap: 7px;
  grid-template-columns: minmax(56px, 0.7fr) minmax(64px, 1.5fr) minmax(50px, 1fr) minmax(54px, 0.9fr);
  margin-top: 10px;
}
.add {
  width: 100%;
  margin-top: 8px;
  min-height: 44px;
}
.empty {
  display: grid;
  justify-items: center;
  gap: 14px;
  padding: 46px 12px;
  text-align: center;
  color: hsl(var(--muted-foreground));
}
.stats,
.fields,
.picker {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 15px 0;
}
.stats > div {
  @apply bg-muted/60 rounded-xl;
  padding: 12px;
}
.stats strong,
.sum {
  font-size: 21px;
  letter-spacing: -0.03em;
}
.sum {
  font-weight: bold;
  text-align: right;
  margin: 14px 0;
}
.sum small {
  display: inline;
}
h3 {
  font-size: 17px;
  font-weight: 650;
}
.kv {
  margin: 7px 0;
  min-height: 38px;
}
.kv input:not([type='checkbox']) {
  width: 40%;
  max-width: 130px;
}
.meter {
  @apply bg-muted;
  height: 7px;
  border-radius: 8px;
  overflow: hidden;
  margin: 12px 0;
}
.meter i {
  display: block;
  background: hsl(var(--tone));
  height: 100%;
}
.dock {
  padding: 12px;
  z-index: 12;
  box-shadow: 0 6px 30px #162d2410;
}
.dock .primary {
  flex: 1;
}
dialog {
  margin: auto;
  background: none;
  color: inherit;
  width: min(94vw, 620px);
  max-width: none;
  max-height: 88dvh;
  overscroll-behavior: contain;
  border-radius: 22px;
}
dialog::backdrop {
  background: #09241e66;
  backdrop-filter: blur(4px);
}
.popup {
  padding: 0 18px 18px;
}
.top {
  position: sticky;
  top: 0;
  z-index: 2;
  padding: 9px 0;
  @apply bg-card;
}
.picker button {
  justify-content: start;
  text-align: left;
  border: 1px solid hsl(var(--border));
  min-width: 0;
}
.upload input {
  display: none;
}
.fields input {
  width: 100%;
}
summary {
  cursor: pointer;
  padding: 12px 0;
}
@media (max-width: 900px) {
  .layout {
    display: block;
  }
  .summary {
    position: static;
    margin-top: 12px;
  }
  .trade {
    padding-bottom: 86px;
    gap: 9px;
  }
  .dock {
    position: fixed;
    bottom: calc(4.5rem + env(safe-area-inset-bottom));
    left: 12px;
    right: 12px;
    flex-wrap: nowrap;
    padding: 10px;
    max-width: 550px;
    margin: auto;
  }
  .editor {
    gap: 9px;
  }
  .document,
  article {
    padding: 12px;
  }
  .trade .bar {
    gap: 4px;
  }
  .bar button,
  .actions button {
    padding-inline: 8px;
  }
  .spec {
    gap: 4px;
  }
  .trade .spec :is(input, select) {
    padding-inline: 5px;
  }
  dialog {
    width: 100%;
    margin: auto auto 0;
    max-height: 89dvh;
    border-radius: 22px 22px 0 0;
  }
  .popup {
    padding: 0 14px calc(18px + env(safe-area-inset-bottom));
  }
  input:not([type='checkbox']),
  select,
  textarea {
    font-size: 16px;
  }
  .picker button {
    padding: 6px;
    font-size: 12px;
  }
  .picker .photo {
    width: 34px;
    height: 34px;
  }
}
@media (max-width: 360px) {
  .spec {
    grid-template-columns: 1fr 1.4fr;
  }
  .picker {
    grid-template-columns: 1fr;
  }
  .dock button {
    font-size: 12px;
  }
}
@media (max-width: 640px) {
  .trade header.bar {
    flex-wrap: nowrap;
  }
  .trade header.bar button {
    min-width: 0;
    padding-inline: 6px;
    white-space: nowrap;
  }
  .trade header.bar .primary {
    max-width: 38%;
    overflow: hidden;
  }
  .trade .actions:not(.wrap) {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 3px;
  }
  .trade .actions:not(.wrap) button {
    flex-direction: column;
    white-space: normal;
    overflow-wrap: anywhere;
    font-size: 11px;
    line-height: 1.25;
    padding: 6px 1px;
    height: 100%;
    min-width: 0;
  }
}

.trade :is(button, input, select, textarea, a):focus-visible {
  outline: 2px solid hsl(var(--primary));
  outline-offset: 2px;
}
.trade button:disabled {
  cursor: default;
  opacity: 0.65;
}
.trade article:has(input[type='checkbox']:checked) {
  background: hsl(var(--primary) / 0.05);
  box-shadow: inset 3px 0 hsl(var(--primary));
}
.trade article button:has(svg.lucide-trash-2) {
  color: hsl(var(--muted-foreground));
}
.trade article button:has(svg.lucide-trash-2):hover {
  color: hsl(var(--destructive));
}
.trade .dock {
  box-shadow: 0 4px 20px rgb(13 53 46 / 0.09);
  z-index: 8;
}
.trade .popup {
  overscroll-behavior: contain;
}
.trade .popup::backdrop {
  background: rgb(6 31 26 / 0.4);
  backdrop-filter: blur(3px);
}
.trade .empty {
  padding: 36px 14px;
  color: hsl(var(--muted-foreground));
}
.trade .document .actions {
  margin-top: 6px;
}
@media (max-width: 900px) {
  .trade .dock button,
  .trade .popup button,
  .trade header.bar button {
    min-height: 44px;
  }
  .trade :is(input:not([type='checkbox']), select, textarea) {
    font-size: 16px;
  }
  .trade .spec select {
    font-size: 14px;
  }
  .trade input.title {
    font-size: 19px;
  }
  .trade .dock {
    padding: 8px 10px;
  }
  .trade .dock button {
    flex: 1;
  }
}
@media (min-width: 901px) {
  .trade .actions:not(.wrap) {
    flex-wrap: wrap;
    gap: 6px;
  }
  .trade .actions:not(.wrap) button {
    padding-inline: 9px;
    font-size: 13px;
  }
  .trade .rail button[aria-pressed='true'] {
    box-shadow: inset 3px 0 hsl(var(--primary));
  }
}

.loading-state {
  padding: 16px;
}
.skeleton {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 26%;
  gap: 14px;
}
.skeleton i {
  display: block;
  border-radius: 10px;
  min-height: 60px;
}
.skeleton i:first-child {
  grid-column: 1/-1;
  width: 44%;
  min-height: 36px;
}
.skeleton i:nth-child(2) {
  min-height: 104px;
}
.skeleton i:nth-child(3) {
  grid-column: 2;
  grid-row: 2/4;
}
@media (max-width: 900px) {
  .skeleton {
    display: flex;
    flex-direction: column;
  }
}
.trade .kicker .guide-btn {
  color: hsl(var(--primary));
  background: hsl(var(--primary) / 0.07);
  min-height: 36px;
}
.trade:not(.sales) .kicker {
  flex-wrap: nowrap;
  gap: 6px;
}
.trade:not(.sales) .kicker button {
  flex: none;
}
@media (prefers-reduced-motion: no-preference) {
  .trade:not(.sales) .document .actions button,
  .guide-btn {
    transition:
      background-color 0.16s,
      transform 0.16s;
  }
  .trade:not(.sales) .document .actions button:active,
  .guide-btn:active {
    transform: scale(0.97);
  }
  .trade:not(.sales) dialog[open] .popup {
    animation: reveal 0.18s ease-out;
  }
  @keyframes reveal {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }
}
.trade .kicker input.title {
  flex: 1;
  min-width: 0;
  margin: 0;
  color: hsl(var(--foreground));
  font-size: 19px;
}
.trade:not(.sales) .document {
  border-top: 1px solid hsl(var(--border));
}
.trade:not(.sales) .document .actions {
  margin-top: 12px;
}
@media (min-width: 1300px) {
  .layout.solo {
    grid-template-columns: minmax(0, 1fr) minmax(288px, 26%);
  }
  .solo .rail {
    display: none;
  }
}
@media (max-width: 900px) {
  .trade .kicker input.title {
    font-size: 17px;
  }
}

.trade .trade-select {
  min-width: 0;
  height: 40px;
  padding: 0 10px;
  gap: 5px;
  border: 1px solid hsl(var(--border));
  border-radius: 9px;
  background: hsl(var(--background));
  color: hsl(var(--foreground));
  font-weight: 500;
  box-shadow: none;
}
.trade .trade-select:is(:hover, [data-state='open']) {
  border-color: hsl(var(--primary) / 0.6);
  background: hsl(var(--primary) / 0.04);
}
.trade .trade-select[data-state='open'] :deep(svg) {
  transform: rotate(180deg);
}
.trade:not(.sales) {
  gap: 12px;
  --edge: 1px solid hsl(var(--border));
}
.trade:not(.sales) :is(.editor, .summary, .rail, .popup, .dock) {
  background: hsl(var(--card));
  border: var(--edge);
  border-radius: 14px;
  box-shadow: 0 2px 5px rgb(12 47 34/0.035);
}
.trade:not(.sales) :is(.editor, .summary) {
  gap: 0;
}
.trade:not(.sales) :is(.document, .lines, .pad) {
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
.trade:not(.sales) .document {
  padding: 14px 16px;
}
.trade:not(.sales) .document .actions {
  gap: 6px;
  overflow: visible;
}
.trade:not(.sales) .document .actions button {
  background: hsl(var(--muted) / 0.65);
  color: hsl(var(--foreground));
  border: 1px solid transparent;
}
.trade:not(.sales) .document .actions button:first-child,
.trade:not(.sales) .document .actions button:hover {
  background: hsl(var(--primary) / 0.09);
  color: hsl(var(--primary));
  border-color: hsl(var(--primary) / 0.16);
}
.trade:not(.sales) .lines > .bar {
  border-block: var(--edge);
  background: hsl(var(--muted) / 0.5);
}
.trade:not(.sales) .lines article {
  border-top: 0;
  border-bottom: var(--edge);
}
.trade:not(.sales) .editor > textarea {
  margin: 12px 16px;
  width: calc(100% - 32px);
  box-shadow: none;
  min-height: 52px;
  border-radius: 9px;
}
.trade:not(.sales) .document:has(+ textarea) {
  padding-bottom: 0;
}
.trade:not(.sales) .stats {
  border: var(--edge);
  border-radius: 10px;
  gap: 0;
  overflow: hidden;
}
.trade:not(.sales) .stats > div {
  border-radius: 0;
  padding: 10px 12px;
}
.trade:not(.sales) .stats > div + div {
  border-left: var(--edge);
}
.trade:not(.sales) .stats strong {
  display: block;
  font-variant-numeric: tabular-nums;
}
.trade:not(.sales) .kicker input.title {
  border-radius: 6px;
  min-height: 36px;
}
.trade:not(.sales) .primary {
  color: hsl(var(--primary-foreground));
}
.trade:not(.sales) :is(.warn, .notice) {
  background: hsl(var(--muted));
  color: hsl(var(--foreground));
  border-left: 3px solid #d99226;
}
@media (min-width: 901px) {
  .trade:not(.sales) .summary {
    top: 72px;
  }
  .trade:not(.sales) .dock {
    border: 0;
    border-radius: 0;
    border-top: var(--edge);
    background: none;
    box-shadow: none;
    padding: 12px 16px;
  }
  .trade:not(.sales) .dock .primary {
    flex: 1;
  }
  .trade:not(.sales) .actions:not(.wrap) > button {
    flex: 1 1 auto;
  }
}
@media (max-width: 900px) {
  .trade:not(.sales) .document {
    padding: 10px;
  }
  .trade:not(.sales) .document .actions {
    gap: 4px;
    margin-top: 8px;
  }
  .trade:not(.sales) .editor > textarea {
    margin: 10px;
    width: calc(100% - 20px);
  }
  .trade:not(.sales) .dock {
    box-shadow: 0 4px 22px rgb(7 24 18/0.16);
  }
  .trade .spec .trade-select {
    padding-inline: 6px;
    gap: 2px;
  }
  .trade .spec .trade-select :deep(svg) {
    width: 13px;
  }
}
@media (max-width: 480px) {
  .trade:not(.sales) .spec {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr);
    gap: 6px;
  }
  .trade:not(.sales) .spec .trade-select {
    padding-inline: 10px;
  }
}
@media (min-width: 481px) and (max-width: 900px) {
  .trade:not(.sales) .actions:not(.wrap) {
    flex-wrap: wrap;
  }
}
@media (max-width: 767px) {
  .trade header.bar button {
    min-width: 44px;
  }
  .trade .document .actions:not(.wrap) {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 6px;
  }
  .trade .document .actions:not(.wrap) button {
    min-height: 44px;
    padding-inline: 4px;
    font-size: 12px;
    overflow-wrap: anywhere;
  }
}
</style>
