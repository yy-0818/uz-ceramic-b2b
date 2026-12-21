<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import WorkspaceOrders from './WorkspaceOrders.vue'
import { Check, SlidersHorizontal } from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import { deskKey } from '@/lib/desk'
import Button from '@/components/ui/Button.vue'
const { items, name, unread } = inject(deskKey)!
const { appUser, account } = useAuth()
const { t } = useI18n()
const editing = ref(false)
const draft = ref<string[]>()
const storageError = ref(false)
const saved = ref<string[]>()
const key = computed(() => (appUser.value?.id ? 'tileport:desk:' + appUser.value.id : ''))
watch(
  key,
  (k) => {
    editing.value = false
    storageError.value = false
    saved.value = undefined
    if (!k) return
    try {
      const value = JSON.parse(localStorage.getItem(k) ?? 'null')
      if (Array.isArray(value) && value.every((x) => typeof x === 'string')) saved.value = value
    } catch {
      /* Use role defaults when storage is unavailable. */
    }
  },
  { immediate: true },
)
const available = computed(() => items.value.filter((i) => i.to !== '/workspace'))
const showOrders = computed(
  () =>
    !editing.value &&
    !!key.value &&
    (appUser.value?.role === 'admin' || !!account.value) &&
    available.value.some((i) => i.to === '/orders'),
)
const pins = computed(() => {
  const role = appUser.value?.role
  const defaults =
    role === 'admin'
      ? ['/orders', '/warehouse', '/admin/accounts', '/inventory']
      : role === 'fin_customer'
        ? ['/finance/balances', '/orders', '/prices', '/chat']
        : ['/catalog', '/orders', '/receipts', '/chat']
  const paths = (editing.value ? draft.value : saved.value) ?? defaults
  return available.value.filter((i) => paths.includes(i.to)).sort((a, b) => paths.indexOf(a.to) - paths.indexOf(b.to))
})
const groups = computed(() =>
  editing.value
    ? [{ title: t('desk.pins'), links: available.value }]
    : [
        { title: t('desk.pins'), links: pins.value },
        { title: t('desk.rest'), links: available.value.filter((i) => !pins.value.includes(i)) },
      ].filter((g) => g.links.length),
)
function toggle(path: string) {
  const paths = pins.value.map((i) => i.to)
  draft.value = paths.includes(path) ? paths.filter((p) => p !== path) : [...paths, path]
}
function edit() {
  if (!editing.value) {
    draft.value = saved.value?.slice()
    editing.value = true
    return
  }
  saved.value = draft.value
  editing.value = false
  storageError.value = false
  if (key.value)
    try {
      if (!saved.value) localStorage.removeItem(key.value)
      else localStorage.setItem(key.value, JSON.stringify(saved.value))
    } catch {
      storageError.value = true
    }
}
</script>
<template>
  <div class="desk mx-auto max-w-5xl space-y-6 pb-6">
    <header
      class="flex items-center justify-between gap-3 rounded-2xl bg-gradient-to-br from-[#17674f] to-[#094838] p-5 text-white sm:p-7"
    >
      <h1 class="text-xl font-semibold break-words min-w-0 sm:text-2xl">{{ name }}</h1>
      <Button
        class="shrink-0 rounded-full bg-white text-[#104d3e] hover:bg-emerald-50 gap-2"
        :aria-pressed="editing"
        @click="edit"
      >
        <component :is="editing ? Check : SlidersHorizontal" class="size-4" />
        {{ editing ? t('common.done') : t('common.edit') }}
      </Button>
    </header>
    <p v-if="storageError" role="alert">{{ t('desk.storage') }}</p>
    <div v-if="editing" class="flex flex-wrap items-center gap-2 text-sm">
      <span class="mr-auto text-muted-foreground">{{ t('desk.hint') }}</span>
      <Button variant="outline" @click="draft = undefined">{{ t('desk.reset') }}</Button>
      <Button variant="ghost" @click="editing = false">{{ t('common.cancel') }}</Button>
    </div>
    <div class="grid gap-x-6 gap-y-5" :class="{ 'lg:grid-cols-2': showOrders }">
      <section
        v-for="group in groups"
        :key="group.title"
        :class="group.title === t('desk.pins') ? 'order-1' : 'order-3'"
      >
        <h2 class="mb-3 font-semibold">{{ group.title }}</h2>
        <div
          class="grid grid-cols-2 gap-3"
          :class="showOrders ? 'sm:grid-cols-4 lg:grid-cols-2' : 'sm:grid-cols-3 lg:grid-cols-4'"
        >
          <component
            v-for="item in group.links"
            :key="item.to"
            :is="editing ? 'button' : 'RouterLink'"
            v-bind="
              editing
                ? { type: 'button', 'aria-pressed': pins.includes(item), onClick: () => toggle(item.to) }
                : { to: item.to }
            "
            class="relative flex items-center gap-3 min-w-0 rounded-2xl border bg-card p-3 text-left shadow-sm hover:border-primary aria-pressed:border-primary aria-pressed:bg-accent"
          >
            <component :is="item.icon" class="shrink-0 size-9 rounded-xl bg-muted p-2 text-primary" />
            <span
              v-if="editing"
              aria-hidden="true"
              class="absolute top-1 right-1 rounded-full bg-primary text-primary-foreground text-xs px-1.5"
            >
              {{ pins.includes(item) ? pins.indexOf(item) + 1 : '' }}
            </span>
            <span
              v-else-if="item.to === '/chat' && unread"
              class="absolute top-1 right-1 rounded-full bg-primary px-2 text-sm text-primary-foreground"
            >
              {{ unread }}
            </span>
            <span
              class="text-sm font-semibold [overflow-wrap:anywhere]"
              :class="{ 'pr-4': editing || (item.to === '/chat' && unread) }"
            >
              {{ item.name }}
            </span>
          </component>
        </div>
      </section>
      <WorkspaceOrders
        v-if="showOrders"
        :key="key + ':' + account?.id + ':' + account?.parent_id"
        :admin="appUser?.role === 'admin'"
        :child="appUser?.role === 'customer' && !!account?.parent_id"
        class="order-2 lg:row-span-2 lg:col-start-2 lg:row-start-1"
      />
    </div>
  </div>
</template>
