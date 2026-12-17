<script setup lang="ts">
import { ref } from 'vue'
import { Trash2, Package } from 'lucide-vue-next'
import { accountRpc } from '@/lib/accountRpc'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
import Dialog from '@/components/ui/Dialog.vue'

const props = defineProps<{
  account: { id: string; email: string | null; full_name: string | null; category?: string | null }
  categories?: string[]
}>()
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const action = ref<'scope' | 'remove' | null>(null)
const selected = ref('')
const busy = ref(false)
const failed = ref(false)
function open(mode: 'scope' | 'remove') {
  selected.value = props.account.category ?? ''
  failed.value = false
  action.value = mode
}
async function save() {
  if (!action.value || busy.value) return
  busy.value = true
  failed.value = false
  try {
    const args = { p_user_id: props.account.id }
    if (action.value === 'scope') await accountRpc('set_test_scope', { ...args, p_category: selected.value || null })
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
  <Button v-if="categories" variant="outline" size="sm" class="min-w-0" @click="open('scope')">
    <Package class="size-4 shrink-0" />
    <span class="truncate">{{ t('testCustomer.scope') }} · {{ account.category || t('testCustomer.demo') }}</span>
  </Button>
  <Button
    variant="ghost"
    size="icon"
    class="shrink-0 text-destructive"
    :title="t('testCustomer.remove')"
    :aria-label="t('testCustomer.remove') + ' ' + (account.email || account.full_name)"
    @click="open('remove')"
  >
    <Trash2 class="size-4" />
  </Button>
  <Dialog
    :open="!!action"
    :busy="busy"
    :title="action === 'scope' ? t('testCustomer.scope') : t('testCustomer.remove')"
    :description="[account.full_name, account.email].filter(Boolean).join(' · ')"
    @update:open="!$event && (action = null)"
  >
    <p class="text-sm text-muted-foreground">
      {{ action === 'scope' ? t('testCustomer.description') : t('testCustomer.removeHint') }}
    </p>
    <select
      v-if="action === 'scope'"
      v-model="selected"
      :disabled="busy"
      :aria-label="t('testCustomer.scope')"
      class="mt-4 w-full rounded-lg border bg-background p-3"
    >
      <option value="">{{ t('testCustomer.demo') }}</option>
      <option v-for="category in categories" :key="category" :value="category">{{ category }}</option>
    </select>
    <p v-if="failed" role="alert" class="form-error">{{ t('feedback.failed') }}</p>
    <div class="mt-5 flex justify-end gap-2">
      <Button variant="outline" :disabled="busy" @click="action = null">{{ t('common.cancel') }}</Button>
      <Button
        :variant="action === 'remove' ? 'destructive' : 'default'"
        :loading="busy"
        :disabled="action === 'scope' && selected === (account.category ?? '')"
        @click="save"
      >
        {{ action === 'scope' ? t('common.save') : t('testCustomer.remove') }}
      </Button>
    </div>
  </Dialog>
</template>
