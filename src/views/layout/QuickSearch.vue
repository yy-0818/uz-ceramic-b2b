<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useEventListener, useOnline } from '@vueuse/core'
import { useRoute, useRouter } from 'vue-router'
import { Search, X, ArrowUpRight, WifiOff, Check, Compass } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { useProducts } from '@/composables/useProducts'
import { useAuth } from '@/composables/useAuth'
import { useField } from './quick'
import { guideLabels } from '@/lib/guideLabels'
import { useMessaging } from '@/composables/chat/messaging'
const props = defineProps<{ items: { name: string; to: string }[]; density: string; testUser: boolean }>()
const emit = defineEmits<{ density: [value: string] }>()
const { t, locale } = useI18n(),
  router = useRouter(),
  route = useRoute(),
  online = useOnline()
const active = ref(false)
const dialog = ref<HTMLDialogElement>(),
  input = ref<HTMLInputElement>(),
  term = ref(''),
  index = ref(0)
const lastStock = useField('/inventory')
const orders = useField('/orders'),
  accounts = useField('/admin/accounts')
const { appUser, account } = useAuth()
const { fetchCatalogSummary } = useProducts()
const matches = ref<{ name: string; product: string; to: string; search: boolean }[]>([])
watch(
  [
    term,
    () => appUser.value?.id,
    () => appUser.value?.role,
    () => account.value?.id,
    () => account.value?.parent_id,
    () => props.items.some((i) => i.to === '/catalog'),
  ],
  ([value, , , , , allowed], _, cleanup) => {
    matches.value = []
    const query = String(value).trim().toLowerCase()
    if (!allowed || props.testUser || query.length < 2 || !dialog.value?.open) return
    let stale = false
    const id = setTimeout(async () => {
      try {
        const list = await fetchCatalogSummary()
        if (stale) return
        matches.value = list
          .filter((p) => p.model.toLowerCase().includes(query))
          .slice(0, 5)
          .map((p) => ({ name: p.model, product: p.product_id, to: '/catalog', search: false }))
      } catch {
        /* Keep navigation available when catalog lookup is offline. */
      }
    }, 180)
    cleanup(() => {
      stale = true
      clearTimeout(id)
    })
  },
)
const results = computed<{ name: string; product?: string; to: string; search: boolean }[]>(() => {
  const q = term.value.trim()
  const items = props.items
  const links = items
    .filter((i) => !q || i.name.toLowerCase().includes(q.toLowerCase()))
    .map((i) => ({ ...i, search: false }))
  if (!q) return links
  const paths = [
    '/catalog',
    '/inventory',
    '/orders',
    '/admin/accounts',
    '/prices',
    '/receipts',
    '/admin/products',
    '/guest/products',
  ]
  return [
    ...links,
    ...matches.value,
    ...items
      .filter(
        (i) => paths.includes(i.to) && !links.some((l) => l.to === i.to) && !(props.testUser && i.to === '/catalog'),
      )
      .map((i) => ({ ...i, search: true })),
  ]
})
async function go(i = index.value) {
  const item = results.value[i]
  if (!item) return
  const q = term.value.trim(),
    path = item.to
  dialog.value?.close()
  if (item.product) return router.push({ path, query: { hub: 'find', q: item.name, product: item.product } })
  if (!item.search) return router.push(path)
  if (path === '/inventory') lastStock.value = ''
  if (path === '/orders' || path === '/admin/accounts') {
    const field = path === '/orders' ? orders : accounts
    field.value = q
    return router.push(path === '/orders' ? { path, query: { tab: 'platform' } } : path)
  }
  return router.push({
    path,
    query: path === '/catalog' ? { hub: 'find', q } : path === '/prices' ? { code: q } : { q },
  })
}
// Hand off only to the local directory. Never put search text in URLs or send it as a chat message.
const { guideRequest, owner } = useMessaging()
async function findFeature() {
  const query = term.value.trim()
  const id = owner.value
  dialog.value?.close()
  await router.push({ path: '/chat', query: { room: 'ai' } })
  if (id && owner.value === id && route.name === 'chat' && route.query.room === 'ai')
    guideRequest.value = { term: query }
}
function onClose() {
  if (dialog.value?.open) return
  active.value = false
  term.value = ''
}
function open() {
  if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return
  term.value = ''
  index.value = 0
  active.value = true
  dialog.value?.showModal()
  nextTick(() => input.value?.focus())
}
watch(term, () => (index.value = 0))
watch(
  () => route.fullPath,
  () => dialog.value?.close(),
)
function move(step: number) {
  const n = results.value.length
  if (n) index.value = (index.value + step + n) % n
  nextTick(() => dialog.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }))
}
useEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    open()
  }
})
</script>
<template>
  <button
    aria-haspopup="dialog"
    :aria-expanded="active"
    class="header-action quick-launch"
    :aria-label="t('quickSearch')"
    aria-keyshortcuts="Control+k Meta+k"
    @click="open"
  >
    <Search />
    <span class="hidden truncate text-muted-foreground lg:block">{{ t('quickSearch') }}</span>
    <kbd class="ml-auto hidden text-xs text-muted-foreground lg:block">⌘ / Ctrl K</kbd>
  </button>
  <dialog
    ref="dialog"
    class="quick-dialog"
    :aria-label="t('quickSearch')"
    @click.self="dialog?.close()"
    @close="onClose"
  >
    <div v-if="active" class="p-2">
      <div class="flex gap-2 items-center border-b px-2">
        <Search class="size-5" />
        <input
          ref="input"
          role="combobox"
          aria-expanded="true"
          aria-controls="quick-list"
          :aria-activedescendant="results.length ? 'quick-' + index : undefined"
          type="text"
          autocomplete="off"
          class="bg-transparent h-12 min-w-0 grow outline-none"
          :placeholder="t('quickSearch')"
          :aria-label="t('quickSearch')"
          v-model="term"
          maxlength="90"
          @keydown.down.prevent="move(1)"
          @keydown.up.prevent="move(-1)"
          @keydown.enter.prevent="!$event.isComposing && go()"
        />
        <button class="size-11 grid place-items-center" @click="dialog?.close()" :aria-label="t('closeSearch')">
          <X class="size-5" />
        </button>
      </div>
      <div class="flex items-center gap-1 text-xs flex-wrap my-2">
        <span class="px-2 text-muted-foreground">{{ t('densityLabel') }}</span>
        <button
          v-for="v in ['dense', 'normal', 'relaxed']"
          :key="v"
          :aria-pressed="density === v"
          class="inline-flex items-center gap-1 px-2 min-h-9 rounded-lg aria-pressed:bg-primary/10 aria-pressed:text-primary"
          @click="emit('density', v)"
        >
          <Check v-if="density === v" class="size-3" />
          {{ t('density' + v) }}
        </button>
      </div>
      <button
        v-if="owner && items.some((item) => item.to === '/chat')"
        type="button"
        data-search-guide
        class="mb-1 flex min-h-11 w-full items-center gap-2 rounded-xl bg-primary/5 px-3 py-2 text-left text-sm font-medium text-primary hover:bg-primary/10"
        @click="findFeature"
      >
        <Compass class="size-4 shrink-0" aria-hidden="true" />
        {{ guideLabels[locale].launch }}
        <ArrowUpRight class="ml-auto size-4 shrink-0" aria-hidden="true" />
      </button>
      <div id="quick-list" role="listbox" :aria-label="t('quickSearch')" class="max-h-[48dvh] overflow-y-auto">
        <button
          v-for="(r, i) in results"
          :key="r.product || r.to + String(r.search)"
          :id="'quick-' + i"
          role="option"
          :aria-selected="i === index"
          tabindex="-1"
          class="w-full flex gap-3 px-3 items-center text-sm text-left min-h-11 rounded-lg hover:bg-muted aria-selected:bg-primary/10"
          @click="go(i)"
        >
          <component :is="r.search ? Search : ArrowUpRight" class="size-4 shrink-0" />
          {{ r.name }}
          <span v-if="r.product" class="ml-auto text-xs text-muted-foreground">{{ t('nav.catalog') }}</span>
          <ArrowUpRight v-if="r.search" class="ml-auto size-4 text-muted-foreground" />
        </button>
        <p v-if="!results.length" class="p-4 text-muted-foreground">{{ t('quickEmpty') }}</p>
      </div>
    </div>
  </dialog>
  <Teleport to="body">
    <div
      v-if="!online"
      role="status"
      class="fixed z-50 bottom-24 left-1/2 -translate-x-1/2 rounded-xl bg-card shadow-md border px-4 py-2 flex gap-2 text-sm pointer-events-none"
    >
      <WifiOff class="size-4 shrink-0" />
      {{ t('offlineHint') }}
    </div>
  </Teleport>
</template>
<style scoped>
.quick-launch {
  @apply gap-2 lg:justify-start lg:w-[min(30vw,24rem)] lg:bg-muted/70 lg:px-3 lg:text-sm;
}
.quick-dialog {
  @apply bg-card text-foreground rounded-2xl shadow-xl border;
  width: min(92vw, 34rem);
  margin: min(12dvh, 90px) auto auto;
  max-height: 82dvh;
}
.quick-dialog::backdrop {
  background: #051d1959;
}

.quick-launch kbd {
  @apply border bg-card rounded-md px-1.5 py-0.5 whitespace-nowrap;
}
@media (prefers-reduced-motion: no-preference) {
  .quick-dialog[open] {
    animation: search-in 0.19s ease-out;
  }
  .quick-dialog[open]::backdrop {
    animation: shade-in 0.16s ease-out;
  }
}
@keyframes search-in {
  from {
    opacity: 0;
    transform: translateY(-10px) scale(0.98);
  }
}
@keyframes shade-in {
  from {
    opacity: 0;
  }
}
</style>
