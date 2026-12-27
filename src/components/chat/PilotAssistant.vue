<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref } from 'vue'
import { useIntervalFn } from '@vueuse/core'
import { useI18n, type Locale } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import { loadTestProducts, testProducts } from '@/lib/testCatalog'
import { classify, matchStock } from '@/lib/aiPilot'
import { pilotAccess } from '@/lib/pilotAccess'
import { labels } from '@/lib/pilotLabels'
const { locale } = useI18n()
const l = computed(() => labels[locale.value])
const question = ref(''),
  busy = ref(false),
  error = ref(''),
  last = ref(''),
  context = ref('')
const pane = ref<HTMLElement>()
const messages = ref<
  Array<{ q: string; answer: string; lang: Locale; mode: string; cards: ReturnType<typeof matchStock> }>
>([])
const state = ref<Awaited<ReturnType<typeof pilotAccess>>>({})
let alive = true
onUnmounted(() => {
  alive = false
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
  question.value = text
  void send('quick')
}
async function send(action = 'ask') {
  if (busy.value) return
  const q = question.value.trim()
  if (!q && action === 'ask') return
  error.value = ''
  busy.value = true
  try {
    if (action === 'resume') {
      await sync('resume')
      return
    }
    if (action === 'handoff') {
      if (!q && !last.value) {
        error.value = l.value.request
        return
      }
      await sync('handoff', q || last.value)
      question.value = ''
      return
    }
    await sync()
    if (state.value.waiting || state.value.reply || !alive) return
    if (action === 'status') return
    const local = classify(q, locale.value)
    let filter = local,
      mode = l.value.offline
    if (action === 'ask' && ['unknown', 'stock'].includes(local.intent)) {
      const { data, error: err } = await supabase.functions.invoke('tileport-ai-chat', {
        body: { question: q, requestId: crypto.randomUUID() },
      })
      if (!err && data?.mode === 'ai') {
        filter = classify(q, locale.value, data.filter)
        mode = 'GPT-6 Luna'
      }
    }
    if (!alive) return
    const lang = filter.language
    const copy = labels[lang]
    let cards: ReturnType<typeof matchStock> = []
    let answer = copy.unknown
    if (filter.intent === 'stock') {
      if (!filter.model && !filter.size && context.value && (filter.area || filter.grade || filter.shade))
        filter.model = context.value
      const products = await loadTestProducts()
      cards = matchStock(products, filter)
      context.value = cards.length && cards.every((c) => c.model === cards[0].model) ? cards[0].model : ''
      answer = (products === testProducts ? copy.demo + ' · ' : '') + (cards.length ? copy.result : copy.empty)
    } else if (filter.intent === 'price') answer = copy.noPrice
    else if (filter.intent === 'order') answer = copy.noOrder
    else if (filter.intent === 'help') answer = copy.help
    else if (filter.intent === 'human') answer = copy.request
    await sync()
    if (!alive || state.value.waiting || state.value.reply) return
    last.value = q
    messages.value = [...messages.value.slice(-19), { q, answer, lang, mode, cards }]
    question.value = ''
  } catch {
    error.value = l.value.failed
  } finally {
    busy.value = false
    await nextTick()
    if (pane.value) pane.value.scrollTop = pane.value.scrollHeight
  }
}
void send('status')
</script>
<template>
  <div class="flex flex-col min-h-0 flex-1">
    <div ref="pane" class="flex-1 overflow-y-auto p-4 space-y-4" aria-live="polite">
      <div class="rounded-2xl bg-primary/5 p-4 space-y-2">
        <strong class="text-primary">TilePort · {{ l.title }}</strong>
        <p class="text-xs text-muted-foreground">{{ l.notice }}</p>
        <p>{{ l.help }}</p>
      </div>
      <div v-for="(m, i) in messages" :key="i" class="space-y-2 break-words">
        <p class="ml-auto w-fit max-w-[90%] rounded-2xl bg-primary text-primary-foreground px-4 py-2">{{ m.q }}</p>
        <small class="text-muted-foreground">{{ m.mode }}</small>
        <p>{{ m.answer }}</p>
        <article v-for="(c, j) in m.cards" :key="j" class="border rounded-xl p-3 space-y-1">
          <button class="font-semibold text-primary" @click="question = c.model + ' '">
            {{ c.model }} · {{ c.size }}
          </button>
          <p>{{ labels[m.lang].grade }} {{ c.grade }} · {{ c.shade }}</p>
          <p>{{ c.boxes }} {{ labels[m.lang].boxes }} · {{ c.area }} m²</p>
          <p v-if="c.needed" :class="{ 'text-destructive': !c.enough }">
            {{ labels[m.lang].need }} {{ c.needed }} {{ labels[m.lang].boxes }} · {{ c.total }} m²
            {{ c.enough ? '' : labels[m.lang].short }}
          </p>
        </article>
      </div>
      <p v-if="state.waiting">{{ l.waiting }}</p>
      <p v-if="state.reply">{{ l.reply }} · {{ state.reply }}</p>
      <p v-if="error" role="alert" class="text-destructive">{{ error }}</p>
    </div>
    <div class="p-3 border-t space-y-2 pb-[max(12px,env(safe-area-inset-bottom))]">
      <button v-if="state.waiting || state.reply" class="text-primary p-2" :disabled="busy" @click="send('resume')">
        {{ l.resume }}
      </button>
      <template v-else>
        <div class="flex flex-wrap gap-1 text-xs">
          <button
            v-for="k in ['stock', 'price', 'order'] as const"
            :key="k"
            class="rounded-full bg-muted px-3 py-2"
            :disabled="busy"
            @click="quick(l[k])"
          >
            {{ l[k] }}
          </button>
          <button class="px-2 text-primary" :disabled="busy" @click="send('handoff')">{{ l.human }}</button>
        </div>
        <form class="flex gap-2" @submit.prevent="send()">
          <input
            v-model="question"
            class="min-w-0 flex-1 rounded-xl bg-muted p-3 text-base"
            :placeholder="l.hint"
            maxlength="1000"
            :disabled="busy"
          />
          <button class="rounded-xl bg-primary text-primary-foreground px-3" :disabled="busy || !question.trim()">
            {{ busy ? '…' : l.send }}
          </button>
        </form>
      </template>
    </div>
  </div>
</template>
