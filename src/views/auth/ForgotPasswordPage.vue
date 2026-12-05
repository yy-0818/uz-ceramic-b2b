<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft, CheckCircle2, Loader2, Mail } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Label from '@/components/ui/Label.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'

const { t } = useI18n()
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
    const redirectTo = new URL('/reset-password', window.location.origin).toString()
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
  <main
    class="min-h-dvh w-full flex items-center justify-center bg-gradient-to-br from-slate-50 via-white to-slate-100 p-4"
  >
    <Card class="w-full max-w-md border-border/60 shadow-xl">
      <CardHeader>
        <button
          type="button"
          class="mb-2 inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          @click="router.push('/login')"
        >
          <ArrowLeft class="h-4 w-4" />
          {{ t('auth.backToLogin') }}
        </button>
        <CardTitle class="flex items-center gap-2">
          <Mail class="h-5 w-5 text-primary" />
          {{ t('auth.forgotPasswordTitle') }}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div v-if="sent" class="space-y-4 text-center">
          <CheckCircle2 class="mx-auto h-10 w-10 text-emerald-600" />
          <p class="text-sm text-muted-foreground">{{ t('auth.recoveryEmailSent') }}</p>
          <Button class="w-full" @click="router.push('/login')">{{ t('auth.backToLogin') }}</Button>
        </div>
        <form v-else class="space-y-4" @submit.prevent="submit">
          <p class="text-sm text-muted-foreground">{{ t('auth.forgotPasswordDesc') }}</p>
          <div class="space-y-2">
            <Label for="recovery-email">{{ t('auth.email') }}</Label>
            <Input id="recovery-email" v-model="email" type="email" autocomplete="email" required />
          </div>
          <p
            v-if="errorMessage"
            class="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            role="alert"
          >
            {{ errorMessage }}
          </p>
          <Button type="submit" class="w-full" :disabled="submitting || !email.trim()">
            <Loader2 v-if="submitting" class="mr-2 h-4 w-4 animate-spin" />
            {{ submitting ? t('auth.sendingRecoveryEmail') : t('auth.sendRecoveryEmail') }}
          </Button>
        </form>
      </CardContent>
    </Card>
  </main>
</template>
