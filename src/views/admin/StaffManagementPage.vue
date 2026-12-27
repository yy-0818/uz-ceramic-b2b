<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import { onPageRefresh } from '@/composables/usePageRefresh'
import Select from '@/components/ui/Select.vue'
import { ref, onMounted, computed } from 'vue'
import AccountActions from '../settings/AccountActions.vue'
import {
  UserCog,
  Plus,
  RefreshCcw,
  ShieldCheck,
  Eye,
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

import { useAuth } from '@/composables/useAuth'
import { supabase } from '@/lib/supabase'
const { canManageStaff } = useAuth()
const profile = ref<{ id: string; full_name: string; phone: string } | null>(null)
const savingProfile = ref(false)
const profileError = ref(false)
function openProfile(member: StaffMember) {
  profileError.value = false
  profile.value = { id: member.id, full_name: member.full_name ?? '', phone: member.phone ?? '' }
}
async function saveProfile() {
  const m = profile.value
  if (!m?.full_name?.trim() || savingProfile.value) return
  savingProfile.value = true
  try {
    const { error } = await supabase.rpc('edit_staff_profile', {
      p_id: m.id,
      p_name: m.full_name.trim(),
      p_phone: m.phone?.trim() || '',
    } as never)
    if (error) throw error
    profile.value = null
    await fetchMembers()
  } catch {
    profileError.value = true
  } finally {
    savingProfile.value = false
  }
}
const { t } = useI18n()
const { members, loading, error, fetchMembers, createMember, resetPassword, setRole, roles } = useStaffManagement()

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
const resetLoading = ref(false)
const resetCopied = ref(false)
const resetDialogError = ref<string | null>(null)
const form = ref<{
  email: string
  password: string
  password2: string
  role: 'admin' | 'clerk' | 'guest'
  full_name: string
  phone: string
}>({
  email: '',
  password: '',
  password2: '',
  role: 'guest',
  full_name: '',
  phone: '',
})

const roleIcon = (role: StaffRole) => (role === 'guest' ? Eye : ShieldCheck)
const creatableRoles = roles.filter((role) => role === 'admin' || role === 'clerk' || role === 'guest')

const roleTarget = ref<StaffMember | null>(null)
const selectedRole = ref<(typeof creatableRoles)[number]>('guest')
const roleSaving = ref(false)
const roleError = ref<string | null>(null)

function openRoleDialog(member: StaffMember) {
  if (member.role === 'super_admin') return
  selectedRole.value = member.role === 'pending' ? 'guest' : member.role
  roleError.value = null
  roleTarget.value = member
}

async function saveRole() {
  if (!roleTarget.value || roleSaving.value) return
  roleSaving.value = true
  roleError.value = null
  try {
    const result = await setRole(roleTarget.value.id, selectedRole.value)
    if (result.error) roleError.value = result.error
    else roleTarget.value = null
  } catch {
    roleError.value = t('feedback.failed')
  } finally {
    roleSaving.value = false
  }
}

const grouped = computed(() => {
  const out: Record<StaffRole, StaffMember[]> = {
    super_admin: [],
    admin: [],
    clerk: [],
    guest: [],
    pending: [],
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
    role: 'guest',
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
  resetCopied.value = false
  resetDialogError.value = null
}

const closeResetDialog = () => {
  resetTarget.value = null
  resetTempPassword.value = null
  resetEmail.value = null
  resetLoading.value = false
  resetCopied.value = false
  resetDialogError.value = null
}

const onResetPassword = async () => {
  if (!resetTarget.value || resetLoading.value) return
  resetDialogError.value = null
  resetLoading.value = true
  const result = await resetPassword(resetTarget.value.id)
  resetLoading.value = false
  if (result.ok && result.tempPassword) {
    resetTempPassword.value = result.tempPassword
    resetEmail.value = result.email ?? null
  } else {
    resetDialogError.value = result.error ?? t('staff.resetMissingPassword')
    reportIfInteresting(new Error(resetDialogError.value), { phase: 'resetStaffPassword' })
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

const pullEnabled = onPageRefresh(
  async () => {
    await fetchMembers()
    return !error.value
  },
  { busy: () => loading.value || savingProfile.value },
)
</script>

<template>
  <div class="space-y-4">
    <div v-if="error" role="alert" class="form-error">{{ error }}</div>

    <Card class="flex flex-wrap items-center justify-between gap-3 p-3">
      <div class="flex items-center gap-3">
        <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Users class="h-5 w-5" />
        </div>
        <div>
          <p class="text-sm font-medium">{{ t('staff.directory') }}</p>
          <p class="mt-0.5 text-xs text-muted-foreground">{{ t('staff.memberCount', { n: members.length }) }}</p>
        </div>
      </div>
      <div class="relative order-last w-full lg:order-none lg:ml-auto lg:w-72">
        <Search class="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          v-model="search"
          type="search"
          class="pl-9"
          :placeholder="t('staff.searchPlaceholder')"
          :aria-label="t('common.search')"
        />
      </div>
      <div class="ml-auto lg:ml-0 flex flex-wrap items-center justify-end gap-2">
        <Button
          v-if="!pullEnabled"
          class="max-sm:w-10 max-sm:px-0"
          :aria-label="t('common.refresh')"
          variant="outline"
          :disabled="loading"
          @click="fetchMembers()"
        >
          <RefreshCcw class="h-4 w-4" :class="{ 'animate-spin': loading }" />
          <span class="hidden sm:inline">{{ t('common.refresh') }}</span>
        </Button>
        <Button v-if="canManageStaff" @click="onOpenDialog">
          <Plus class="h-4 w-4" />
          {{ t('staff.createBtn') }}
        </Button>
      </div>
    </Card>

    <div class="grid items-start gap-4">
      <Card
        v-for="role in roles.filter(
          (role) =>
            grouped[role].length > 0 || (role === 'admin' && !Object.values(grouped).some((group) => group.length)),
        )"
        :key="role"
        class="overflow-hidden"
      >
        <div class="flex items-center gap-3 border-b border-border/60 bg-muted/25 px-4 py-2.5">
          <div
            class="flex h-9 w-9 items-center justify-center rounded-lg border border-primary/10 bg-primary/5 text-primary"
          >
            <component :is="roleIcon(role)" class="h-4 w-4" />
          </div>
          <h2 class="flex-1 text-sm font-semibold">{{ t(`staff.role.${role}`) }}</h2>
          <Badge variant="secondary" class="tabular-nums">{{ grouped[role].length }}</Badge>
        </div>
        <div class="px-5">
          <div v-loading-surface v-if="loading && members.length === 0" class="space-y-5 py-5">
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
            <li
              v-for="member in grouped[role]"
              :key="member.id"
              class="flex flex-wrap items-center gap-3 py-4"
              data-reveal-parts
            >
              <div
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold text-muted-foreground"
              >
                {{ (member.full_name || member.email || '?').slice(0, 1).toUpperCase() }}
              </div>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium">{{ member.full_name || '—' }}</p>
                <p class="mt-1 break-all text-sm text-muted-foreground">
                  {{ member.email || '—' }}
                </p>
              </div>
              <div class="flex w-full flex-wrap items-center justify-end gap-2 lg:w-auto">
                <span
                  class="mr-auto inline-flex shrink-0 items-center gap-1.5 text-xs"
                  :class="member.is_active ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground'"
                >
                  <span
                    class="h-1.5 w-1.5 rounded-full"
                    :class="member.is_active ? 'bg-emerald-500' : 'bg-muted-foreground/50'"
                  />
                  {{ member.is_active ? t('staff.active') : t('staff.inactive') }}
                </span>
                <Button
                  v-if="member.role !== 'super_admin'"
                  size="sm"
                  variant="outline"
                  class="max-md:min-h-11"
                  @click="openProfile(member)"
                >
                  {{ t('common.edit') }}
                </Button>
                <AccountActions
                  v-if="canManageStaff"
                  :account="member"
                  :protected-account="member.role === 'super_admin'"
                  @changed="fetchMembers()"
                >
                  <RouterLink
                    v-if="['admin', 'clerk', 'guest'].includes(member.role)"
                    :to="{ path: '/settings/permissions', query: { user: member.id } }"
                    class="text-sm font-medium text-primary hover:underline"
                  >
                    <ShieldCheck class="hidden action-label size-4" />
                    {{ t('staff.permissions') }}
                  </RouterLink>
                  <Button
                    v-if="member.role !== 'super_admin'"
                    variant="ghost"
                    size="sm"
                    class="shrink-0"
                    :aria-label="`${t('staff.changeRole')} ${member.full_name ?? member.id}`"
                    :title="t('staff.changeRole')"
                    @click="openRoleDialog(member)"
                  >
                    <UserCog class="h-4 w-4" />
                    {{ t('staff.changeRole') }}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    class="size-9 max-md:size-11"
                    v-if="member.role !== 'pending'"
                    :title="t('staff.resetTitle')"
                    :aria-label="`${t('staff.resetTitle')} ${member.full_name || member.email}`"
                    @click="openResetDialog(member)"
                  >
                    <KeyRound class="h-4 w-4" />
                    <span class="hidden action-label">{{ t('staff.resetTitle') }}</span>
                  </Button>
                </AccountActions>
              </div>
            </li>
          </ul>
        </div>
      </Card>
    </div>

    <Dialog
      :open="!!profile"
      :title="t('staff.editProfile')"
      :busy="savingProfile"
      @update:open="!$event && (profile = null)"
    >
      <form v-if="profile" class="space-y-3" @submit.prevent="saveProfile">
        <Label for="edit-name">{{ t('staff.field.full_name') }}</Label>
        <Input id="edit-name" v-model="profile.full_name" required maxlength="100" />
        <Label for="edit-phone">{{ t('staff.field.phone') }}</Label>
        <Input id="edit-phone" v-model="profile.phone" type="tel" maxlength="40" />
        <p v-if="profileError" class="form-error" role="alert">{{ t('feedback.failed') }}</p>
        <Button type="submit" :loading="savingProfile" :disabled="!profile.full_name?.trim()">
          {{ t('common.save') }}
        </Button>
      </form>
    </Dialog>
    <Dialog
      :open="roleTarget !== null"
      :title="t('staff.changeRole')"
      :description="roleTarget?.full_name ?? undefined"
      :busy="roleSaving"
      @update:open="!$event && (roleTarget = null)"
    >
      <form class="space-y-4" @submit.prevent="saveRole">
        <p class="text-sm text-muted-foreground">{{ t('staff.roleReset') }}</p>
        <p v-if="roleError" role="alert" class="form-error">{{ roleError }}</p>
        <Select
          v-model="selectedRole"
          :aria-label="t('staff.changeRole')"
          :options="creatableRoles.map((role) => ({ value: role, label: t(`staff.role.${role}`) }))"
          :disabled="roleSaving"
        />
        <div class="flex justify-end gap-2">
          <Button variant="outline" :disabled="roleSaving" @click="roleTarget = null">{{ t('common.cancel') }}</Button>
          <Button type="submit" :loading="roleSaving" :disabled="selectedRole === roleTarget?.role">
            {{ t('common.save') }}
          </Button>
        </div>
      </form>
    </Dialog>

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
            <Select
              id="staff-role"
              v-model="form.role"
              :disabled="submitting"
              class="w-full"
              :options="creatableRoles.map((role) => ({ value: role, label: t(`staff.role.${role}`) }))"
            />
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
        <p v-if="!resetTempPassword" class="text-sm leading-relaxed text-muted-foreground">
          {{ t('staff.resetDesc') }}
        </p>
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
        <div v-if="!resetTempPassword" class="flex flex-wrap justify-end gap-2">
          <Button variant="outline" :disabled="resetLoading" @click="closeResetDialog">{{ t('common.cancel') }}</Button>
          <Button :loading="resetLoading" @click="onResetPassword()">{{ t('staff.generateTemporaryPassword') }}</Button>
        </div>
        <div v-else class="flex justify-end">
          <Button @click="closeResetDialog">{{ t('common.done') }}</Button>
        </div>
      </template>
    </Dialog>
  </div>
</template>
