<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  DropdownMenuRoot,
  DropdownMenuTrigger,
  DropdownMenuPortal,
  DropdownMenuContent,
  DropdownMenuItem,
} from 'radix-vue'
import { ChevronDown, ChevronLeft, ChevronRight, MoreHorizontal, RefreshCw, Search, Star } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { customerDirectoryUpdatedAt } from '@/lib/customerDirectory'
import { useAccounts, type Account } from '@/composables/useAccounts'
import { useStockGroups, type StockGroup } from '@/composables/useStockGroups'
import { useCustomerAuth } from '@/composables/useCustomerAuth'
import { useCustomerInvites } from '@/composables/useCustomerInvites'
import { notify } from '@/composables/useFeedback'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Badge from '@/components/ui/Badge.vue'
import ParentEditDialog from './accounts-admin/ParentEditDialog.vue'
import AssignStockDialog from './accounts-admin/AssignStockDialog.vue'
import InviteDialog from './accounts-admin/InviteDialog.vue'
import ResetPasswordDialog from './accounts-admin/ResetPasswordDialog.vue'

const { t } = useI18n()
const accounts = useAccounts()
const stocks = useStockGroups()
const customerAuth = useCustomerAuth()
const invites = useCustomerInvites()
const parents = ref<Account[]>([])
const subs = ref<Account[]>([])
const loading = ref(false)
const saving = ref(false)
const error = ref<string | null>(null)
const dialogError = ref<string | null>(null)
const search = ref('')
const includeArchived = ref(false)
const expanded = ref(new Set<string>())
const selected = ref<string[]>([])
const page = ref(1)
const pageSize = 12
const loginOpen = ref(false)
const stockOpen = ref(false)
const inviteOpen = ref(false)
const resetOpen = ref(false)
const target = ref<Account | null>(null)
const stockList = ref<StockGroup[]>([])
const stockCodes = ref<string[]>([])
const stockTargets = ref<string[]>([])
const tempPassword = ref<string | null>(null)
const inviteResult = ref<{ url: string; loginEmail: string; expiresAt: string; token: string } | null>(null)
const anyDialog = computed(() => loginOpen.value || stockOpen.value || inviteOpen.value || resetOpen.value)
const filtered = computed(() => {
  const query = search.value.trim().toLowerCase()
  return parents.value.filter(
    (parent) =>
      !query ||
      parent.account_name.toLowerCase().includes(query) ||
      subs.value.some(
        (sub) => sub.parent_id === parent.id && `${sub.account_name} ${sub.inn}`.toLowerCase().includes(query),
      ),
  )
})
const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)))
const paged = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const children = (id: string) => subs.value.filter((sub) => sub.parent_id === id)
const updatedAt = computed(() =>
  customerDirectoryUpdatedAt.value ? new Date(customerDirectoryUpdatedAt.value).toLocaleTimeString() : '—',
)
const toggle = (id: string) => {
  const next = new Set(expanded.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expanded.value = next
}
const load = async () => {
  if (loading.value) return
  loading.value = true
  error.value = null
  try {
    const data = await accounts.fetchTree(includeArchived.value)
    parents.value = data.parents.sort((a, b) => a.account_name.localeCompare(b.account_name))
    subs.value = data.subs
    selected.value = selected.value.filter((id) =>
      parents.value.some((parent) => parent.id === id && !parent.uzi_erp_archived),
    )
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('feedback.failed')
  } finally {
    loading.value = false
  }
}
const begin = (parent: Account | null) => {
  target.value = parent
  dialogError.value = null
}
const editLogin = (parent: Account) => {
  begin(parent)
  loginOpen.value = true
}
const saveLogin = async ({ form }: { form: { login_email: string } }) => {
  if (!target.value || saving.value) return
  saving.value = true
  dialogError.value = null
  try {
    await accounts.updateParent(target.value.id, { login_email: form.login_email || null })
    loginOpen.value = false
    notify.success(t('feedback.saved'))
    await load()
  } catch (cause) {
    dialogError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  } finally {
    saving.value = false
  }
}
const editStock = async (parent: Account | null) => {
  begin(parent)
  stockTargets.value = parent ? [parent.id] : [...selected.value]
  if (!stockTargets.value.length) return
  saving.value = true
  try {
    stockList.value = await stocks.fetchAll()
    stockCodes.value = await stocks.fetchAssignedForParent(stockTargets.value[0]!)
    stockOpen.value = true
  } catch (cause) {
    notify.error(cause instanceof Error ? cause.message : t('feedback.failed'))
  } finally {
    saving.value = false
  }
}
const saveStock = async ({ codes }: { codes: string[] }) => {
  if (saving.value) return
  saving.value = true
  dialogError.value = null
  try {
    for (const id of stockTargets.value) await stocks.assignForParent(id, codes)
    stockOpen.value = false
    notify.success(t('feedback.saved'))
  } catch (cause) {
    dialogError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  } finally {
    saving.value = false
  }
}
const openInvite = (parent: Account) => {
  begin(parent)
  inviteResult.value = null
  invites.invites.value = []
  inviteOpen.value = true
}
const generateInvite = async () => {
  if (!target.value || saving.value) return
  saving.value = true
  dialogError.value = null
  try {
    const { url, loginEmail, token } = await customerAuth.createInvite(
      target.value.id,
      target.value.account_name,
      target.value.id,
    )
    inviteResult.value = { url, loginEmail, token, expiresAt: new Date(Date.now() + 7 * 86400000).toISOString() }
  } catch (cause) {
    dialogError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  } finally {
    saving.value = false
  }
}
const history = async () => {
  if (!target.value) return
  try {
    await invites.fetchForAccount(target.value.id)
  } catch (cause) {
    dialogError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  }
}
const revoke = async (id: string) => {
  try {
    await invites.revokeInvite(id)
    notify.success(t('feedback.saved'))
  } catch (cause) {
    notify.error(cause instanceof Error ? cause.message : t('feedback.failed'))
  }
}
const openReset = (parent: Account) => {
  begin(parent)
  tempPassword.value = null
  resetOpen.value = true
}
const generatePassword = async () => {
  if (!target.value || saving.value) return
  saving.value = true
  dialogError.value = null
  try {
    tempPassword.value = await customerAuth.resetPassword(target.value.id)
  } catch (cause) {
    dialogError.value = cause instanceof Error ? cause.message : t('feedback.failed')
  } finally {
    saving.value = false
  }
}
const setMain = async (parent: string, sub: string) => {
  if (saving.value) return
  saving.value = true
  try {
    await accounts.setMain(parent, sub)
    await load()
  } catch (cause) {
    notify.error(cause instanceof Error ? cause.message : t('feedback.failed'))
  } finally {
    saving.value = false
  }
}
watch([search, includeArchived], () => {
  page.value = 1
})
watch(includeArchived, () => void load())
watch(pageCount, (count) => {
  page.value = Math.min(page.value, count)
})
let timer: ReturnType<typeof setInterval> | undefined
const refreshVisible = () => {
  if (!document.hidden && !anyDialog.value && !saving.value) void load()
}
onMounted(() => {
  void load()
  timer = setInterval(refreshVisible, 30_000)
  window.addEventListener('focus', refreshVisible)
  document.addEventListener('visibilitychange', refreshVisible)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  window.removeEventListener('focus', refreshVisible)
  document.removeEventListener('visibilitychange', refreshVisible)
})
</script>

<template>
  <div class="space-y-4">
    <header class="rounded-2xl border bg-card p-4 sm:p-6">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h1 class="page-title">{{ t('admin.accounts.title') }}</h1>
          <p class="page-description">{{ t('externalCustomers.description') }}</p>
        </div>
        <Button variant="outline" :disabled="loading" @click="load">
          <RefreshCw class="mr-2 h-4 w-4" :class="{ 'animate-spin': loading }" />
          {{ t('common.refresh') }}
        </Button>
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <Badge variant="secondary">UziERP</Badge>
        <span>{{ t('externalCustomers.updated', { time: updatedAt }) }}</span>
        <span>{{ t('externalCustomers.count', { parents: parents.length, customers: subs.length }) }}</span>
      </div>
    </header>
    <p v-if="error" role="alert" class="form-error">{{ error }} {{ t('externalCustomers.retryHint') }}</p>
    <div class="rounded-xl border bg-card p-3 sm:p-4 space-y-3">
      <div class="relative">
        <Search class="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          v-model="search"
          class="pl-9"
          :placeholder="t('externalCustomers.search')"
          :aria-label="t('externalCustomers.search')"
        />
      </div>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <label class="flex min-h-11 items-center gap-2 text-xs text-muted-foreground">
          <input v-model="includeArchived" type="checkbox" />
          {{ t('externalCustomers.showUnavailable') }}
        </label>
        <Button v-if="selected.length" variant="outline" :disabled="saving" @click="editStock(null)">
          {{ t('externalCustomers.batchStock', { n: selected.length }) }}
        </Button>
      </div>
    </div>
    <p v-if="loading && !parents.length" role="status" class="py-8 text-center text-muted-foreground">
      {{ t('common.loading') }}
    </p>
    <p
      v-else-if="!filtered.length && !error"
      class="rounded-xl border border-dashed p-8 text-center text-muted-foreground"
    >
      {{ t('externalCustomers.empty') }}
    </p>
    <section v-for="parent in paged" :key="parent.id" class="overflow-hidden rounded-xl border bg-card">
      <div class="flex items-center gap-2 p-3 sm:p-4">
        <input
          v-if="!parent.uzi_erp_archived"
          v-model="selected"
          type="checkbox"
          :value="parent.id"
          :aria-label="parent.account_name"
        />
        <button
          class="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
          :aria-expanded="expanded.has(parent.id)"
          @click="toggle(parent.id)"
        >
          <ChevronDown
            class="h-4 w-4 shrink-0 transition-transform"
            :class="{ '-rotate-90': !expanded.has(parent.id) }"
          />
          <span class="min-w-0">
            <span class="block break-words text-sm font-semibold">{{ parent.account_name }}</span>
            <span class="block text-xs text-muted-foreground">
              {{ children(parent.id).length }} {{ t('admin.accounts.subsUnit') }}
            </span>
          </span>
        </button>
        <Badge :variant="parent.status === 'active' ? 'secondary' : 'outline'">
          {{ parent.status === 'active' ? t('admin.accounts.active') : t('admin.accounts.inactive') }}
        </Badge>
        <DropdownMenuRoot v-if="!parent.uzi_erp_archived">
          <DropdownMenuTrigger
            data-row-menu
            :aria-label="t('externalCustomers.actions', { name: parent.account_name })"
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-muted"
          >
            <MoreHorizontal class="h-5 w-5" />
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent
              align="end"
              :collision-padding="12"
              class="z-[60] min-w-44 rounded-xl border bg-popover p-1 shadow-xl"
            >
              <DropdownMenuItem class="account-action" @select="editLogin(parent)">
                {{ t('externalCustomers.loginSettings') }}
              </DropdownMenuItem>
              <DropdownMenuItem class="account-action" @select="editStock(parent)">
                {{ t('admin.accounts.menuAssign') }}
              </DropdownMenuItem>
              <DropdownMenuItem class="account-action" @select="openInvite(parent)">
                {{ t('admin.accounts.menuInvite') }}
              </DropdownMenuItem>
              <DropdownMenuItem class="account-action" @select="openReset(parent)">
                {{ t('admin.accounts.menuReset') }}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
      </div>
      <div v-if="expanded.has(parent.id)" class="divide-y border-t bg-muted/15 px-3 sm:px-4">
        <div v-for="sub in children(parent.id)" :key="sub.id" class="flex flex-wrap items-center gap-2 py-3">
          <div class="min-w-0 flex-1 basis-40">
            <p class="break-words text-sm font-medium">{{ sub.account_name }}</p>
            <p class="mt-1 text-xs text-muted-foreground">
              {{ sub.account_type }} · {{ t('admin.accounts.subInnLabel') }} {{ sub.inn }}
            </p>
          </div>
          <Badge :variant="sub.status === 'active' ? 'secondary' : 'outline'">
            {{ sub.status === 'active' ? t('admin.accounts.active') : t('admin.accounts.inactive') }}
          </Badge>
          <Button
            v-if="!sub.uzi_erp_archived"
            size="icon"
            variant="ghost"
            :disabled="saving"
            :aria-label="t('admin.accounts.setMain')"
            @click="setMain(parent.id, sub.id)"
          >
            <Star class="h-4 w-4" :class="{ 'fill-amber-400 text-amber-500': sub.is_main }" />
          </Button>
        </div>
      </div>
    </section>
    <nav
      v-if="pageCount > 1"
      class="flex items-center justify-center gap-3"
      :aria-label="t('externalCustomers.pagination')"
    >
      <Button
        variant="outline"
        size="icon"
        :disabled="page <= 1"
        :aria-label="t('externalCustomers.previous')"
        @click="page--"
      >
        <ChevronLeft class="h-4 w-4" />
      </Button>
      <span class="text-sm">{{ page }} / {{ pageCount }}</span>
      <Button
        variant="outline"
        size="icon"
        :disabled="page >= pageCount"
        :aria-label="t('externalCustomers.next')"
        @click="page++"
      >
        <ChevronRight class="h-4 w-4" />
      </Button>
    </nav>
    <ParentEditDialog
      v-model:open="loginOpen"
      :target="target"
      :loading="saving"
      :server-error="dialogError"
      @submit="saveLogin"
    />
    <AssignStockDialog
      v-model:open="stockOpen"
      :target="target"
      :stock-groups="stockList"
      :initial-codes="stockCodes"
      :apply-count="stockTargets.length"
      :loading="saving"
      :server-error="dialogError"
      @submit="saveStock"
    />
    <InviteDialog
      v-model:open="inviteOpen"
      :target="target"
      :inv-mgr="invites"
      :invite-result="inviteResult"
      :loading="saving"
      :server-error="dialogError"
      @generate="generateInvite"
      @fetch-history="history"
      @revoke="revoke"
    />
    <ResetPasswordDialog
      v-model:open="resetOpen"
      :target="target"
      :loading="saving"
      :temp-password="tempPassword"
      :server-error="dialogError"
      @generate="generatePassword"
    />
  </div>
</template>

<style scoped>
.account-action {
  display: flex;
  align-items: center;
  min-height: 44px;
  padding: 0.5rem 0.75rem;
  border-radius: 0.5rem;
  font-size: 0.875rem;
  cursor: pointer;
  outline: none;
}
.account-action[data-highlighted] {
  background: hsl(var(--muted));
}
</style>
