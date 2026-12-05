<script setup lang="ts">
/**
 * StaffManagementPage —— admin 员工账号管理
 *
 * 功能：
 *   - 列表：显示现有员工 (admin / checker / warehouse / finance)
 *   - 新建：模态框填写邮箱 + 初始密码 + 角色 + 姓名
 *   - 禁用/启用：留接口，迁移 0026 后接入
 */
import { ref, onMounted, computed } from 'vue'
import {
  Plus,
  RefreshCcw,
  ShieldCheck,
  Package,
  Wallet,
  Wrench,
  KeyRound,
  Copy,
  Users,
  Search,
  Check,
  Mail,
} from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { useStaffManagement, type StaffRole, type StaffMember } from '@/composables/useStaffManagement'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Label from '@/components/ui/Label.vue'
import Card from '@/components/ui/Card.vue'
import Badge from '@/components/ui/Badge.vue'
import Dialog from '@/components/ui/Dialog.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import { notify } from '@/composables/useFeedback'
import { reportIfInteresting } from '@/lib/sentry'

const { t } = useI18n()
const { members, loading, error, fetchMembers, createMember, resetPassword, roles } = useStaffManagement()

const search = ref('')
const showDialog = ref(false)
const resetOpen = computed({
  get: () => resetTarget.value !== null,
  set: (open: boolean) => {
    if (!open) closeResetDialog()
  },
})
const submitting = ref(false)
const dialogError = ref<string | null>(null)

// 重置密码 dialog 状态
const resetTarget = ref<StaffMember | null>(null)
const resetTempPassword = ref<string | null>(null)
const resetEmail = ref<string | null>(null)
const resetCompleted = ref(false)
const resetCustomPassword = ref('')
const resetCustomPassword2 = ref('')
const resetLoading = ref(false)
const resetCopied = ref(false)
const resetDialogError = ref<string | null>(null)
const form = ref<{
  email: string
  password: string
  password2: string
  role: StaffRole
  full_name: string
  phone: string
}>({
  email: '',
  password: '',
  password2: '',
  role: 'checker',
  full_name: '',
  phone: '',
})

const roleIcon = (r: StaffRole) => {
  switch (r) {
    case 'admin':
      return ShieldCheck
    case 'checker':
      return ShieldCheck
    case 'warehouse':
      return Package
    case 'finance':
      return Wallet
    default:
      return Wrench
  }
}

const grouped = computed(() => {
  const out: Record<StaffRole, StaffMember[]> = {
    admin: [],
    checker: [],
    warehouse: [],
    finance: [],
  }
  const query = search.value.trim().toLowerCase()
  for (const m of members.value) {
    if (query && ![m.full_name, m.email, m.phone].some((value) => value?.toLowerCase().includes(query))) continue
    if (m.role in out) out[m.role as StaffRole].push(m)
  }
  return out
})

onMounted(() => fetchMembers())

const onOpenDialog = () => {
  showDialog.value = true
  dialogError.value = null
  form.value = {
    email: '',
    password: '',
    password2: '',
    role: 'checker',
    full_name: '',
    phone: '',
  }
}

const onSubmit = async () => {
  if (submitting.value) return
  dialogError.value = null
  const v = form.value
  if (v.password !== v.password2) {
    dialogError.value = t('staff.passwordMismatch')
    return
  }
  submitting.value = true
  const r = await createMember({
    email: v.email.trim(),
    password: v.password,
    role: v.role,
    full_name: v.full_name.trim(),
    phone: v.phone.trim() || undefined,
  })
  submitting.value = false
  if (r.ok) {
    showDialog.value = false
    notify.success(t('feedback.created'))
  } else {
    dialogError.value = r.error ?? t('staff.createFail')
  }
}

const openResetDialog = (m: StaffMember) => {
  resetTarget.value = m
  resetTempPassword.value = null
  resetEmail.value = null
  resetCompleted.value = false
  resetCustomPassword.value = ''
  resetCustomPassword2.value = ''
  resetCopied.value = false
  resetDialogError.value = null
}

