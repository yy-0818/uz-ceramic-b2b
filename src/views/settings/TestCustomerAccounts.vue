<script setup lang="ts">
import { pageRead } from '@/lib/pageCache'

import { onMounted, ref } from 'vue'
import { Check, Copy, KeyRound, RefreshCcw, Users } from 'lucide-vue-next'
import { provisionAccount, useStaffManagement } from '@/composables/useStaffManagement'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import Dialog from '@/components/ui/Dialog.vue'
import Input from '@/components/ui/Input.vue'
import Label from '@/components/ui/Label.vue'
import Badge from '@/components/ui/Badge.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import { notify } from '@/composables/useFeedback'

const { t } = useI18n()
const { resetPassword } = useStaffManagement()
const name = ref('')
const email = ref('')
const loading = ref(false)
const error = ref('')
const copied = ref(false)
const credentials = ref<{ email: string; password: string } | null>(null)
const accounts = ref<TestCustomerAccount[]>([])
const accountsLoading = ref(false)
const accountsError = ref<string | null>(null)
const resetTarget = ref<TestCustomerAccount | null>(null)
const resetLoading = ref(false)
const resetError = ref<string | null>(null)
const resetTempPassword = ref<string | null>(null)
const resetEmail = ref<string | null>(null)
const resetCopied = ref(false)

interface TestCustomerAccount {
  id: string
  full_name: string | null
  phone: string | null
  created_at: string
}

async function fetchAccounts(force = false) {
  accountsLoading.value = true
  accountsError.value = null
  try {
    const data = await pageRead(
      'staff:test',
      120000,
      async () => {
        const { data, error: queryError } = await supabase
          .from('users')
          .select('id, full_name, phone, created_at')
          .eq('role', 'test_customer')
          .eq('staff_disabled', false)
          .order('created_at', { ascending: false })
        if (queryError) throw queryError
        return data
      },
      force,
    )
    accounts.value = (data ?? []) as TestCustomerAccount[]
  } catch (e: any) {
    accountsError.value = e?.message ?? t('testCustomer.loadFailed')
  } finally {
    accountsLoading.value = false
  }
}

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
    await fetchAccounts(true)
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

function openReset(account: TestCustomerAccount) {
  resetTarget.value = account
  resetLoading.value = false
  resetError.value = null
  resetTempPassword.value = null
  resetEmail.value = null
  resetCopied.value = false
}

function closeReset() {
  resetTarget.value = null
  resetLoading.value = false
  resetError.value = null
  resetTempPassword.value = null
  resetEmail.value = null
  resetCopied.value = false
}

async function generateResetPassword() {
  if (!resetTarget.value || resetLoading.value) return
  resetLoading.value = true
  resetError.value = null
  const result = await resetPassword(resetTarget.value.id)
  resetLoading.value = false
  if (result.ok && result.tempPassword) {
    resetTempPassword.value = result.tempPassword
    resetEmail.value = result.email ?? null
  } else {
    resetError.value = result.error ?? t('testCustomer.resetFailed')
  }
}

async function copyResetPassword() {
  if (!resetTempPassword.value) return
  try {
    await navigator.clipboard.writeText(resetTempPassword.value)
    resetCopied.value = true
    notify.success(t('feedback.copied'))
  } catch {
    notify.error(t('feedback.copyFailed'))
  }
}

onMounted(fetchAccounts)
</script>

