<!--
  src/views/auth/LoginPage.vue
  移动端优先登录页（Phase 2 最终版）
-->
<script setup lang="ts">
import { loginRouting, loginRouted } from '@/lib/loginStages'
import { ref, reactive, computed, watch } from 'vue'
import { useEventListener } from '@vueuse/core'
import { useRouter, useRoute } from 'vue-router'
import { useI18n } from '@/lib/i18n'
import { Loader2, LockKeyhole, Mail, Eye, EyeOff } from 'lucide-vue-next'

import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Label from '@/components/ui/Label.vue'
import AuthShell from './AuthShell.vue'
import CardContent from '@/components/ui/CardContent.vue'
import { bootstrapError } from '@/lib/supabase'
import { verifyRestoredUser } from '@/lib/sessionFetch'
import CardDescription from '@/components/ui/CardDescription.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import { loginRedirect } from '@/router/navigation'
import { prepareDirectory, useAuth } from '@/composables/useAuth'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const { signIn, session, appUser } = useAuth()
void prepareDirectory()

// The soft keyboard can pan the visual viewport without resizing the layout viewport.
const viewport = window.visualViewport
function readViewport() {
  return { height: viewport?.height || window.innerHeight, top: viewport?.offsetTop ?? 0 }
}
const visible = ref(readViewport())
function syncViewport() {
  visible.value = readViewport()
}
useEventListener(viewport, ['resize', 'scroll'], syncViewport)
useEventListener(window, 'resize', syncViewport)

const form = reactive({ email: '', password: '' })
const submitting = ref(false)
const errorMsg = ref<string | null>(route.query.reason === 'expired' ? t('auth.sessionExpired') : null)

// A restored tab can carry an old expiry URL. A connection loss during the
// profile read can also send a still-authenticated user here. Recheck both.
const interruptedProfile = !!(route.query.redirect && session.value && !appUser.value)
const mayResume = () =>
  route.name === 'login' &&
  (route.query.reason === 'expired' || interruptedProfile) &&
  !submitting.value &&
  !form.email &&
  !form.password
watch(
  [session, appUser],
  async ([current, profile], _, cleanup) => {
    if (!mayResume() || !current || current.user.id !== profile?.id) return
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 12_000)
    cleanup(() => {
      clearTimeout(timeout)
      controller.abort()
    })
    const verified = await verifyRestoredUser(current.access_token, profile.id, controller.signal)
    clearTimeout(timeout)
    if (
      !verified ||
      controller.signal.aborted ||
      !mayResume() ||
      session.value !== current ||
      appUser.value !== profile
    )
      return
    await router.replace(loginRedirect(route.query.redirect))
  },
  { immediate: true },
)

const canSubmit = computed(() => /\S+@\S+\.\S+/.test(form.email) && form.password.length >= 6)

const onSubmit = async () => {
  if (!canSubmit.value || submitting.value) return
  submitting.value = true
  errorMsg.value = null
  try {
    // Warm code only. Protected data still waits for the route guard.
    const redirect = loginRedirect(route.query.redirect)
    const login = signIn(form.email.trim(), form.password)
    if (redirect === '/' || redirect.startsWith('/catalog')) {
      void import('@/views/customer/ProductBrowsePage.vue').catch(() => undefined)
    }
    void import('@/views/layout/AppLayout.vue').catch(() => undefined)
    await login
    loginRouting()
    const failed = await router.replace(redirect)
    loginRouted(!failed && route.path === '/catalog')
  } catch (e: unknown) {
    loginRouted(false)
    errorMsg.value = e instanceof Error ? e.message : String(t('auth.login'))
  } finally {
    submitting.value = false
  }
}
const revealed = ref(false)
</script>

<template>
  <AuthShell
    class="sign-in"
    :class="{
      'short-screen': visible.height < 540,
      'tight-screen': visible.height < 410,
      'form-only': visible.height < 320,
    }"
    :style="{ '--login-height': visible.height + 'px', '--login-top': visible.top + 'px' }"
  >
    <CardHeader class="space-y-1 pb-2 max-[901px]:sr-only">
      <CardTitle class="text-2xl sm:text-3xl tracking-tight">{{ t('auth.loginTitle') }}</CardTitle>
      <CardDescription class="max-[901px]:hidden">{{ t('auth.loginDesc') }}</CardDescription>
    </CardHeader>

    <CardContent class="max-[901px]:pt-5">
      <form @submit.prevent="onSubmit" class="space-y-4 max-[901px]:space-y-3" novalidate>
        <div class="space-y-2 max-[901px]:space-y-1.5">
          <Label for="email" class="max-[901px]:block max-[901px]:leading-4">{{ t('auth.email') }}</Label>
          <div class="relative">
            <Mail class="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              id="email"
              v-model="form.email"
              type="email"
              inputmode="email"
              autocomplete="email"
              :placeholder="t('auth.emailPh')"
              class="pl-9 h-12 rounded-2xl bg-card/75 text-base"
              required
            />
          </div>
        </div>

        <div class="space-y-2 max-[901px]:space-y-1.5">
          <div class="flex items-center justify-between">
            <Label for="password">{{ t('auth.password') }}</Label>
            <button type="button" class="text-xs text-primary hover:underline" @click="router.push('/forgot-password')">
              {{ t('auth.forgotPassword') }}
            </button>
          </div>
          <div class="relative">
            <LockKeyhole
              class="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none"
            />
            <Input
              id="password"
              v-model="form.password"
              :type="revealed ? 'text' : 'password'"
              autocomplete="current-password"
              :placeholder="t('auth.passwordPh')"
              class="pl-9 pr-12 h-12 rounded-2xl bg-card/75 text-base"
              required
            />
            <button
              type="button"
              class="absolute right-0 top-0 h-full w-12 grid place-items-center"
              :aria-label="t('auth.showPassword')"
              :aria-pressed="revealed"
              @click="revealed = !revealed"
            >
              <component :is="revealed ? EyeOff : Eye" class="w-4 h-4" />
            </button>
          </div>
        </div>

        <p
          v-if="bootstrapError"
          class="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-2"
          role="alert"
        >
          {{ bootstrapError }}
        </p>

        <p
          v-if="errorMsg"
          class="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-2"
          role="alert"
        >
          {{ errorMsg }}
        </p>

        <Button
          type="submit"
          class="w-full h-12 rounded-full text-base font-medium"
          :disabled="!canSubmit || submitting || !!bootstrapError"
        >
          <Loader2 v-if="submitting" class="mr-2 h-4 w-4 animate-spin" />
          {{ submitting ? t('auth.logging') : t('auth.login') }}
        </Button>
      </form>
    </CardContent>
  </AuthShell>
</template>
