<script setup lang="ts">
import MobileActions from '@/components/ui/MobileActions.vue'
import { computed, ref } from 'vue'
import { Trash2, Package } from 'lucide-vue-next'
import { accountRpc } from '@/lib/accountRpc'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
import Dialog from '@/components/ui/Dialog.vue'

const props = defineProps<{
  account: { id: string; email: string | null; full_name: string | null; scopes?: string[] | null }
  categories?: string[]
  protectedAccount?: boolean
}>()
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const accountName = computed(() => props.account.full_name || props.account.email || props.account.id)
const action = ref<'scope' | 'remove' | null>(null)
const selected = ref<string[]>([])
const query = ref('')
const saved = computed(() => props.account.scopes ?? [])
const summary = computed(() =>
  saved.value.length > 1
    ? t('testCustomer.scopeCount', { n: saved.value.length })
    : saved.value[0] || t('testCustomer.demo'),
)
const unchanged = computed(
  () => selected.value.length === saved.value.length && selected.value.every((name) => saved.value.includes(name)),
)
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return (props.categories ?? []).filter((name) => name.toLowerCase().includes(q))
})
const busy = ref(false)
const failed = ref(false)
function open(mode: 'scope' | 'remove') {
  query.value = ''
  selected.value = saved.value.filter((name) => props.categories?.includes(name))
  failed.value = false
  action.value = mode
}
async function save() {
  if (!action.value || busy.value) return
  busy.value = true
  failed.value = false
  try {
    const args = { p_user_id: props.account.id }
    if (action.value === 'scope') await accountRpc('set_test_scopes', { ...args, p_categories: selected.value })
    else await accountRpc('remove_managed_account', args)
    action.value = null
    emit('changed')
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Button
    v-if="categories"
    variant="outline"
    size="sm"
    class="min-w-0 max-md:h-auto max-md:min-h-11 max-md:flex-1 max-md:whitespace-normal max-md:text-xs"
    @click="open('scope')"
  >
    <Package class="size-4 shrink-0" />
    <span class="min-w-0 md:truncate max-md:[overflow-wrap:anywhere]">
      {{ t('testCustomer.scope') }} · {{ summary }}
    </span>
  </Button>
  <MobileActions :inline="protectedAccount" :label="t('common.more') + ' · ' + accountName" v-slot="{ mobile }">
    <div v-if="mobile" class="mx-3 mb-1 truncate border-b py-2 text-xs font-semibold text-muted-foreground">
      {{ accountName }}
    </div>
    <slot />
    <Button
      v-if="!protectedAccount"
      variant="ghost"
      size="icon"
      class="shrink-0 text-destructive"
      :title="t('testCustomer.remove')"
      :aria-label="t('testCustomer.remove') + ' ' + (account.email || account.full_name)"
      @click="open('remove')"
    >
      <Trash2 class="size-4" />
      <span class="action-label hidden">{{ t('testCustomer.remove') }}</span>
    </Button>
  </MobileActions>
  <Dialog
    :open="!!action"
    :busy="busy"
    :title="action === 'scope' ? t('testCustomer.scope') : t('testCustomer.remove')"
    :description="[account.full_name, account.email].filter(Boolean).join(' · ')"
    @update:open="!$event && (action = null)"
  >
    <p class="text-sm text-muted-foreground">
      {{ action === 'scope' ? t('testCustomer.scopeHint') : t('testCustomer.removeHint') }}
    </p>
    <div v-if="action === 'scope'" class="mt-3 space-y-2">
      <input
        v-model="query"
        type="search"
        :aria-label="t('testCustomer.scopeSearch')"
        :placeholder="t('testCustomer.scopeSearch')"
        class="w-full rounded-lg border bg-background px-3 py-2 text-base"
      />
      <div class="flex items-center justify-between text-sm">
        <span aria-live="polite" class="font-medium text-primary">
          {{ selected.length ? t('testCustomer.scopeCount', { n: selected.length }) : t('testCustomer.demo') }}
        </span>
        <Button variant="ghost" size="sm" :disabled="busy || !selected.length" @click="selected = []">
          {{ t('common.clear') }}
        </Button>
      </div>
      <div
        role="group"
        :aria-label="t('testCustomer.scope')"
        class="max-h-[min(38dvh,22rem)] divide-y overflow-y-auto overscroll-contain rounded-xl border"
      >
        <label
          v-for="name in filtered"
          :key="name"
          class="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted focus-within:ring-2 focus-within:ring-inset focus-within:ring-primary"
          :class="selected.includes(name) ? 'bg-primary/5 text-primary font-semibold' : ''"
        >
          <input
            v-model="selected"
            type="checkbox"
            :value="name"
            :disabled="busy"
            class="size-5 shrink-0 accent-primary"
          />
          <span class="break-all">{{ name }}</span>
        </label>
        <p v-if="!filtered.length" class="p-5 text-center text-sm text-muted-foreground">
          {{ t('testCustomer.scopeEmpty') }}
        </p>
      </div>
    </div>
    <p v-if="failed" role="alert" class="form-error">{{ t('feedback.failed') }}</p>
    <div class="mt-5 flex justify-end gap-2">
      <Button variant="outline" :disabled="busy" @click="action = null">{{ t('common.cancel') }}</Button>
      <Button
        :variant="action === 'remove' ? 'destructive' : 'default'"
        :loading="busy"
        :disabled="action === 'scope' && unchanged"
        @click="save"
      >
        {{ action === 'scope' ? t('common.save') : t('testCustomer.remove') }}
      </Button>
    </div>
  </Dialog>
</template>
