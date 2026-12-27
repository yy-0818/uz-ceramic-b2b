<script setup lang="ts">
import { onPageRefresh } from '@/composables/usePageRefresh'
import { pageRead, invalidatePages } from '@/lib/pageCache'

import DirectorySkeleton from '@/views/settings/DirectorySkeleton.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { customerDirectory, readCustomerDirectory } from '@/lib/customerDirectory'
import { supabase } from '@/lib/supabase'
import { useCustomerAuth } from '@/composables/useCustomerAuth'
import { useI18n } from '@/lib/i18n'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import { PopoverRoot, PopoverTrigger, PopoverPortal, PopoverContent, PopoverArrow } from 'radix-vue'
import { ChevronDown, RefreshCw, Search, Info } from 'lucide-vue-next'
import { confirmAction, notify } from '@/composables/useFeedback'
type Child = {
  id: string
  name: string
  inn?: string
  company?: string | null
  active: boolean
  bound: boolean
  review: boolean
  inventory: boolean
  reservations: boolean
  prices: boolean
  balance: boolean
}
const { t } = useI18n()
const auth = useCustomerAuth()
const permissions = ref<Child[]>([])
const rows = computed(() => {
  const live = new Map(customerDirectory.value.map((a) => [a.id, a]))
  return permissions.value
    .map((row) => {
      const customer = live.get(row.id)
      return {
        ...row,
        review: row.review !== false,
        inventory: row.inventory !== false,
        reservations: row.reservations === true,
        inn: customer?.inn,
        company: customer?.contract_company,
        name: customer?.account_name ?? row.name,
        active: row.active && customer?.status === 'active',
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
})
const props = defineProps<{ hidden?: boolean }>()
const busy = ref(false)
const query = ref('')
const mode = ref('all')
const list = ref<HTMLElement>()
const groups = computed(() => [
  { key: 'all', count: rows.value.length },
  { key: 'bound', count: rows.value.filter((r) => r.bound).length },
  { key: 'unbound', count: rows.value.filter((r) => !r.bound).length },
])
const filtered = computed(() =>
  rows.value.filter(
    (r) =>
      (mode.value === 'all' || r.bound === (mode.value === 'bound')) &&
      [r.name, r.inn, r.company].join(' ').toLowerCase().includes(query.value.trim().toLowerCase()),
  ),
)
watch([query, mode], () => list.value?.scrollTo(0, 0))
const sending = ref('')

const secret = ref<{ name: string; password: string } | null>(null)
const error = ref('')
const link = ref({ id: '', url: '' })
async function load(force = false, keepLink = false) {
  busy.value = true
  if (!keepLink) link.value = { id: '', url: '' }
  const result = await pageRead(
    'children:list',
    60000,
    async () => {
      const result = await supabase.rpc('customer_children' as never)
      if (result.error) throw result.error
      return result
    },
    force,
  ).catch((error: Error) => ({ data: null, error }))
  error.value = result.error?.message ?? ''
  permissions.value = (result.data ?? []) as Child[]
  busy.value = false
}
onMounted(load)
const keys = ['balance', 'prices', 'inventory', 'reservations', 'review'] as const
type Permission = (typeof keys)[number]
const pending = computed(
  () =>
    Object.fromEntries(
      keys.map((k) => [k, filtered.value.filter((r) => r.active && !r[k]).map((r) => r.id)]),
    ) as Record<Permission, string[]>,
)
async function applyPermission(targets: string[], permission: Permission, enabled: boolean) {
  const { data, error } = await supabase.rpc('checked_permissions' as never, { targets, permission, enabled } as never)
  if (error?.message === 'PERMISSION_CHANGED') {
    await load(true)
    throw Error(t('members.conflict'))
  }
  if (error || data !== targets.length) throw new Error(error?.message ?? t('feedback.failed'))
  const ids = new Set(targets)
  for (const row of permissions.value) if (ids.has(row.id)) row[permission] = enabled
  invalidatePages('children', 'prices', 'balances', 'inventory', 'directory')
}
async function enableAll(key: Permission) {
  showBulk.value = false
  const ids = pending.value[key]
  if (busy.value || !ids.length) return
  if (
    !(await confirmAction({
      title: t('child.' + key),
      description: t('child.enableConfirm', { count: ids.length }),
      confirmText: t('child.enableAll'),
    }))
  )
    return
  busy.value = true
  try {
    await applyPermission(ids, key, true)
  } catch (e) {
    notify.error(e instanceof Error ? e.message : t('feedback.failed'))
  } finally {
    busy.value = false
  }
}
async function change(row: Child, key: Permission | 'resetPassword' | 'invite') {
  if (busy.value) return
  if (
    key === 'invite' &&
    link.value.id === row.id &&
    !(await confirmAction({ title: row.name, description: t('child.hint'), confirmText: t('child.renew') }))
  )
    return
  if (
    key === 'review' &&
    row.review &&
    !(await confirmAction({ title: row.name, description: t('child.bypass'), confirmText: t('child.disable') }))
  )
    return
  if (
    key === 'resetPassword' &&
    !(await confirmAction({
      title: row.name,
      description: t('child.resetHint'),
      confirmText: t('child.resetPassword'),
    }))
  )
    return
  sending.value = row.id
  busy.value = true
  try {
    if (key === 'resetPassword') {
      const password = await auth.resetPassword(row.id)
      secret.value = { name: row.name, password }
    } else if (key === 'invite') {
      link.value = { id: row.id, url: (await auth.createInvite(row.id)).url }
      invalidatePages('children')
    } else {
      await applyPermission([row.id], key, !row[key])
    }
  } catch (e) {
    notify.error(e instanceof Error ? e.message : t('feedback.failed'))
  } finally {
    sending.value = ''
    busy.value = false
  }
}
async function copy() {
  try {
    await navigator.clipboard.writeText(link.value.url)
    notify.success(t('admin.invites.copied'))
  } catch {
    notify.error(t('feedback.failed'))
  }
}
const showBulk = ref(false)

const pullEnabled = onPageRefresh(
  async () => {
    const [permissions, directory] = await Promise.allSettled([load(true, true), readCustomerDirectory()])
    return permissions.status === 'fulfilled' && directory.status === 'fulfilled' && !error.value
  },
  { busy: () => busy.value || !!sending.value, when: () => !props.hidden },
)
</script>
<template>
  <section class="glass child-panel min-w-0 rounded-2xl border overflow-hidden">
    <header class="px-2 py-1 sm:px-4 sm:py-2">
      <h2 class="sr-only">{{ t('child.title') }}</h2>
      <div class="flex items-center sm:gap-1">
        <div class="flex flex-1 min-w-0 overflow-x-auto items-center">
          <button
            v-for="g in groups"
            :key="g.key"
            class="status-filter rounded-full px-1.5 sm:px-3 min-h-10 shrink-0 text-xs font-medium"
            :class="mode === g.key ? 'bg-primary text-primary-foreground' : 'hover:bg-muted text-muted-foreground'"
            :aria-pressed="mode === g.key"
            @click="mode = g.key"
          >
            {{ t('child.' + g.key) }} · {{ g.count }}
          </button>
        </div>
        <PopoverRoot>
          <PopoverTrigger
            type="button"
            class="grid size-11 shrink-0 place-items-center rounded-full hover:bg-muted text-muted-foreground data-[state=open]:bg-accent data-[state=open]:text-primary"
            :aria-label="t('child.help')"
          >
            <Info class="size-4" />
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              :aria-label="t('child.help')"
              side="bottom"
              align="end"
              :side-offset="5"
              :collision-padding="12"
              class="z-[100] w-72 max-w-[calc(100vw-24px)] rounded-2xl border bg-card p-3 text-card-foreground shadow-lg outline-none"
            >
              <PopoverArrow class="fill-card" :width="16" :height="8" />
              <p class="max-h-[min(45dvh,16rem)] overflow-y-auto text-sm leading-relaxed">{{ t('child.hint') }}</p>
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
        <button
          v-if="!pullEnabled"
          class="size-11 grid place-items-center shrink-0 rounded-full hover:bg-muted"
          :disabled="busy"
          :aria-label="t('child.refresh')"
          @click="load(true)"
        >
          <RefreshCw class="size-4" :class="{ 'animate-spin': busy && !sending }" />
        </button>
      </div>
      <div class="flex items-center gap-2 pb-1">
        <label class="relative min-w-0 flex-1">
          <Search class="absolute left-3 top-3 size-4 text-muted-foreground" />
          <input
            v-model="query"
            type="search"
            class="border bg-background/70 rounded-xl pl-9 pr-3 h-10 w-full text-sm"
            :placeholder="t('child.search')"
            :aria-label="t('child.search')"
          />
        </label>

        <PopoverRoot v-model:open="showBulk">
          <PopoverTrigger type="button" class="bulk-mobile text-xs font-semibold text-primary min-h-11 max-w-[35%]">
            {{ t('child.enableAll') }}
            <ChevronDown class="inline size-4 transition-transform" :class="{ 'rotate-180': showBulk }" />
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              :aria-label="t('child.enableAll')"
              side="bottom"
              align="end"
              :side-offset="4"
              :collision-padding="12"
              class="menu-surface w-64 overflow-visible p-1.5 outline-none"
            >
              <PopoverArrow class="fill-popover" :width="16" :height="8" />
              <div
                class="max-h-[min(55dvh,calc(var(--radix-popover-content-available-height)-1rem))] overflow-y-auto overscroll-contain"
              >
                <button
                  v-for="key in keys"
                  :key="key"
                  type="button"
                  class="menu-option w-full md:min-h-11 justify-between gap-3 text-left hover:bg-accent focus-visible:bg-accent disabled:opacity-50"
                  :disabled="busy || !pending[key].length"
                  @click="enableAll(key)"
                >
                  <span>{{ t('child.' + key) }}</span>
                  <span class="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary tabular-nums">
                    {{ pending[key].length }}
                  </span>
                </button>
              </div>
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
      </div>
    </header>
    <div ref="list" class="max-h-[min(62dvh,46rem)] overflow-y-auto divide-y border-t" :aria-busy="busy">
      <div class="line headings sticky top-0 z-10 bg-muted text-xs text-muted-foreground font-medium">
        <span>{{ t('child.title') }} · {{ filtered.length }}</span>
        <div v-for="key in keys" :key="key" class="flex flex-col items-center gap-1">
          <span>{{ t('child.' + key) }}</span>
          <button
            class="rounded-lg bg-primary/10 px-2 py-1 font-medium text-primary hover:bg-primary/20 disabled:opacity-50"
            :disabled="busy || !pending[key].length"
            :aria-label="t('child.' + key) + ' · ' + t('child.enableAll')"
            @click="enableAll(key)"
          >
            {{ t('child.enableAll') }}
          </button>
        </div>
        <span></span>
      </div>
      <p v-if="error && pullEnabled" role="alert" class="p-5 text-destructive">{{ error }}</p>
      <button v-else-if="error" class="p-5 text-destructive" @click="load(true)">{{ error }} ↻</button>
      <DirectorySkeleton v-else-if="busy && !rows.length" panel="children" rows-only />
      <p v-else-if="!filtered.length" class="p-8 text-center text-muted-foreground text-sm" role="status">
        {{ busy ? t('common.loading') : t('child.empty') }}
      </p>
      <div
        v-for="row in filtered"
        :key="row.id"
        class="hover:bg-primary/5"
        :class="{ 'bg-primary/5': link.id === row.id }"
      >
        <div class="line">
          <div class="identity min-w-0">
            <strong class="block text-sm break-words">{{ row.name }}</strong>
            <small v-if="row.inn && row.inn !== '-'" class="text-muted-foreground tabular-nums">
              INN {{ row.inn }}
            </small>
            <p v-if="row.company" class="company text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere]">
              <span class="sr-only">{{ t('funds.company') }} ·</span>
              {{ row.company }}
            </p>
          </div>
          <button
            v-for="key in keys"
            :key="key"
            role="switch"
            :aria-label="t('child.' + key) + ' · ' + row.name"
            :aria-checked="row[key]"
            :disabled="busy || !row.active"
            class="permission flex items-center gap-2 min-h-10 text-xs disabled:opacity-60"
            @click="change(row, key)"
          >
            <span class="rounded-full p-1 w-9 shrink-0" :class="row[key] ? 'bg-primary' : 'bg-muted-foreground/65'">
              <span
                class="block size-3 rounded-full bg-white transition-transform"
                :class="{ 'translate-x-4': row[key] }"
              />
            </span>
            <span class="mobile-label">{{ t('child.' + key) }}</span>
          </button>
          <div class="action justify-self-end">
            <Button
              v-if="row.bound && row.active"
              size="sm"
              variant="outline"
              :disabled="busy"
              @click="change(row, 'resetPassword')"
            >
              {{ t('child.resetPassword') }}
            </Button>
            <span
              v-else-if="!row.active"
              class="text-xs font-medium"
              :class="row.active ? 'text-primary' : 'text-muted-foreground'"
            >
              {{ t('admin.accounts.inactive') }}
            </span>
            <Button
              v-else
              size="sm"
              variant="outline"
              class="text-primary"
              :disabled="busy"
              @click="change(row, 'invite')"
            >
              {{ link.id === row.id ? t('child.renew') : t('admin.invites.generateBtn') }}
            </Button>
          </div>
        </div>
        <div v-if="link.id === row.id" class="flex gap-2 px-4 pb-3">
          <input
            readonly
            :aria-label="t('admin.invites.colUrl')"
            :value="link.url"
            class="min-w-0 flex-1 rounded-md bg-background px-2 text-xs"
            @focus="($event.target as HTMLInputElement).select()"
          />
          <Button size="sm" @click="copy">{{ t('admin.invites.copyLink') }}</Button>
        </div>
      </div>
    </div>
    <Dialog v-if="secret" open :title="secret.name" :description="t('child.temporary')" @update:open="secret = null">
      <code class="block select-all break-all rounded-lg bg-muted p-3">{{ secret.password }}</code>
    </Dialog>
  </section>
</template>
<style scoped>
.child-panel {
  container-type: inline-size;
}
.line {
  display: grid;
  grid-template-columns: minmax(0, 1fr) repeat(5, 5.5rem) 9rem;
  align-items: center;
  gap: 0.5rem;
  padding: 0.55rem 1.25rem;
}
.headings,
.permission {
  justify-content: center;
  text-align: center;
}
.headings span:first-child {
  text-align: left;
}
.bulk-mobile,
.mobile-label {
  display: none;
}
@container (max-width: 55rem) {
  .bulk-mobile {
    display: block;
  }
  .line {
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0.25rem 0;
    padding: 0.625rem;
  }
  .identity {
    display: contents;
  }
  .identity strong,
  .identity small {
    grid-column: 1/4;
    overflow-wrap: anywhere;
  }
  .identity small {
    font-size: 0.7rem;
  }
  .company {
    grid-row: 3;
    grid-column: 1/-1;
    margin-bottom: 0.125rem;
  }
  .action {
    grid-row: 1/3;
    grid-column: 4/6;
    max-width: 100%;
  }
  .action :deep(button) {
    max-width: 100%;
    white-space: normal;
    height: auto;
    min-height: 2.75rem;
    padding: 0.25rem 0.5rem;
    font-size: 0.75rem;
    overflow-wrap: anywhere;
  }
  .headings {
    display: none;
  }
  .mobile-label {
    display: inline;
    overflow-wrap: anywhere;
  }
  .permission {
    grid-row: 4;
    align-self: stretch;
    justify-content: flex-start;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.6875rem;
    letter-spacing: -0.02em;
    line-height: 1.3;
    min-height: 3rem;
    background: hsl(var(--muted) / 0.55);
    padding: 0.375rem 0;
  }
  .permission:first-of-type {
    grid-column: 1;
    border-radius: 0.625rem 0 0 0.625rem;
  }
  .permission:last-of-type {
    border-radius: 0 0.625rem 0.625rem 0;
  }
}
@container (max-width: 21rem) {
  .status-filter {
    font-size: 0.6875rem;
    padding-inline: 0.125rem;
    word-spacing: -0.06rem;
  }
}
</style>
