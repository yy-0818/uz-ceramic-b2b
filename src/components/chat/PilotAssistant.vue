<script setup lang="ts">
import { useAuth } from '@/composables/useAuth'
import { financeQuestion, financeNotice, staffNotice } from '../../../supabase/functions/tileport-ai-chat/privacy'
import { useCart } from '@/composables/useCart'
import { allows, hasAssistantStock } from '@/lib/staffPermissions'
import { ArrowRight, Compass, ChevronRight } from 'lucide-vue-next'
import { useRoute } from 'vue-router'
import { asksForNextStep } from '@/lib/guideIntent'
import type { GuideTopic } from '@/lib/guideTopics'
import { useAssistantGuide, type GuideIntent } from './useAssistantGuide'
import GuideDirectory from './GuideDirectory.vue'
import LocaleMenu from '@/components/ui/LocaleMenu.vue'
import PilotCheckout from './PilotCheckout.vue'
import { oc } from '@/lib/orderCenter'
import { catalogContext } from '@/composables/chat/catalogContext'
import { inject, computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { events } from '../../../supabase/functions/tileport-ai-chat/events'
import { useIntervalFn } from '@vueuse/core'
import { useI18n, type Locale } from '@/lib/i18n'
import { FunctionRegion } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { loadTestProducts, testProducts } from '@/lib/testCatalog'
import { classify, matchStock, stockReply, type Filter } from '@/lib/aiPilot'
import { pilotAccess } from '@/lib/pilotAccess'
import { assistantErrors, assistantLabels, labels, starters } from '@/lib/pilotLabels'
import { AssistantTimeout, withAssistantDeadline } from '@/lib/assistantDeadline'
const { locale } = useI18n()
const l = computed(() => labels[locale.value])
const question = ref(''),
  busy = ref(false),
  error = ref(''),
  last = ref(''),
  context = ref<Filter>()
const checkout = ref<InstanceType<typeof PilotCheckout>>()
const { appUser } = useAuth()
const props = defineProps<{ customer?: boolean; visible?: boolean }>()
const emit = defineEmits<{ human: []; dismiss: [] }>()
const route = useRoute()
const {
  entries,
  popular,
  show: guiding,
  search,
  open: openGuide,
  copy: guide,
  identify,
  answer: guideAnswer,
} = useAssistantGuide(() => !!props.visible)
const nextSteps: Partial<Record<GuideTopic, GuideTopic>> = {
  catalog: 'order',
  showroom: 'catalog',
  order: 'cart',
  cart: 'orders',
  purchase: 'cart',
  settings: 'password',
}
function entry(intent: GuideIntent) {
  if (intent !== 'start' && intent !== 'unknown') return entries.value.get(intent)
}
function nextStep(intent: GuideIntent) {
  const current = entry(intent)
  return current && nextSteps[current.topic] ? entries.value.get(nextSteps[current.topic]!) : undefined
}
function pick(topic: GuideTopic) {
  const target = entries.value.get(topic)
  if (!target) return
  guiding.value = false
  enqueue(target.title, true, topic)
}
function dismissSamePage(event: MouseEvent, to: string) {
  if (to === route.fullPath && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) emit('dismiss')
}
const admin = computed(() => appUser.value?.role === 'admin')
const general = computed(() => props.customer && !hasAssistantStock(appUser.value))
const ai = computed(() => assistantLabels[locale.value])
const suggestions = computed(() => {
  if (general.value) return ai.value.ideas
  const list = starters[locale.value]
  return admin.value ? [ai.value.stockTotal, ai.value.top, list[1], list[2]] : list
})
const cartAllowed = computed(
  () =>
    props.customer &&
    !general.value &&
    ['customer', 'fin_customer'].includes(appUser.value?.role ?? '') &&
    allows(appUser.value, 'checkout'),
)
const cart = cartAllowed.value ? useCart() : undefined
const chatModel = inject(catalogContext, null)
const suggestedModels = computed(() => {
  if (general.value || !props.customer || question.value || blocked.value) return []
  const model = chatModel?.value
  if (model && model.owner === appUser.value?.id && model.path === route.fullPath) return [model.model]
  if (route.path === '/checkout' && cartAllowed.value && cart)
    return [...new Set(cart.items.value.map((i) => i.model).filter(Boolean))]
  return []
})
const shortcuts = computed(() => (admin.value ? (['stock'] as const) : (['stock', 'price', 'order'] as const)))
const canOrder = computed(() => appUser.value?.id === '13674a05-5c1a-4f58-be17-727ee6afcd1d')
type Tile = ReturnType<typeof matchStock>[number] & {
  productId?: string
  rate?: number
  orderable?: boolean
  image?: string
  quantity?: number
}
function inCart(c: Tile) {
  return cart?.qtyOfColor(c.productId || '', c.shade, c.grade) || 0
}
function add(c: Tile) {
  if (!props.customer) {
    checkout.value?.add({ model: c.model, grade: c.grade, shade: c.shade, qty: Number(c.quantity) })
    return
  }
  if (
    !cartAllowed.value ||
    !cart ||
    !c.productId ||
    !c.rate ||
    !c.quantity ||
    !Number.isInteger(c.quantity) ||
    c.quantity < 1 ||
    inCart(c) + c.quantity > c.boxes
  )
    return
  cart.addLines([
    {
      product_id: c.productId,
      color_code: c.shade,
      stock_level: c.grade === 2 ? 2 : 1,
      boxes: c.quantity,
      model: c.model,
      conversion_rate: Number(c.rate),
    },
  ])
}
const pane = ref<HTMLElement>()
const messages = ref<
  Array<{
    id: string
    pending: boolean
    failed: boolean
    q: string
    choices: string[]
    answer: string
    lang: Locale
    mode: string
    cards: Tile[]
    guide?: GuideIntent
  }>
>([])
const state = ref<Awaited<ReturnType<typeof pilotAccess>>>({})
let alive = true
let active: AbortController | undefined
type Turn = (typeof messages.value)[number]
const queue: Turn[] = []
const blocked = ref(false)
const full = ref(false)
const follow = ref(true)
function scroll() {
  void nextTick(() => {
    if (pane.value && follow.value && messages.value.length && !guiding.value)
      pane.value.scrollTop = pane.value.scrollHeight
  })
}
watch(
  () => props.visible && !guiding.value,
  (visible) => {
    if (visible) scroll()
  },
  { flush: 'post' },
)
function trackScroll() {
  const el = pane.value
  if (el) follow.value = el.scrollHeight - el.scrollTop - el.clientHeight < 70
}
async function parse(turn: Turn) {
  const controller = new AbortController()
  active = controller
  try {
    return await withAssistantDeadline(controller, async (progress) => {
      const { data, error: err } = await supabase.functions.invoke('tileport-ai-chat', {
        // Run near the inventory and quota database to avoid multiple cross-region round trips.
        region: FunctionRegion.ApNortheast1,
        body: {
          question: turn.q,
          requestId: turn.id,
          stream: true,
          answer: true,
          locale: turn.lang,
          previous: general.value ? undefined : context.value,
        },
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (err) {
        if (err.context?.status === 403 || err.context?.status === 401) return { mode: 'denied' }
        return
      }
      if (!(data instanceof Response)) return data
      if (!data.body) return
      progress('answer')
      for await (const frame of events(data.body)) {
        if (!alive || controller.signal.aborted) return
        if (frame.type === 'delta' && typeof frame.delta === 'string' && frame.delta) {
          progress('stream')
          turn.answer += frame.delta
          scroll()
        }
        if (frame.type === 'done') return frame
      }
    })
  } catch (e) {
    if (e instanceof AssistantTimeout && props.customer) throw e
  } finally {
    active = undefined
  }
}

onUnmounted(() => {
  alive = false
  active?.abort()
  queue.length = 0
})
async function sync(action = 'status', message = '') {
  state.value = await pilotAccess(action, message)
  if (!state.value.allowed) throw Error()
}
useIntervalFn(async () => {
  if (state.value.waiting && !busy.value)
    try {
      await sync()
    } catch {
      error.value = l.value.failed
    }
}, 7000)
function quick(text: string) {
  enqueue(text, true)
}
function enqueue(text = question.value, quickAction = false, topic?: GuideTopic) {
  const q = text.trim()
  if (!q || blocked.value || state.value.waiting || state.value.reply) return
  const previous = messages.value.at(-1)?.guide
  const followUp = previous && asksForNextStep(q) ? (nextStep(previous)?.topic ?? 'start') : undefined
  const guide = props.customer ? (topic ?? followUp ?? identify(q)) : undefined
  if (full.value && !guide) return
  if (!quickAction) question.value = ''
  error.value = ''
  const id = crypto.randomUUID()
  messages.value.push({
    id,
    q,
    pending: !guide,
    guide,
    failed: false,
    answer: '',
    mode: guide ? 'TilePort' : '',
    cards: [],
    choices: [],
    lang: locale.value,
  })
  if (messages.value.length > 20) messages.value.shift()
  const turn = messages.value[messages.value.length - 1]
  follow.value = true
  scroll()
  // Local instructions never wait for a model, change stock context or consume a request.
  if (guide) return
  queue.push(turn)
  full.value = queue.length >= 4
  void drain()
}
async function drain() {
  if (busy.value || !alive) return
  busy.value = true
  try {
    while (queue.length && alive) {
      const turn = queue.shift()!
      full.value = false
      try {
        await respond(turn)
      } catch (e) {
        turn.failed = true
        turn.mode = 'TilePort'
        turn.answer = e instanceof AssistantTimeout ? assistantErrors[turn.lang][e.phase] : labels[turn.lang].failed
      } finally {
        turn.pending = false
        scroll()
      }
    }
  } finally {
    busy.value = false
  }
}
async function control(action: string) {
  if (busy.value || blocked.value) return
  const q = question.value.trim()
  if (action === 'handoff' && !q && !last.value) {
    error.value = l.value.request
    return
  }
  blocked.value = true
  error.value = ''
  if (action === 'handoff') question.value = ''
  try {
    await sync(action, action === 'handoff' ? q || last.value : '')
  } catch {
    error.value = l.value.failed
    if (action === 'handoff' && !question.value) question.value = q
  } finally {
    blocked.value = false
    scroll()
  }
}
async function respond(turn: Turn) {
  const q = turn.q
  if (financeQuestion(q)) {
    turn.answer = financeNotice(q, turn.lang)
    turn.mode = 'TilePort'
    return
  }
  const notice = admin.value && !general.value && staffNotice(q, turn.lang)
  if (notice) {
    turn.answer = notice
    turn.mode = 'TilePort'
    return
  }
  const local = classify(q, turn.lang)
  turn.mode = ''
  const result = await parse(turn)
  if (!alive) return
  if (result?.mode === 'denied') {
    turn.answer = assistantErrors[turn.lang].denied
    turn.mode = 'TilePort'
    return
  }
  if (result?.mode === 'limit') {
    turn.answer = labels[turn.lang].limit
    turn.mode = 'TilePort'
    return
  }
  if (result?.mode === 'staffScope') {
    turn.answer = typeof result.message === 'string' ? result.message : labels[turn.lang].failed
    turn.mode = 'TilePort'
    return
  }
  if (result?.mode === 'restricted') {
    turn.answer = financeNotice(q, turn.lang)
    turn.mode = 'TilePort'
    return
  }
  if (result?.complete === true && result.mode === 'ai' && turn.answer.trim()) {
    if (result.accessVerified !== true) await sync()
    if (!alive || state.value.waiting || state.value.reply) throw Error('paused')
    turn.cards = general.value ? [] : result.cards
    const chosen = turn.cards[0]
    if (
      result.prepare === true &&
      turn.cards.length === 1 &&
      chosen?.orderable &&
      chosen.quantity &&
      chosen.quantity <= chosen.boxes
    )
      await checkout.value?.prepare({
        model: chosen.model,
        grade: chosen.grade,
        shade: chosen.shade,
        qty: chosen.quantity,
      })
    turn.choices = general.value ? [] : result.choices
    turn.lang = result.language
    turn.mode = 'GPT-6 Luna' + (result.demo ? ' · ' + labels[turn.lang].demo : '')
    context.value = general.value ? undefined : result.context
    last.value = q
    return
  }
  // Discard any partial answer on disconnect. Never concatenate the offline response.
  const interrupted = !!turn.answer
  turn.answer = ''
  if (props.customer) {
    turn.mode = 'TilePort'
    turn.failed = result?.mode !== 'budget' && result?.mode !== 'duplicate'
    const failure = interrupted ? assistantErrors[turn.lang].stream : labels[turn.lang].failed
    turn.answer = admin.value ? failure : failure + ' · ' + labels[turn.lang].human
    return
  }
  const filter = local
  let mode = labels[turn.lang].offline
  const products = filter.intent === 'stock' || filter.intent === 'help' ? await loadTestProducts() : undefined
  await sync()
  if (!alive || state.value.waiting || state.value.reply) throw Error('paused')
  const lang = filter.language
  const copy = labels[lang]
  let cards: ReturnType<typeof matchStock> = []
  let choices: string[] = []
  let answer = copy.unknown
  if (filter.intent === 'stock') {
    if (!products) throw Error('catalog')
    const result = stockReply(products, filter, context.value)
    cards = result.cards
    choices = result.choices
    context.value = result.context
    if (products === testProducts) mode += ' · ' + copy.demo
    answer = result.answer || (cards.length ? copy.result : copy.empty)
  } else if (filter.intent === 'price') answer = copy.noPrice
  else if (filter.intent === 'order') answer = copy.noOrder
  else if (filter.intent === 'help') {
    answer = copy.help
    if (lang === 'zh') {
      choices = (products ?? []).slice(0, 3).map((p) => p.model)
      if (choices.length)
        answer =
          '我能查你看得到的砖，帮你挑够用的色号、算整箱数量。比如问「' +
          choices[0] +
          ' 有多少？」再接着问「二十平够吗？」也可以直接点下面的型号。'
    }
  } else if (filter.intent === 'human') answer = copy.request
  last.value = q
  Object.assign(turn, { answer, lang, mode, cards, choices })
}
if (!props.customer) void control('status')
</script>
<template>
  <div class="flex flex-col min-h-0 flex-1">
    <GuideDirectory v-if="guiding" v-model="search" :entries="entries" @back="guiding = false" @pick="pick" />
    <div
      v-show="!guiding"
      ref="pane"
      @scroll.passive="trackScroll"
      class="flex-1 overflow-y-auto px-4 py-5 space-y-4"
      aria-live="polite"
    >
      <div v-if="!messages.length && !state.waiting && !state.reply" class="max-w-2xl mx-auto space-y-4">
        <section v-if="entries.size" class="rounded-2xl border border-primary/20 bg-primary/5 p-3 max-[359px]:p-2.5">
          <button
            type="button"
            data-guide-open
            class="flex items-center gap-2.5 w-full min-h-10 text-left text-primary"
            @click="openGuide()"
          >
            <span class="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground shrink-0">
              <Compass class="size-5" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1 font-semibold">{{ guide.welcome }}</span>
            <span class="text-xs max-[359px]:sr-only">{{ guide.all }}</span>
            <ChevronRight class="size-4 shrink-0" aria-hidden="true" />
          </button>
          <div class="flex gap-1.5 flex-wrap mt-2">
            <button
              v-for="topic in popular"
              :key="topic"
              :data-guide-pick="topic"
              type="button"
              class="rounded-lg text-xs bg-background text-primary px-2.5 max-[359px]:px-1.5 min-h-10 py-1.5 font-medium border hover:border-primary"
              @click="pick(topic)"
            >
              {{ entries.get(topic)?.title }}
            </button>
          </div>
        </section>
        <strong class="text-primary block text-base">
          {{
            !customer
              ? l.title
              : general
                ? ai.general
                : admin
                  ? ai.summary
                  : { zh: '智能选砖', en: 'Tile assistant', ru: 'Подбор плитки', uz: 'Plitka tanlash' }[locale]
          }}
        </strong>
        <div class="grid grid-cols-2 gap-2">
          <button
            v-for="[title, prompt] in suggestions"
            :key="title"
            type="button"
            class="rounded-xl bg-primary/[0.035] border px-3 py-3 text-left hover:border-primary active:bg-primary/10"
            :disabled="blocked"
            @click="quick(prompt)"
          >
            <span class="block text-primary font-semibold">{{ title }}</span>
            <span class="block mt-1 text-xs text-muted-foreground max-md:[@media(max-height:740px)]:sr-only">
              {{ prompt }}
            </span>
          </button>
        </div>
        <p class="text-xs text-muted-foreground leading-relaxed">{{ general ? ai.generalNotice : l.notice }}</p>
      </div>
      <div v-for="m in messages" data-turn :key="m.id" class="space-y-2 break-words max-w-3xl mx-auto">
        <p class="ml-auto w-fit max-w-[90%] rounded-2xl bg-primary text-primary-foreground px-4 py-2">{{ m.q }}</p>
        <small v-if="!m.pending" class="text-muted-foreground">{{ m.guide ? guide.name : m.mode }}</small>
        <p class="whitespace-pre-wrap leading-relaxed" data-answer>
          {{ m.guide ? guideAnswer(m.guide) : m.answer.replace(/\*\*/g, '') }}
          <span v-if="m.pending" class="animate-pulse text-primary" aria-hidden="true">
            {{ m.answer ? '▍' : '•••' }}
          </span>
        </p>
        <div v-if="m.guide" class="flex flex-wrap gap-2 items-center">
          <template v-if="m.guide === 'start' || m.guide === 'unknown'">
            <button
              v-for="topic in popular"
              :key="topic"
              type="button"
              :data-guide-pick="topic"
              @click="pick(topic)"
              class="px-3 py-2 min-h-10 rounded-xl bg-primary/10 text-primary"
            >
              {{ entries.get(topic)?.title }}
            </button>
          </template>
          <template v-else-if="entry(m.guide)">
            <LocaleMenu v-if="m.guide === 'language'" />
            <RouterLink
              v-else
              data-guide-link
              :to="entry(m.guide)!.to"
              class="flex gap-2 items-center rounded-xl px-4 py-2.5 min-h-11 font-medium bg-primary text-primary-foreground"
              @click="dismissSamePage($event, entry(m.guide)!.to)"
            >
              {{ route.fullPath === entry(m.guide)!.to ? guide.here : guide.open + ' ' + entry(m.guide)!.name }}
              <ArrowRight class="size-4 shrink-0" aria-hidden="true" />
            </RouterLink>
            <button
              v-if="nextStep(m.guide)"
              type="button"
              @click="pick(nextStep(m.guide)!.topic)"
              class="min-h-10 rounded-xl bg-muted px-3 py-2 text-xs text-primary"
            >
              {{ guide.next }} · {{ nextStep(m.guide)?.title }}
            </button>
          </template>
          <button v-if="!entry(m.guide)" type="button" @click="openGuide()" class="text-primary px-2 py-2 min-h-10">
            {{ guide.all }} →
          </button>
        </div>
        <button
          v-if="m.failed"
          type="button"
          class="py-2 text-primary disabled:opacity-50"
          :disabled="busy || blocked"
          @click="quick(m.q)"
        >
          {{ assistantErrors[m.lang].retry }} ↻
        </button>
        <div v-if="m.choices.length" class="flex flex-wrap gap-2">
          <button
            v-for="name in m.choices"
            :key="name"
            :disabled="busy || blocked"
            class="bg-primary/10 text-primary px-3 py-2 rounded-full"
            @click="quick(name)"
          >
            {{ name }}
          </button>
        </div>
        <article v-for="(c, j) in m.cards" :key="j" class="border rounded-xl p-3 space-y-1">
          <img
            v-if="c.image"
            :src="c.image"
            loading="lazy"
            class="w-full object-contain rounded-lg h-32 bg-muted"
            :alt="c.model"
          />
          <button class="font-semibold text-primary" @click="quick(c.model)">{{ c.model }} · {{ c.size }}</button>
          <p>{{ labels[m.lang].grade }} {{ c.grade }} · {{ c.shade }}</p>
          <p>{{ c.boxes }} {{ labels[m.lang].boxes }} · {{ c.area }} m²</p>
          <p v-if="c.needed" :class="{ 'text-destructive': !c.enough }">
            {{ labels[m.lang].need }} {{ c.needed }} {{ labels[m.lang].boxes }} · {{ c.total }} m²
            {{ c.enough ? '' : labels[m.lang].short }}
          </p>
          <div v-if="c.orderable && (canOrder || cartAllowed)" class="flex items-center gap-2 text-sm">
            <input
              v-model.number="c.quantity"
              :aria-label="labels[m.lang].boxes"
              type="number"
              min="1"
              :max="c.boxes"
              inputmode="numeric"
              class="w-20 text-base border rounded-lg p-2"
            />
            {{ labels[m.lang].boxes }}
            <button
              class="ml-auto bg-primary/10 rounded-lg p-2 text-primary disabled:opacity-40"
              :disabled="
                !Number.isInteger(c.quantity) || !c.quantity || c.quantity < 1 || c.quantity + inCart(c) > c.boxes
              "
              @click="add(c)"
            >
              {{
                customer
                  ? { zh: '加入购物车', en: 'Add to cart', ru: 'В корзину', uz: 'Savatga' }[locale]
                  : { zh: '加入清单', ru: 'Добавить', en: 'Add to list', uz: 'Qo‘shish' }[locale]
              }}
            </button>
          </div>
          <RouterLink v-if="cartAllowed && inCart(c)" class="block text-primary font-semibold" to="/checkout">
            {{ { zh: '购物车内', en: 'In cart', ru: 'В корзине', uz: 'Savatda' }[locale] }} {{ inCart(c) }}
            {{ l.boxes }} · {{ { zh: '核对并下单', en: 'Review cart', ru: 'Проверить', uz: 'Tekshirish' }[locale] }} →
          </RouterLink>
        </article>
      </div>
      <p v-if="state.waiting">{{ l.waiting }}</p>
      <p v-if="state.reply">{{ l.reply }} · {{ state.reply }}</p>
      <p v-if="error" role="alert" class="text-destructive">{{ error }}</p>
    </div>
    <PilotCheckout v-if="!customer && canOrder && !state.waiting && !state.reply" ref="checkout" />
    <div v-show="!guiding" class="p-3 border-t space-y-2 pb-[max(12px,env(safe-area-inset-bottom))]">
      <button
        v-if="state.waiting || state.reply"
        class="text-primary p-2"
        :disabled="busy || blocked"
        @click="control('resume')"
      >
        {{ l.resume }}
      </button>
      <template v-else>
        <div v-if="!general || messages.length" class="flex flex-wrap gap-1 text-xs">
          <button
            v-if="entries.size && messages.length"
            type="button"
            data-guide-open
            class="inline-flex items-center gap-1 min-h-9 rounded-full px-2.5 bg-primary/10 text-primary font-medium"
            @click="openGuide()"
          >
            <Compass class="size-4" aria-hidden="true" />
            {{ guide.find }}
          </button>
          <template v-if="!general">
            <button
              v-for="k in shortcuts"
              :key="k"
              class="rounded-full bg-muted px-3 py-2"
              :disabled="busy || blocked"
              @click="quick(l[k])"
            >
              {{ l[k] }}
            </button>
            <button
              v-if="!admin"
              class="px-2 text-primary"
              :disabled="busy || blocked"
              @click="customer ? emit('human') : control('handoff')"
            >
              {{ l.human }}
            </button>
          </template>
        </div>
        <div v-if="suggestedModels.length" class="flex gap-2 overflow-x-auto py-1" data-model-questions>
          <button
            v-for="model in suggestedModels"
            :key="model"
            type="button"
            class="shrink-0 rounded-xl bg-primary/10 px-3 py-2.5 text-sm text-primary"
            @click="question = oc('stockQuestion').replace('{model}', () => model)"
          >
            {{ oc('model') }} · {{ model }}
          </button>
        </div>
        <form class="flex gap-2" @submit.prevent="enqueue()">
          <input
            v-model="question"
            class="min-w-0 flex-1 rounded-xl bg-muted p-3 text-base"
            :placeholder="!customer ? l.hint : general ? guide.generalHint : guide.hint"
            :aria-label="ai.name"
            maxlength="1000"
            :disabled="blocked"
          />
          <button
            class="rounded-xl bg-primary text-primary-foreground px-3"
            :disabled="blocked || full || !question.trim()"
            @mousedown.prevent
          >
            {{ l.send }}
          </button>
        </form>
      </template>
    </div>
  </div>
</template>