const closeResetDialog = () => {
  resetTarget.value = null
  resetTempPassword.value = null
  resetEmail.value = null
  resetCompleted.value = false
  resetCustomPassword.value = ''
  resetCustomPassword2.value = ''
  resetLoading.value = false
  resetCopied.value = false
  resetDialogError.value = null
}

const onResetPassword = async (newPassword?: string) => {
  if (!resetTarget.value || resetLoading.value) return
  resetDialogError.value = null
  if (newPassword !== undefined && newPassword.length < 8) {
    resetDialogError.value = t('staff.resetPasswordTooShort')
    return
  }
  if (newPassword !== undefined && newPassword !== resetCustomPassword2.value) {
    resetDialogError.value = t('staff.resetPasswordMismatch')
    return
  }
  resetLoading.value = true
  const r = await resetPassword(resetTarget.value.id, newPassword)
  resetLoading.value = false
  if (r.ok && r.tempPassword) {
    resetTempPassword.value = r.tempPassword
    resetEmail.value = r.email ?? null
  } else if (r.ok) {
    resetEmail.value = r.email ?? null
    resetCompleted.value = true
  } else {
    reportIfInteresting(new Error(r.error ?? '重置失败'), { phase: 'resetStaffPassword' })
    resetDialogError.value = r.error ?? '重置失败'
  }
}

const copyTempPassword = async () => {
  if (!resetTempPassword.value) return
  try {
    await navigator.clipboard.writeText(resetTempPassword.value)
    resetCopied.value = true
    notify.success(t('feedback.copied'))
  } catch {
    notify.error(t('feedback.copyFailed'))
  }
}
</script>

