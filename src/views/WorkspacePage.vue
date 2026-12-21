<script setup lang="ts">
import CustomerBookmarks from '@/views/CustomerBookmarks.vue'
import { supabase } from '@/lib/supabase'
import { computed, inject, ref, watch } from 'vue'
import WorkspaceOrders from './WorkspaceOrders.vue'
import Card from '@/components/ui/Card.vue'
import { UserRound, Pin, LayoutGrid, Check, SlidersHorizontal } from 'lucide-vue-next'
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
let revision = 0
async function sync(user: string, write = false) {
  const current = ++revision
  try {
    const table = (supabase as any).from('workspace_layouts')
    const result = write
      ? await table.upsert({ user_id: user, pins: saved.value ?? null })
      : await table.select('pins').eq('user_id', user).maybeSingle()
    if (current !== revision || editing.value || appUser.value?.id !== user) return
    if (result.error) throw result.error
    if (!write && result.data && (result.data.pins === null || Array.isArray(result.data.pins))) {
      saved.value = result.data.pins ?? undefined
      localStorage.setItem(key.value, JSON.stringify(saved.value ?? null))
    }
  } catch {
    if (current === revision) storageError.value = true
  }
}
const key = computed(() => (appUser.value?.id ? 'tileport:desk:' + appUser.value.id : ''))
watch(
  key,
  (k) => {
    editing.value = false
    storageError.value = false
    saved.value = undefined
    if (!k) return
    void sync(appUser.value!.id)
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
  if (appUser.value) void sync(appUser.value.id, true)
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
  <div class="desk space-y-3 md:space-y-4 pb-4">
    <Card class="flex items-center gap-3 p-2 sm:p-3">
      <UserRound class="size-9 shrink-0 rounded-xl bg-accent text-primary p-2" />
      <h1 class="flex-1 font-semibold [overflow-wrap:anywhere] min-w-0">{{ name }}</h1>
      <Button variant="outline" class="shrink-0 gap-2 min-h-11" :aria-pressed="editing" @click="edit">
        <component :is="editing ? Check : SlidersHorizontal" class="size-4" />
        {{ editing ? t('common.done') : t('common.edit') }}
      </Button>
    </Card>
    <CustomerBookmarks
      v-if="!editing && appUser && ['customer', 'fin_customer'].includes(appUser.role)"
      :user="appUser.id"
    />
    <p v-if="storageError" role="alert">{{ t('desk.syncError') }}</p>
    <div v-if="editing" class="flex flex-wrap items-center gap-2 text-sm">
      <span class="mr-auto text-muted-foreground">{{ t('desk.hint') }}</span>
      <Button variant="outline" @click="draft = undefined">{{ t('desk.reset') }}</Button>
      <Button variant="ghost" @click="editing = false">{{ t('common.cancel') }}</Button>
    </div>
    <div
      class="grid items-start gap-3 md:gap-4"
      :class="{ 'lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-[auto_1fr]': showOrders }"
    >
      <section
        v-for="group in groups"
        :key="group.title"
        :class="group.title === t('desk.pins') ? 'order-1' : 'order-3'"
      >
        <Card class="overflow-hidden">
          <h2 class="flex items-center gap-2 px-4 py-3 border-b text-sm font-semibold">
            <component :is="group.title === t('desk.pins') ? Pin : LayoutGrid" class="size-4 text-primary" />
            {{ group.title }}
          </h2>
          <div
            class="grid grid-cols-2 p-2 gap-1.5 sm:p-3"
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
              class="relative flex items-center gap-2 min-w-0 min-h-12 rounded-xl border p-2 text-left hover:bg-accent hover:border-primary/40 aria-pressed:border-primary aria-pressed:bg-accent"
              :class="group.title === t('desk.pins') ? 'border-border/70 bg-muted/30' : 'border-transparent'"
            >
              <component :is="item.icon" class="shrink-0 size-5 text-primary" />
              <span
                v-if="editing && pins.includes(item)"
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
        </Card>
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
