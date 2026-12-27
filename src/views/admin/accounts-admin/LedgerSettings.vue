<script setup lang="ts">
import MobileActions from '@/components/ui/MobileActions.vue'
import Select from '@/components/ui/Select.vue'
import { computed, ref } from 'vue'
import { Settings2 } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import Dialog from '@/components/ui/Dialog.vue'
import { useI18n } from '@/lib/i18n'
import { accountRpc } from '@/lib/accountRpc'
import { getAuthState } from '@/composables/useAuth'
import type { Database } from '@/types/database'

const props = defineProps<{ parents: { id: string; account_name: string }[] }>()
const { t, locale } = useI18n()
const { appUser } = getAuthState()
const writable = computed(() => appUser.value?.is_super_admin === true)
const open = ref(false)
const busy = ref(false)
const search = ref('')
const error = ref('')
const state = ref<Database['public']['Functions']['ledger_settings']['Returns']>()
const visible = computed(() =>
  props.parents.filter((p) => p.account_name.toLowerCase().includes(search.value.trim().toLowerCase())),
)
async function request(save = false) {
  if (busy.value) return
  if (!save) {
    open.value = true
    state.value = undefined
    search.value = ''
  }
  busy.value = true
  error.value = ''
  try {
    const s = state.value
    const data = await accountRpc(
      'ledger_settings',
      save && s ? { p_mode: s.mode, p_selected: s.selected, p_excluded: s.excluded, p_revision: s.revision } : {},
    )
    state.value = data
    if (save) open.value = false
  } catch (e) {
    error.value = (e as Error)?.message || t('bridge.failed')
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <MobileActions>
    <Button
      variant="outline"
      size="icon"
      class="sm:w-auto sm:gap-2 sm:px-3"
      :disabled="busy"
      :aria-label="t('bridge.title')"
      :title="t('bridge.title')"
      @click="request()"
    >
      <Settings2 class="h-4 w-4" />
      <span class="action-label hidden sm:inline">{{ t('bridge.title') }}</span>
    </Button>
    <slot />
  </MobileActions>
  <Dialog v-model:open="open" :title="t('bridge.title')" :description="t('bridge.hint')">
    <p v-if="error" role="alert" class="break-words text-sm text-destructive">{{ error }}</p>
    <p v-if="busy" role="status">{{ t('common.loading') }}</p>
    <template v-if="state">
      <p class="text-xs text-muted-foreground">
        {{ t('bridge.checked') }} · {{ state.checked_at ? new Date(state.checked_at).toLocaleString(locale) : '—' }}
      </p>
      <details
        v-if="Object.keys(state.issues).length"
        open
        class="my-3 rounded-lg border border-amber-500/50 p-3 text-sm"
      >
        <summary>{{ t('bridge.issues') }} · {{ Object.keys(state.issues).length }}</summary>
        <ul class="max-h-32 overflow-auto">
          <li v-for="(msg, key) in state.issues" :key="key" class="break-words py-1">{{ msg }}</li>
        </ul>
      </details>
      <fieldset :disabled="busy || !writable" class="mt-3 min-w-0 space-y-3 text-sm">
        <Select
          v-model="state.mode"
          class="w-full"
          :aria-label="t('bridge.title')"
          :disabled="busy || !writable"
          :options="(['off', 'selected', 'all'] as const).map((value) => ({ value, label: t('bridge.' + value) }))"
        />
        <template v-if="state.mode !== 'off'">
          <input
            v-model="search"
            class="w-full rounded-lg border bg-background p-2"
            type="search"
            :placeholder="t('common.search')"
            :aria-label="t('common.search')"
          />
          <div class="flex justify-between text-xs">
            <span>{{ t('bridge.exclude') }} · {{ state.excluded.length }}</span>
            <span v-if="state.mode === 'selected'">{{ t('bridge.include') }} · {{ state.selected.length }}</span>
          </div>
          <div class="max-h-[32dvh] overflow-auto divide-y">
            <div v-for="p in visible" :key="p.id" class="flex items-center gap-3 py-2">
              <span class="min-w-0 flex-1 break-words">{{ p.account_name }}</span>
              <label v-if="state.mode === 'selected'" class="flex gap-1 py-2">
                <input
                  v-model="state.selected"
                  type="checkbox"
                  :value="p.id"
                  :disabled="state.excluded.includes(p.id)"
                />
                {{ t('bridge.include') }}
              </label>
              <label class="flex gap-1 py-2">
                <input
                  v-model="state.excluded"
                  type="checkbox"
                  :value="p.id"
                  @change="state.selected = state.selected.filter((id) => id !== p.id)"
                />
                {{ t('bridge.exclude') }}
              </label>
            </div>
          </div>
        </template>
        <Button v-if="writable" :disabled="busy" @click="request(true)">{{ t('common.save') }}</Button>
      </fieldset>
    </template>
  </Dialog>
</template>
