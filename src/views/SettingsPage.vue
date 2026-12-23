<script setup lang="ts">
import MemberPanel from '@/components/MemberPanel.vue'
import { homeOptions, loginHome, saveLoginHome } from '@/lib/loginHome'
import StaffPermissionsSkeleton from './settings/StaffPermissionsSkeleton.vue'
import { ref, computed, defineAsyncComponent, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Loader2, KeyRound, Eye, EyeOff, UserRound } from 'lucide-vue-next'

import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Label from '@/components/ui/Label.vue'
import Card from '@/components/ui/Card.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import CardContent from '@/components/ui/CardContent.vue'

import { customerDirectory } from '@/lib/customerDirectory'
import { useAuth } from '@/composables/useAuth'
import { sessionFetch, supabase } from '@/lib/supabase'
import { useI18n } from '@/lib/i18n'

const { t } = useI18n()
const route = useRoute()
const StaffPermissions = defineAsyncComponent({
  loader: () => import('./settings/StaffPermissions.vue'),
  loadingComponent: StaffPermissionsSkeleton,
  delay: 0,
})
const passwordPanel = ref(false)
const managesChildren = computed(() => appUser.value?.role === 'customer' && account.value && !account.value.parent_id)
const CustomerChildren = defineAsyncComponent(() => import('./settings/CustomerChildren.vue'))
const { account, appUser, authUser, isAdmin, canManageStaff } = useAuth()
const StaffManagementPage = defineAsyncComponent(() => import('@/views/admin/StaffManagementPage.vue'))
const TestCustomerAccounts = defineAsyncComponent(() => import('./settings/TestCustomerAccounts.vue'))
const ownCompany = computed(() =>
  account.value?.parent_id
    ? customerDirectory.value.find((row) => row.id === account.value?.id)?.contract_company
    : null,
)
const panel = computed(() => {
  if (canManageStaff.value && route.name === 'settings.permissions') return 'permissions'
  if (canManageStaff.value && route.name === 'settings.staff') return 'staff'
  if (canManageStaff.value && route.name === 'settings.testCustomers') return 'testCustomers'
  return 'profile'
})
const profileFields = computed(() => [
  { label: t('staff.field.full_name'), value: appUser.value?.full_name },
  { label: t('staff.field.email'), value: authUser.value?.email },
  { label: t('staff.field.phone'), value: appUser.value?.phone },
  { label: t('staff.field.role'), value: t(canManageStaff.value ? 'staff.role.super_admin' : 'staff.role.admin') },
])

const currentPwd = ref('')
const newPwd = ref('')
const newPwd2 = ref('')
const showPwd = ref(false)
const submitting = ref(false)
const errorMsg = ref<string | null>(null)
const successMsg = ref<string | null>(null)

const newPwdStrength = computed(() => {
  const p = newPwd.value
  if (!p) return { score: 0, label: '' }
  let score = 0
  if (p.length >= 8) score++
  if (p.length >= 12) score++
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) score++
  if (/\d/.test(p)) score++
  if (/[^A-Za-z0-9]/.test(p)) score++
  const labels = [
    '',
    t('interfaceText.weakest'),
    t('interfaceText.weak'),
    t('interfaceText.fair'),
    t('interfaceText.strong'),
    t('interfaceText.strongest'),
  ]
  return { score, label: labels[Math.min(score, labels.length - 1)] }
})

const newPwdStrengthColor = computed(() => {
  const s = newPwdStrength.value.score
  if (s <= 1) return 'bg-red-500'
  if (s <= 2) return 'bg-orange-500'
  if (s <= 3) return 'bg-yellow-500'
  return 'bg-emerald-500'
})

const canSubmit = computed(() => {
  return (
    !submitting.value &&
    currentPwd.value.length > 0 &&
    newPwd.value.length >= 8 &&
    newPwd.value === newPwd2.value &&
    currentPwd.value !== newPwd.value
  )
})

const reset = () => {
  currentPwd.value = ''
  newPwd.value = ''
  newPwd2.value = ''
  showPwd.value = false
  errorMsg.value = null
  successMsg.value = null
}

watch(panel, () => {
  if (!submitting.value) reset()
})