<template>
  <div class="space-y-6">
    <header class="page-heading">
      <div>
        <p class="page-eyebrow">{{ t('nav.admin') }}</p>
        <h1 class="page-title mt-1.5">{{ t('staff.title') }}</h1>
        <p class="page-description">{{ t('staff.pageDescription') }}</p>
      </div>
      <div class="flex items-center gap-2">
        <Button variant="outline" :disabled="loading" @click="fetchMembers">
          <RefreshCcw class="h-4 w-4" :class="{ 'animate-spin': loading }" />
          {{ t('common.refresh') }}
        </Button>
        <Button @click="onOpenDialog">
          <Plus class="h-4 w-4" />
          {{ t('staff.createBtn') }}
        </Button>
      </div>
    </header>

    <div v-if="error" role="alert" class="form-error">{{ error }}</div>

    <Card class="flex flex-wrap items-center justify-between gap-3 p-4">
      <div class="flex items-center gap-3">
        <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Users class="h-5 w-5" />
        </div>
        <div>
          <p class="text-sm font-medium">{{ t('staff.directory') }}</p>
          <p class="mt-0.5 text-xs text-muted-foreground">{{ t('staff.memberCount', { n: members.length }) }}</p>
        </div>
      </div>
      <div class="relative w-full sm:w-72">
        <Search class="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          v-model="search"
          type="search"
          class="pl-9"
          :placeholder="t('staff.searchPlaceholder')"
          :aria-label="t('common.search')"
        />
      </div>
    </Card>

    <div class="grid items-start gap-4 xl:grid-cols-2">
      <Card v-for="role in roles" :key="role" class="overflow-hidden">
        <div class="flex items-center gap-3 border-b border-border/60 bg-muted/25 px-5 py-4">
          <div
            class="flex h-9 w-9 items-center justify-center rounded-lg border border-primary/10 bg-primary/5 text-primary"
          >
            <component :is="roleIcon(role)" class="h-4 w-4" />
          </div>
          <h2 class="flex-1 text-sm font-semibold">{{ t(`staff.role.${role}`) }}</h2>
          <Badge variant="secondary" class="tabular-nums">{{ grouped[role].length }}</Badge>
        </div>
        <div class="px-5">
          <div v-if="loading && members.length === 0" class="space-y-5 py-5">
            <div v-for="n in 2" :key="n" class="flex items-center gap-3">
              <Skeleton class="h-10 w-10 rounded-full" />
              <div class="flex-1 space-y-2">
                <Skeleton class="h-4 w-28" />
                <Skeleton class="h-3 w-44" />
              </div>
            </div>
          </div>
          <div v-else-if="grouped[role].length === 0" class="flex flex-col items-center gap-2 py-10 text-center">
            <Users class="h-7 w-7 text-muted-foreground/40" />
            <p class="text-sm text-muted-foreground">{{ search ? t('staff.noSearchResults') : t('staff.empty') }}</p>
          </div>
          <ul v-else class="divide-y divide-border/60">
            <li v-for="member in grouped[role]" :key="member.id" class="group flex items-center gap-3 py-4">
              <div
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold text-muted-foreground"
              >
                {{ (member.full_name || member.email || '?').slice(0, 1).toUpperCase() }}
              </div>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium">{{ member.full_name || '—' }}</p>
                <p class="mt-1 truncate text-xs text-muted-foreground">
                  {{ member.email || member.phone || member.id.slice(0, 8) }}
                </p>
              </div>
              <span
                class="inline-flex shrink-0 items-center gap-1.5 text-xs"
                :class="member.is_active ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground'"
              >
                <span
                  class="h-1.5 w-1.5 rounded-full"
                  :class="member.is_active ? 'bg-emerald-500' : 'bg-muted-foreground/50'"
                />
                {{ member.is_active ? t('staff.active') : t('staff.inactive') }}
              </span>
              <Button
                variant="ghost"
                size="icon"
                class="h-9 w-9"
                :title="t('staff.resetTitle')"
                :aria-label="`${t('staff.resetTitle')} ${member.full_name || member.email}`"
                @click="openResetDialog(member)"
              >
                <KeyRound class="h-4 w-4" />
              </Button>
            </li>
          </ul>
        </div>
      </Card>
    </div>

    <Dialog
      v-model:open="showDialog"
      :title="t('staff.createTitle')"
      :description="t('staff.createDescription')"
      :busy="submitting"
      size="lg"
    >
      <form id="create-staff-form" class="space-y-5" @submit.prevent="onSubmit">
        <p v-if="dialogError" role="alert" class="form-error">{{ dialogError }}</p>
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="field-group">
            <Label for="staff-name">{{ t('staff.field.full_name') }} *</Label>
            <Input id="staff-name" v-model="form.full_name" required autocomplete="name" :disabled="submitting" />
          </div>
          <div class="field-group">
            <Label for="staff-role">{{ t('staff.field.role') }} *</Label>
            <select id="staff-role" v-model="form.role" class="select-control" :disabled="submitting">
              <option v-for="role in roles" :key="role" :value="role">{{ t(`staff.role.${role}`) }}</option>
            </select>
          </div>
          <div class="field-group">
            <Label for="staff-email">{{ t('staff.field.email') }} *</Label>
            <Input
              id="staff-email"
              v-model="form.email"
              type="email"
              required
              autocomplete="email"
              placeholder="name@company.uz"
              :disabled="submitting"
            />
          </div>
          <div class="field-group">
            <Label for="staff-phone">{{ t('staff.field.phone') }}</Label>
            <Input
              id="staff-phone"
              v-model="form.phone"
              type="tel"
              autocomplete="tel"
              placeholder="+998"
              :disabled="submitting"
            />
          </div>
        </div>
        <div class="rounded-xl border border-border/70 bg-muted/30 p-4">
          <div class="mb-4 flex items-center gap-2 text-sm font-medium">
            <KeyRound class="h-4 w-4 text-primary" />
            {{ t('staff.initialPassword') }}
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="field-group">
              <Label for="staff-password">{{ t('staff.field.password') }} *</Label>
              <Input
                id="staff-password"
                v-model="form.password"
                type="password"
                required
                minlength="8"
                autocomplete="new-password"
                :disabled="submitting"
              />
              <p class="field-hint">{{ t('auth.passwordTooShort') }}</p>
            </div>
            <div class="field-group">
              <Label for="staff-password-again">{{ t('staff.field.password2') }} *</Label>
              <Input
                id="staff-password-again"
                v-model="form.password2"
                type="password"
                required
                minlength="8"
                autocomplete="new-password"
                :disabled="submitting"
              />
            </div>
          </div>
        </div>
      </form>
      <template #footer>
        <div class="flex justify-end gap-2">
          <Button variant="outline" :disabled="submitting" @click="showDialog = false">{{ t('common.cancel') }}</Button>
          <Button type="submit" form="create-staff-form" :loading="submitting">
            {{ submitting ? t('common.loading') : t('staff.createBtn') }}
          </Button>
        </div>
      </template>
    </Dialog>

    <Dialog
      v-model:open="resetOpen"
      :title="t('staff.resetTitle')"
      :description="`${resetTarget?.full_name || ''}${resetTarget?.email ? ' · ' + resetTarget.email : ''}`"
      :busy="resetLoading"
    >
      <div class="space-y-5">
        <p v-if="resetDialogError" role="alert" class="form-error">{{ resetDialogError }}</p>
        <template v-if="!resetTempPassword && !resetCompleted">
          <p class="text-sm leading-relaxed text-muted-foreground">{{ t('staff.resetDesc') }}</p>
          <div class="field-group">
            <Label for="staff-reset-password">{{ t('staff.resetNewPassword') }}</Label>
            <Input
              id="staff-reset-password"
              v-model="resetCustomPassword"
              type="password"
              autocomplete="new-password"
              minlength="8"
              :disabled="resetLoading"
            />
          </div>
          <div class="field-group">
            <Label for="staff-reset-password-again">{{ t('staff.resetConfirmPassword') }}</Label>
            <Input
              id="staff-reset-password-again"
              v-model="resetCustomPassword2"
              type="password"
              autocomplete="new-password"
              minlength="8"
              :disabled="resetLoading"
            />
          </div>
        </template>
        <template v-else-if="resetCompleted">
          <div role="status" class="form-success flex items-center gap-2">
            <Check class="h-4 w-4" />
            {{ t('staff.passwordUpdated') }}
          </div>
          <p v-if="resetEmail" class="text-sm text-muted-foreground">{{ resetEmail }}</p>
        </template>
        <template v-else>
          <p class="form-notice">{{ t('staff.temporaryPasswordNotice') }}</p>
          <p v-if="resetEmail" class="flex items-center gap-2 text-sm text-muted-foreground">
            <Mail class="h-4 w-4" />
            {{ resetEmail }}
          </p>
          <div class="flex items-center gap-2">
            <Input
              :model-value="resetTempPassword ?? ''"
              readonly
              :aria-label="t('staff.initialPassword')"
              class="font-mono"
            />
            <Button variant="outline" :aria-label="t('staff.copyPassword')" @click="copyTempPassword">
              <Check v-if="resetCopied" class="h-4 w-4 text-emerald-600" />
              <Copy v-else class="h-4 w-4" />
              {{ resetCopied ? t('feedback.copied') : t('staff.copyPassword') }}
            </Button>
          </div>
        </template>
      </div>
      <template #footer>
        <div v-if="!resetTempPassword && !resetCompleted" class="flex flex-wrap justify-end gap-2">
          <Button variant="outline" :disabled="resetLoading" @click="closeResetDialog">{{ t('common.cancel') }}</Button>
          <Button
            variant="outline"
            :disabled="resetLoading || resetCustomPassword.length < 8 || resetCustomPassword !== resetCustomPassword2"
            @click="onResetPassword(resetCustomPassword)"
          >
            {{ t('staff.setPassword') }}
          </Button>
          <Button :loading="resetLoading" @click="onResetPassword()">{{ t('staff.generateTemporaryPassword') }}</Button>
        </div>
        <div v-else class="flex justify-end">
          <Button @click="closeResetDialog">{{ t('common.done') }}</Button>
        </div>
      </template>
    </Dialog>
  </div>
</template>
