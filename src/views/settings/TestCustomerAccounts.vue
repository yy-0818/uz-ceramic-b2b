<script setup lang="ts">
import { ref } from 'vue'
import { provisionAccount } from '@/composables/useStaffManagement'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import Input from '@/components/ui/Input.vue'
import Label from '@/components/ui/Label.vue'

const { t } = useI18n()
const name = ref('')
const email = ref('')
const loading = ref(false)
const error = ref('')
const copied = ref(false)
const credentials = ref<{ email: string; password: string } | null>(null)

async function create() {
  if (loading.value || !name.value.trim() || !email.value.trim()) return
  loading.value = true
  error.value = ''
  credentials.value = null
  copied.value = false
  const loginEmail = email.value.trim()
  try {
    const password = `Aa1!${crypto.randomUUID()}`
    const result = await provisionAccount({
      full_name: name.value.trim(),
      email: loginEmail,
      password,
      role: 'test_customer',
    })
    if (!result.ok) {
      error.value = result.error ?? t('feedback.failed')
      return
    }
    credentials.value = { email: loginEmail, password }
    name.value = ''
    email.value = ''
  } catch {
    error.value = t('feedback.failed')
  } finally {
    loading.value = false
  }
}

async function copy() {
  if (!credentials.value) return
  error.value = ''
  try {
    await navigator.clipboard.writeText(
      [
        new URL('/login', window.location.origin).href,
        `${t('staff.field.email')} ${credentials.value.email}`,
        `${t('staff.field.password')} ${credentials.value.password}`,
      ].join('\n'),
    )
    copied.value = true
  } catch {
    error.value = t('feedback.failed')
  }
}
</script>

<template>
  <Card class="space-y-4 p-4 sm:p-6">
    <div class="space-y-1">
      <h2 class="text-lg font-semibold">{{ t('testCustomer.title') }}</h2>
      <p class="text-sm text-muted-foreground">{{ t('testCustomer.description') }}</p>
    </div>
    <p v-if="error" role="alert" class="form-error">{{ error }}</p>
    <form class="space-y-4" @submit.prevent="create">
      <div class="grid gap-4 sm:grid-cols-2">
        <div class="space-y-1.5">
          <Label for="test-customer-name">{{ t('staff.field.full_name') }}</Label>
          <Input id="test-customer-name" v-model="name" required maxlength="128" :disabled="loading" />
        </div>
        <div class="space-y-1.5">
          <Label for="test-customer-email">{{ t('staff.field.email') }}</Label>
          <Input id="test-customer-email" v-model="email" type="email" required :disabled="loading" />
        </div>
      </div>
      <Button type="submit" :loading="loading">{{ t('testCustomer.create') }}</Button>
    </form>
    <div v-if="credentials" class="space-y-3 rounded-lg border bg-muted/30 p-3">
      <p role="status" class="text-sm font-medium">{{ t('testCustomer.created') }}</p>
      <dl class="space-y-2 text-sm">
        <div>
          <dt class="text-muted-foreground">{{ t('staff.field.email') }}</dt>
          <dd class="break-all font-mono">{{ credentials.email }}</dd>
        </div>
        <div>
          <dt class="text-muted-foreground">{{ t('staff.field.password') }}</dt>
          <dd class="break-all font-mono">{{ credentials.password }}</dd>
        </div>
      </dl>
      <Button variant="outline" @click="copy">{{ t(copied ? 'testCustomer.copied' : 'testCustomer.copy') }}</Button>
    </div>
  </Card>
</template>