const onSubmit = async () => {
  errorMsg.value = null
  successMsg.value = null
  if (!canSubmit.value) {
    if (newPwd.value.length < 8) errorMsg.value = t('interfaceText.min')
    else if (newPwd.value !== newPwd2.value) errorMsg.value = t('auth.passwordMismatch')
    else if (currentPwd.value === newPwd.value) errorMsg.value = t('interfaceText.same')
    return
  }
  submitting.value = true
  try {
    const fnUrl = (import.meta.env.VITE_SUPABASE_FUNCTIONS_URL as string | undefined)?.trim()
    if (!fnUrl) {
      throw new Error(t('interfaceText.unavailable'))
    }
    const {
      data: { session },
    } = await supabase.auth.getSession()
    if (!session?.access_token) {
      throw new Error(t('interfaceText.login'))
    }
    const res = await sessionFetch(`${fnUrl}/change-own-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        current_password: currentPwd.value,
        new_password: newPwd.value,
      }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({}))
      const reason = new Map([
        ['当前密码不正确', 'wrongPassword'],
        ['新密码长度至少 8 位', 'min'],
        ['新密码不能与旧密码相同', 'same'],
        ['invalid token', 'login'],
      ])
      throw new Error(t('interfaceText.' + (reason.get(j.error) ?? 'failed')))
    }
    successMsg.value = t('interfaceText.changed')
    reset()
  } catch (e: any) {
    errorMsg.value = e?.message ?? String(e)
  } finally {
    submitting.value = false
  }
}
const home = ref('')
const homeError = ref(false)
watch(
  appUser,
  (user) => {
    home.value = user ? loginHome(user) : ''
    homeError.value = false
  },
  { immediate: true },
)
function chooseHome(path: string) {
  if (!appUser.value) return
  homeError.value = !saveLoginHome(appUser.value, path)
  if (!homeError.value) home.value = path
}
</script>

<template>
  <div
    class="mx-auto w-full min-w-0 space-y-2 md:space-y-4"
    :class="managesChildren || canManageStaff ? 'max-w-none' : 'max-w-2xl'"
  >
    <Card
      v-if="appUser && homeOptions(appUser).length && route.path === '/settings'"
      class="p-2 space-y-1 md:p-3 md:space-y-2"
    >
      <h2 class="px-1 text-xs font-medium text-muted-foreground md:text-sm">{{ t('gallery.home') }}</h2>
      <div class="flex gap-1 rounded-xl bg-muted/60 md:p-1" role="group" :aria-label="t('gallery.home')">
        <Button
          v-for="path in ['', ...homeOptions(appUser)]"
          :key="path"
          :variant="home === path ? 'default' : 'ghost'"
          class="flex-1 min-w-0 h-auto min-h-11 whitespace-normal px-1 text-xs [overflow-wrap:anywhere]"
          :aria-pressed="home === path"
          @click="chooseHome(path)"
        >
          {{ t(path === '/workspace' ? 'desk.title' : path ? 'nav.catalog' : 'gallery.default') }}
        </Button>
      </div>
      <p v-if="homeError" role="alert">{{ t('feedback.failed') }}</p>
    </Card>
    <div v-if="managesChildren" class="grid grid-cols-2 rounded-xl border bg-muted p-0.5 sm:max-w-md">
      <button
        v-for="password in [false, true]"
        :key="String(password)"
        type="button"
        :aria-pressed="passwordPanel === password"
        class="rounded-lg py-2 px-1 min-h-11 text-sm font-medium"
        :class="passwordPanel === password ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground'"
        @click="passwordPanel = password"
      >
        {{ t(password ? 'child.password' : 'child.title') }}
      </button>
    </div>
    <nav
      v-if="canManageStaff"
      :aria-label="t('nav.settings')"
      class="grid grid-cols-2 gap-1 rounded-xl border bg-card p-1 shadow-sm md:flex md:flex-wrap"
    >
      <RouterLink
        v-for="tab in [
          { to: '/settings', label: t('staff.profileTitle') },
          { to: '/settings/staff', label: t('staff.title') },
          { to: '/settings/permissions', label: t('staff.permissions') },
          { to: '/settings/test-customers', label: t('testCustomer.title') },
        ]"
        :key="tab.to"
        :to="tab.to"
        class="rounded-lg px-3 py-2.5 text-center text-sm font-medium text-muted-foreground hover:bg-muted aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
        :aria-current="route.path === tab.to ? 'page' : undefined"
      >
        {{ tab.label }}
      </RouterLink>
    </nav>

    <Transition name="settings-panel" mode="out-in" appear>
      <div :key="panel" :class="managesChildren ? 'min-w-0' : ['space-y-4', { 'max-w-2xl': panel === 'profile' }]">
        <StaffManagementPage v-if="panel === 'staff'" />
        <StaffPermissions v-else-if="panel === 'permissions'" />
        <TestCustomerAccounts v-else-if="panel === 'testCustomers'" />
        <template v-else>
          <MemberPanel
            v-if="appUser?.role === 'customer' && account && !account.parent_id && !passwordPanel"
            :key="authUser?.id"
          />
          <CustomerChildren
            :class="{ hidden: passwordPanel }"
            v-if="appUser?.role === 'customer' && account && !account.parent_id"
            :key="account.id"
          />
          <Card v-if="isAdmin">
            <CardHeader>
              <CardTitle class="flex items-center gap-2 text-base">
                <UserRound class="h-4 w-4" />
                {{ t('staff.profileTitle') }}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                <div v-for="field in profileFields" :key="field.label" class="min-w-0">
                  <dt class="text-xs text-muted-foreground">{{ field.label }}</dt>
                  <dd class="mt-1 break-words text-sm font-medium">{{ field.value || '—' }}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card :class="managesChildren && !passwordPanel ? 'hidden' : 'max-w-2xl'">
            <CardHeader>
              <CardTitle class="flex items-center gap-2 text-base">
                <KeyRound class="h-4 w-4" />
                {{ t('child.password') }}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p v-if="ownCompany" class="mb-4 break-words text-sm">
                <span class="text-muted-foreground">{{ t('funds.company') }} ·</span>
                {{ ownCompany }}
              </p>
              <form class="space-y-3" @submit.prevent="onSubmit">
                <div>
                  <Label for="current-pwd">{{ t('interfaceText.current') }} *</Label>
                  <div class="relative">
                    <Input
                      id="current-pwd"
                      v-model="currentPwd"
                      :type="showPwd ? 'text' : 'password'"
                      autocomplete="current-password"
                      :placeholder="t('interfaceText.enterCurrent')"
                      class="h-9 pr-10"
                    />
                    <button
                      type="button"
                      class="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                      :aria-label="showPwd ? t('interfaceText.hide') : t('auth.showPassword')"
                      @click="showPwd = !showPwd"
                    >
                      <component :is="showPwd ? EyeOff : Eye" class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <Label for="new-pwd">
                    {{ t('auth.newPassword') }} *
                    <span class="text-xs text-muted-foreground">{{ t('interfaceText.minimum') }}</span>
                  </Label>
                  <div class="relative">
                    <Input
                      id="new-pwd"
                      v-model="newPwd"
                      :type="showPwd ? 'text' : 'password'"
                      autocomplete="new-password"
                      :placeholder="t('interfaceText.enterNew')"
                      class="h-9 pr-10"
                    />
                    <button
                      type="button"
                      class="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                      :aria-label="showPwd ? t('interfaceText.hide') : t('auth.showPassword')"
                      @click="showPwd = !showPwd"
                    >
                      <component :is="showPwd ? EyeOff : Eye" class="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div v-if="newPwd" class="mt-1.5 flex items-center gap-2">
                    <div class="flex-1 h-1 rounded-full bg-muted overflow-hidden">
                      <div
                        class="h-full transition-all"
                        :class="newPwdStrengthColor"
                        :style="{ width: `${(newPwdStrength.score / 4) * 100}%` }"
                      />
                    </div>
                    <span class="text-xs text-muted-foreground shrink-0">{{ newPwdStrength.label }}</span>
                  </div>
                </div>

                <div>
                  <Label for="new-pwd2">{{ t('auth.confirmNewPassword') }} *</Label>
                  <Input
                    id="new-pwd2"
                    v-model="newPwd2"
                    :type="showPwd ? 'text' : 'password'"
                    autocomplete="new-password"
                    :placeholder="t('interfaceText.again')"
                    class="h-9"
                  />
                  <p v-if="newPwd2 && newPwd !== newPwd2" class="text-xs text-destructive mt-1">
                    {{ t('auth.passwordMismatch') }}
                  </p>
                </div>

                <p v-if="errorMsg" class="text-xs text-destructive">{{ errorMsg }}</p>
                <p v-if="successMsg" class="text-xs text-emerald-600">{{ successMsg }}</p>

                <div class="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" @click="reset">
                    {{ t('customer.productsAll.import.reset') }}
                  </Button>
                  <Button type="submit" :disabled="!canSubmit">
                    <Loader2 v-if="submitting" class="mr-2 h-4 w-4 animate-spin" />
                    {{ t('child.password') }}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </template>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .settings-panel-enter-active,
  .settings-panel-leave-active {
    transition:
      opacity 150ms ease,
      transform 150ms ease;
  }

  .settings-panel-enter-from,
  .settings-panel-leave-to {
    opacity: 0;
    transform: translateY(5px);
  }
}
</style>
