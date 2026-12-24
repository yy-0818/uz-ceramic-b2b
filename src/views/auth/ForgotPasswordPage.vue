<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft, CheckCircle2, Loader2, Mail } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Label from '@/components/ui/Label.vue'
import AuthShell from './AuthShell.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'

const { t, locale } = useI18n()
const router = useRouter()
const email = ref('')
const submitting = ref(false)
const sent = ref(false)
const errorMessage = ref<string | null>(null)

const submit = async () => {
  if (submitting.value) return
  submitting.value = true
  errorMessage.value = null
  try {
    // Supabase accepts query parameters on the Site URL host, but the alias is allowlisted by exact path.
    const origin =
      window.location.origin === 'https://uz-ceramic-b2b.vercel.app'
        ? 'https://tileport.vercel.app'
        : window.location.origin
    const url = new URL('/reset-password', origin)
    url.searchParams.set('lang', locale.value)
    const redirectTo = url.toString()
    const { error } = await supabase.auth.resetPasswordForEmail(email.value.trim(), { redirectTo })
    if (error) throw error
    sent.value = true
  } catch (error: unknown) {
    errorMessage.value = error instanceof Error ? error.message : t('auth.recoveryRequestFailed')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <AuthShell>
    <CardHeader>
      <button
        type="button"
        class="mb-2 inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        @click="router.push('/login')"
      >
        <ArrowLeft class="h-4 w-4" />
        {{ t('auth.backToLogin') }}
      </button>
      <CardTitle class="flex items-center gap-3 text-2xl tracking-tight">
        <Mail class="h-5 w-5 text-primary" />
        {{ t('auth.forgotPasswordTitle') }}
      </CardTitle>
    </CardHeader>
    <CardContent>
      <div v-if="sent" class="space-y-4 text-center">
        <CheckCircle2 class="mx-auto h-10 w-10 text-emerald-600" />
        <p class="text-sm text-muted-foreground">{{ t('auth.recoveryEmailSent') }}</p>
        <Button class="w-full h-auto min-h-12 whitespace-normal" @click="router.push('/login')">
          {{ t('auth.backToLogin') }}
        </Button>
      </div>
      <form v-else class="space-y-4" @submit.prevent="submit">
        <p class="text-sm text-muted-foreground">{{ t('auth.forgotPasswordDesc') }}</p>
        <div class="space-y-2">
          <Label for="recovery-email">{{ t('auth.email') }}</Label>
          <Input
            class="h-12 rounded-2xl bg-card/75 text-base"
            id="recovery-email"
            v-model="email"
            type="email"
            autocomplete="email"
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
        <Button type="submit" class="w-full h-auto min-h-12 whitespace-normal" :disabled="submitting || !email.trim()">
          <Loader2 v-if="submitting" class="mr-2 h-4 w-4 animate-spin" />
          {{ submitting ? t('auth.sendingRecoveryEmail') : t('auth.sendRecoveryEmail') }}
        </Button>
      </form>
    </CardContent>
  </AuthShell>
</template>
