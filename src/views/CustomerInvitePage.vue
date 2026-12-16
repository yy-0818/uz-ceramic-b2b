<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { Loader2, Lock, CheckCircle2, AlertCircle, UserCheck, ArrowLeft } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Label from '@/components/ui/Label.vue'
import AuthShell from './auth/AuthShell.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardContent from '@/components/ui/CardContent.vue'
import { useCustomerAuth } from '@/composables/useCustomerAuth'

import { useI18n } from '@/lib/i18n'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const auth = useCustomerAuth()

const step = ref<'verify' | 'setPassword' | 'done' | 'error'>('verify')
const error = ref<string | null>(null)
const errorKey = ref('')
const accountId = ref<string | null>(null)
const loginEmail = ref('')
const expiresAt = ref<string | null>(null)
const password = ref('')
const passwordAgain = ref('')
const submitting = ref(false)
const assignedGroups = ref<string[]>([])

onMounted(async () => {
  const token = (route.query.token as string) || ''
  if (!token) {
    errorKey.value = 'invite.errNoToken'
    step.value = 'error'
    return
  }
  try {
    const info = await auth.validateInvite(token)
    if (!info) {
      errorKey.value = 'invite.errInvalidOrExpired'
      step.value = 'error'
      return
    }
    accountId.value = info.accountId
    expiresAt.value = info.expiresAt

    loginEmail.value = info.loginEmail
    step.value = 'setPassword'
  } catch (e: any) {
    error.value = e.message ?? String(e)
    step.value = 'error'
  }
})

const submit = async () => {
  errorKey.value = ''
  loginEmail.value = loginEmail.value.trim()
  if (!accountId.value || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginEmail.value)) {
    errorKey.value = 'invite.loginEmail'
    return
  }
  if (password.value.length < 8) {
    errorKey.value = 'invite.errPasswordShort'
    return
  }
  if (password.value !== passwordAgain.value) {
    errorKey.value = 'invite.errPasswordMismatch'
    return
  }
  submitting.value = true
  error.value = null
  try {
    const token = (route.query.token as string) || ''
    await auth.completeInvite(token, password.value, loginEmail.value)
    await auth.signIn(loginEmail.value, password.value)
    step.value = 'done'
    setTimeout(() => router.push('/catalog'), 1200)
  } catch (e: any) {
    error.value = e.message ?? String(e)
  } finally {
    submitting.value = false
  }
}
</script>
<template>
  <AuthShell>
    <CardHeader>
      <CardTitle class="flex items-center gap-3 text-2xl tracking-tight">
        <UserCheck class="size-5 shrink-0 text-primary" />
        {{ t('invite.title') }}
      </CardTitle>
    </CardHeader>
    <CardContent>
      <!-- 验证中 -->
      <div v-if="step === 'verify'" class="text-center space-y-3">
        <Loader2 class="h-8 w-8 mx-auto animate-spin text-muted-foreground" />
        <p class="text-sm text-muted-foreground">{{ t('invite.verifying') }}</p>
      </div>

      <!-- 错误 -->
      <div v-else-if="step === 'error'" class="text-center space-y-3">
        <div class="h-14 w-14 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
          <AlertCircle class="h-7 w-7" />
        </div>
        <p class="text-base font-semibold">{{ t('invite.invalidLink') }}</p>
        <p class="text-sm text-muted-foreground">{{ errorKey ? t(errorKey) : error }}</p>
        <Button class="w-full mt-2" @click="router.push('/login')">
          <ArrowLeft class="h-3.5 w-3.5 mr-1" />
          {{ t('auth.backToLogin') }}
        </Button>
        <p class="text-xs text-muted-foreground mt-4">
          {{ t('invite.invalidLinkHint') }}
        </p>
      </div>

      <!-- 设置密码 -->
      <div v-else-if="step === 'setPassword'" class="space-y-4">
        <div class="text-center space-y-1 pb-2">
          <p class="text-base font-semibold">{{ t('invite.welcome', { name: t('invite.parentFallback') }) }}</p>
          <p class="text-[11px] text-muted-foreground">
            {{ t('invite.expiresAt', { date: new Date(expiresAt!).toLocaleString(locale) }) }}
          </p>
        </div>

        <!-- 登录邮箱 -->
        <div class="space-y-1.5">
          <Label for="invite-email">{{ t('invite.loginEmail') }}</Label>
          <Input
            id="invite-email"
            v-model="loginEmail"
            type="email"
            :aria-label="t('invite.loginEmail')"
            autocomplete="email"
            required
          />
          <p class="text-xs text-muted-foreground mt-1 leading-relaxed">{{ t('invite.loginEmailHint') }}</p>
        </div>

        <!-- 分配的库存组 -->
        <div v-if="assignedGroups.length > 0" class="bg-white/10 border border-white/20 rounded-lg p-3 text-xs">
          <p class="font-semibold mb-1.5">{{ t('invite.assignedGroups') }}</p>
          <div class="flex flex-wrap gap-1">
            <span v-for="g in assignedGroups" :key="g" class="px-1.5 py-0.5 bg-white/15 rounded font-mono text-[11px]">
              {{ g }}
            </span>
          </div>
        </div>

        <form @submit.prevent="submit" class="space-y-3">
          <div class="space-y-1.5">
            <Label for="invite-password">{{ t('invite.passwordLabel') }}</Label>
            <Input v-model="password" type="password" autocomplete="new-password" id="invite-password" />
          </div>
          <div class="space-y-1.5">
            <Label for="invite-passwordAgain">{{ t('invite.passwordAgain') }}</Label>
            <Input v-model="passwordAgain" type="password" autocomplete="new-password" id="invite-passwordAgain" />
          </div>
          <div
            v-if="errorKey || error"
            role="alert"
            class="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-2"
          >
            {{ errorKey ? t(errorKey) : error }}
          </div>
          <Button type="submit" class="w-full h-auto min-h-12 whitespace-normal" :disabled="submitting">
            <Loader2 v-if="submitting" class="mr-2 h-4 w-4 animate-spin" />
            <Lock v-else class="mr-2 h-4 w-4" />
            {{ t('invite.submitBtn') }}
          </Button>
        </form>
      </div>

      <!-- 完成 -->
      <div v-else-if="step === 'done'" class="text-center space-y-3">
        <div class="h-14 w-14 rounded-full bg-white/10 text-emerald-600 flex items-center justify-center mx-auto">
          <CheckCircle2 class="h-7 w-7" />
        </div>
        <p class="text-base font-semibold">{{ t('invite.activated') }}</p>
        <p class="text-sm text-muted-foreground">{{ t('invite.redirecting') }}</p>
      </div>
    </CardContent>
  </AuthShell>
</template>
