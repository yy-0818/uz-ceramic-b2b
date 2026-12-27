<!-- 外部客户资料只读；此对话框维护平台登录邮箱。 -->
<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from '@/lib/i18n'
import { Loader2 } from 'lucide-vue-next'

import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Label from '@/components/ui/Label.vue'
import Dialog from '@/components/ui/Dialog.vue'

import type { Account } from '@/composables/useAccounts'

const { t } = useI18n()
const props = defineProps<{
  serverError?: string | null
  open: boolean
  target: Account | null
  loading: boolean
}>()

const emit = defineEmits<{
  (e: 'update:open', v: boolean): void
  (e: 'submit', payload: { form: { account_name: string; login_email: string } }): void
}>()

// 名称仅用于显示，提交时仅保存登录邮箱。
const form = ref({
  account_name: '',
  login_email: '',
})
const errorMsg = ref<string | null>(null)

watch(
  () => [props.open, props.target?.id] as const,
  ([isOpen]) => {
    if (!isOpen) return
    errorMsg.value = null
    const t = props.target
    if (t) {
      form.value = {
        account_name: t.account_name,
        login_email: (t as any).login_email ?? '',
      }
    } else {
      form.value = { account_name: '', login_email: '' }
    }
  },
  { immediate: true },
)

const validate = (): boolean => {
  if (!form.value.account_name.trim()) {
    errorMsg.value = t('interfaceText.nameRequired')
    return false
  }
  if (form.value.login_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.value.login_email)) {
    errorMsg.value = t('interfaceText.invalidEmail')
    return false
  }
  errorMsg.value = null
  return true
}

const onSubmit = () => {
  if (props.loading || !validate()) return
  emit('submit', { form: { ...form.value } })
}
</script>

<template>
  <Dialog
    mobile-form
    :open="open"
    :busy="loading"
    @update:open="emit('update:open', $event)"
    :title="`${t('externalCustomers.loginSettings')}: ${target?.account_name ?? ''}`"
    :description="t('externalCustomers.readonlyHint')"
  >
    <p v-if="serverError" role="alert" class="form-error mb-4">{{ serverError }}</p>
    <form class="space-y-5" @submit.prevent="onSubmit">
      <div>
        <Label for="parent-name">{{ t('interfaceText.parent') }} *</Label>
        <Input
          id="parent-name"
          :disabled="true"
          v-model="form.account_name"
          :placeholder="t('interfaceText.example')"
          class="h-9"
        />
      </div>
      <div>
        <Label for="parent-email">
          {{ t('admin.invites.colLoginEmail') }}
          <span class="text-xs text-muted-foreground">
            {{ t('interfaceText.optional') }}
          </span>
        </Label>
        <Input
          id="parent-email"
          :readonly="!!target?.user_id"
          :disabled="loading"
          v-model="form.login_email"
          type="email"
          placeholder="customer@example.com"
          class="h-9"
        />
      </div>
      <p v-if="errorMsg" role="alert" class="form-error">{{ errorMsg }}</p>
      <div class="dialog-actions">
        <Button type="button" variant="outline" :disabled="loading" @click="emit('update:open', false)">
          {{ t('common.cancel') }}
        </Button>
        <Button type="submit" :disabled="loading">
          <Loader2 v-if="loading" class="mr-2 h-4 w-4 animate-spin" />
          {{ t('common.save') }}
        </Button>
      </div>
    </form>
  </Dialog>
</template>
