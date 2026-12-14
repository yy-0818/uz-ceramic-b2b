<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { AlertCircle, CheckCircle2, KeyRound, Loader2 } from 'lucide-vue-next'
import type { Subscription } from '@supabase/supabase-js'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Label from '@/components/ui/Label.vue'
import AuthShell from './AuthShell.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'

const { t } = useI18n()
const router = useRouter()
const checking = ref(true)
const hasRecoverySession = ref(false)
const completed = ref(false)
const password = ref('')
const passwordAgain = ref('')
const submitting = ref(false)
const errorMessage = ref<string | null>(null)
let authSubscription: Subscription | null = null
// Keep callback parameters while awaiting SDK initialization.
const recoveryUrl = new URL(window.location.href)
const recoveryParams = new URLSearchParams(recoveryUrl.hash.slice(1))
recoveryUrl.searchParams.forEach((value, key) => recoveryParams.set(key, value))

onMounted(async () => {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY' && session) hasRecoverySession.value = true
    if (event === 'SIGNED_OUT') hasRecoverySession.value = false
  })
  authSubscription = data.subscription

  try {
    // getSession() does not report errors from URL callback initialization.
    const { error: initializationError } = await supabase.auth.initialize()
    if (['error', 'error_code', 'error_description'].some((key) => recoveryParams.has(key))) {
      hasRecoverySession.value = false
      return
    }

    const tokenHash = recoveryParams.get('token_hash')
    const code = recoveryParams.get('code')
    if (tokenHash) {
      if (recoveryParams.get('type') !== 'recovery') return
      const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
      if (error) throw error
      hasRecoverySession.value = !!data.session
    } else if (code && new URL(window.location.href).searchParams.get('code') === code) {
      // The SDK may leave a code unconsumed (for example, when no verifier exists).
      // Exchange it explicitly so failures are reported instead of using an old login.
      const { data, error } = await supabase.auth.exchangeCodeForSession(code)
      if (error) throw error
      hasRecoverySession.value = !!data.session
    } else {
      if (initializationError) throw initializationError
      const { data: sessionData, error } = await supabase.auth.getSession()
      if (error) throw error
      hasRecoverySession.value ||= !!sessionData.session
    }

    if (hasRecoverySession.value && (tokenHash || code)) await router.replace('/reset-password')
  } catch (error: unknown) {
    hasRecoverySession.value = false
    errorMessage.value = error instanceof Error ? error.message : t('auth.recoveryLinkInvalid')
  } finally {
    checking.value = false
  }
})

onBeforeUnmount(() => authSubscription?.unsubscribe())

const submit = async () => {
  if (submitting.value || !hasRecoverySession.value) return
  errorMessage.value = null
  if (password.value.length < 8) {
    errorMessage.value = t('auth.passwordTooShort')
    return
  }
  if (password.value !== passwordAgain.value) {
    errorMessage.value = t('auth.passwordMismatch')
    return
  }

  submitting.value = true
  try {
    const { error } = await supabase.auth.updateUser({ password: password.value })
    if (error) throw error
    await supabase.auth.signOut({ scope: 'global' })
    completed.value = true
    hasRecoverySession.value = false
  } catch (error: unknown) {
    errorMessage.value = error instanceof Error ? error.message : t('auth.passwordUpdateFailed')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <AuthShell>
    <CardHeader>
      <CardTitle class="flex items-center gap-3 text-2xl tracking-tight">
        <KeyRound class="h-5 w-5 text-primary" />
        {{ t('auth.resetPasswordTitle') }}
      </CardTitle>
    </CardHeader>
    <CardContent>
      <div v-if="checking" class="py-5 text-center">
        <Loader2 class="mx-auto h-7 w-7 animate-spin text-muted-foreground" />
      </div>
      <div v-else-if="completed" class="space-y-4 text-center">
        <CheckCircle2 class="mx-auto h-10 w-10 text-emerald-600" />
        <p class="text-sm text-muted-foreground">{{ t('auth.passwordUpdated') }}</p>
        <Button class="w-full h-auto min-h-12 whitespace-normal" @click="router.replace('/login')">
          {{ t('auth.backToLogin') }}
        </Button>
      </div>
      <div v-else-if="!hasRecoverySession" class="space-y-4 text-center">
        <AlertCircle class="mx-auto h-10 w-10 text-destructive" />
        <p class="text-sm text-muted-foreground" role="alert">
          {{ errorMessage || t('auth.recoveryLinkInvalid') }}
        </p>
        <Button
          class="w-full h-auto min-h-12 whitespace-normal"
          variant="outline"
          @click="router.replace('/forgot-password')"
        >
          {{ t('auth.requestAnotherRecoveryEmail') }}
        </Button>
      </div>
      <form v-else class="space-y-4" @submit.prevent="submit">
        <p class="text-sm text-muted-foreground">{{ t('auth.resetPasswordDesc') }}</p>
        <div class="space-y-2">
          <Label for="new-password">{{ t('auth.newPassword') }}</Label>
          <Input
            class="h-12 rounded-2xl bg-card/75 text-base"
            id="new-password"
            v-model="password"
            type="password"
            autocomplete="new-password"
            required
          />
        </div>
        <div class="space-y-2">
          <Label for="new-password-again">{{ t('auth.confirmNewPassword') }}</Label>
          <Input
            class="h-12 rounded-2xl bg-card/75 text-base"
            id="new-password-again"
            v-model="passwordAgain"
            type="password"
            autocomplete="new-password"
            required
          />
        </div>
        <p
          v-if="errorMessage"
          class="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          role="alert"
        >
          {{ errorMessage }}
        </p>
        <Button type="submit" class="w-full h-auto min-h-12 whitespace-normal" :disabled="submitting">
          <Loader2 v-if="submitting" class="mr-2 h-4 w-4 animate-spin" />
          {{ submitting ? t('auth.savingPassword') : t('auth.saveNewPassword') }}
        </Button>
      </form>
    </CardContent>
  </AuthShell>
</template>