<template>
  <div class="space-y-6">
    <header class="page-heading">
      <div>
        <h2 class="text-xl font-semibold">{{ t('testCustomer.title') }}</h2>
        <p class="page-description">{{ t('testCustomer.description') }}</p>
      </div>
      <Button variant="outline" :disabled="accountsLoading" @click="fetchAccounts(true)">
        <RefreshCcw class="h-4 w-4" :class="{ 'animate-spin': accountsLoading }" />
        {{ t('common.refresh') }}
      </Button>
    </header>

    <Card class="overflow-hidden">
      <div class="flex items-center gap-3 border-b border-border/60 bg-muted/25 px-5 py-4">
        <div
          class="flex h-9 w-9 items-center justify-center rounded-lg border border-primary/10 bg-primary/5 text-primary"
        >
          <Users class="h-4 w-4" />
        </div>
        <div class="flex-1">
          <p class="text-sm font-semibold">{{ t('testCustomer.directory') }}</p>
          <p class="mt-0.5 text-xs text-muted-foreground">
            {{ t('testCustomer.memberCount', { n: accounts.length }) }}
          </p>
        </div>
        <Badge variant="secondary" class="tabular-nums">{{ accounts.length }}</Badge>
      </div>
      <div class="px-5">
        <p v-if="accountsError" role="alert" class="form-error my-4">{{ accountsError }}</p>
        <div v-if="accountsLoading && accounts.length === 0" class="space-y-5 py-5">
          <div v-for="n in 2" :key="n" class="flex items-center gap-3">
            <Skeleton class="h-10 w-10 rounded-full" />
            <div class="flex-1 space-y-2">
              <Skeleton class="h-4 w-32" />
              <Skeleton class="h-3 w-48" />
            </div>
          </div>
        </div>
        <div
          v-else-if="accounts.length === 0 && !accountsError"
          class="flex flex-col items-center gap-2 py-10 text-center"
        >
          <Users class="h-7 w-7 text-muted-foreground/40" />
          <p class="text-sm text-muted-foreground">{{ t('testCustomer.empty') }}</p>
        </div>
        <ul v-else class="divide-y divide-border/60">
          <li v-for="account in accounts" :key="account.id" class="flex items-center gap-3 py-4">
            <div
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
            >
              {{ (account.full_name || '?').slice(0, 1).toUpperCase() }}
            </div>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium">{{ account.full_name || '—' }}</p>
              <p class="mt-1 truncate text-xs text-muted-foreground">{{ account.phone || account.id.slice(0, 8) }}</p>
            </div>
            <span class="inline-flex shrink-0 items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
              <span class="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {{ t('staff.active') }}
            </span>
            <Button
              variant="ghost"
              size="icon"
              class="h-9 w-9 shrink-0"
              :title="t('testCustomer.resetTitle')"
              :aria-label="`${t('testCustomer.resetTitle')} ${account.full_name || account.id}`"
              @click="openReset(account)"
            >
              <KeyRound class="h-4 w-4" />
            </Button>
          </li>
        </ul>
      </div>
    </Card>

    <Card class="space-y-4 p-4 sm:p-6">
      <div class="space-y-1">
        <h2 class="text-lg font-semibold">{{ t('testCustomer.createTitle') }}</h2>
        <p class="text-sm text-muted-foreground">{{ t('testCustomer.createDescription') }}</p>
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

    <Dialog
      :open="resetTarget !== null"
      :title="t('testCustomer.resetTitle')"
      :description="resetTarget?.full_name ?? undefined"
      :busy="resetLoading"
      @update:open="!$event && closeReset()"
    >
      <div class="space-y-5">
        <p v-if="resetError" role="alert" class="form-error">{{ resetError }}</p>
        <p v-if="!resetTempPassword" class="text-sm leading-relaxed text-muted-foreground">
          {{ t('testCustomer.resetDescription') }}
        </p>
        <template v-else>
          <p class="form-notice">{{ t('staff.temporaryPasswordNotice') }}</p>
          <p v-if="resetEmail" class="text-sm text-muted-foreground">{{ resetEmail }}</p>
          <div class="flex items-center gap-2">
            <Input
              :model-value="resetTempPassword"
              readonly
              class="font-mono"
              :aria-label="t('staff.initialPassword')"
            />
            <Button variant="outline" :aria-label="t('staff.copyPassword')" @click="copyResetPassword">
              <Check v-if="resetCopied" class="h-4 w-4 text-emerald-600" />
              <Copy v-else class="h-4 w-4" />
              {{ resetCopied ? t('feedback.copied') : t('staff.copyPassword') }}
            </Button>
          </div>
        </template>
      </div>
      <template #footer>
        <div v-if="!resetTempPassword" class="flex justify-end gap-2">
          <Button variant="outline" :disabled="resetLoading" @click="closeReset">{{ t('common.cancel') }}</Button>
          <Button :loading="resetLoading" @click="generateResetPassword">
            {{ t('testCustomer.generatePassword') }}
          </Button>
        </div>
        <div v-else class="flex justify-end">
          <Button @click="closeReset">{{ t('common.done') }}</Button>
        </div>
      </template>
    </Dialog>
  </div>
</template>
