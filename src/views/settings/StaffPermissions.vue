<script setup lang="ts">
import { onPageRefresh } from '@/composables/usePageRefresh'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import { clerk, clerkScope, grants, visitor, labels, type Grant } from '@/lib/staffPermissions'
import StaffPermissionsSkeleton from './StaffPermissionsSkeleton.vue'
import Select from '@/components/ui/Select.vue'
import Button from '@/components/ui/Button.vue'
import { useStaffManagement } from '@/composables/useStaffManagement'
const { t } = useI18n()
const route = useRoute()
const { members, fetchMembers, error } = useStaffManagement()
const staff = computed(() =>
  members.value.filter((m) => m.role === 'clerk' || m.role === 'admin' || m.role === 'guest'),
)
const loading = ref(true)
const options = computed(() =>
  staff.value.map((m) => ({
    value: m.id,
    label: [m.full_name || m.email || m.id, t('staff.role.' + m.role)].join(' · '),
  })),
)
const selected = ref('')
const member = computed(() => staff.value.find((m) => m.id === selected.value))
const guest = computed(() => member.value?.role === 'guest')
const isClerk = computed(() => member.value?.role === 'clerk')
const defaults = computed(() => (guest.value ? visitor : isClerk.value ? clerk : grants))
const scope = computed(() => (isClerk.value ? clerkScope : defaults.value))
const groups: { title: string; keys: Grant[] }[] = [
  { title: 'staff.stockGroup', keys: ['products', 'images', 'catalog', 'inventory', 'receipts', 'prices'] },
  { title: 'staff.orderGroup', keys: ['checkout', 'orders', 'finance', 'warehouse'] },
  { title: 'staff.teamGroup', keys: ['assign', 'accounts', 'chat', 'notifications'] },
]
const visibleGroups = computed(() =>
  groups
    .map((group) => ({ ...group, keys: group.keys.filter((k) => scope.value.includes(k)) }))
    .filter((group) => group.keys.length),
)
const editors = ref<Record<string, boolean>>({})
const editor = ref(false)
const draft = ref<Grant[]>([])
const stored = ref<Record<string, Grant[] | null>>({})
const busy = ref(false)
const saved = ref(false)
const failed = ref(false)
const dirty = computed(
  () =>
    editor.value !== !!editors.value[selected.value] ||
    grants.some((k) => draft.value.includes(k) !== (stored.value[selected.value] ?? defaults.value).includes(k)),
)
function choose(id: string) {
  selected.value = id
  editor.value = !!editors.value[id]
  draft.value = [...(stored.value[id] ?? defaults.value)]
  saved.value = failed.value = false
}
async function load() {
  loading.value = true
  try {
    await fetchMembers()
    if (error.value || !staff.value.length) return
    const result = await supabase
      .from('users')
      .select('id,staff_permissions,edit_staff')
      .in(
        'id',
        staff.value.map((m) => m.id),
      )
    if (result.error || result.data.length !== staff.value.length) {
      error.value = t('feedback.failed')
      return
    }
    editors.value = Object.fromEntries(
      (result.data as { id: string; edit_staff: boolean }[]).map((row) => [row.id, row.edit_staff]),
    )
    stored.value = Object.fromEntries(
      (result.data as unknown as { id: string; staff_permissions: Grant[] | null }[]).map((row) => [
        row.id,
        row.staff_permissions,
      ]),
    )
    choose(staff.value.find((m) => m.id === (selected.value || route.query.user))?.id ?? staff.value[0]!.id)
  } catch {
    error.value = t('feedback.failed')
  } finally {
    loading.value = false
  }
}
onMounted(load)
function toggle(key: Grant) {
  const next = new Set(draft.value)
  if (next.delete(key)) {
    if (key === 'products') next.delete('images')
    if (key === 'orders') {
      next.delete('finance')
      next.delete('warehouse')
    }
    if (key === 'catalog') next.delete('checkout')
  } else {
    next.add(key)
    if (key === 'finance' || key === 'warehouse') next.add('orders')
    if (key === 'images') next.add('products')
    if (key === 'checkout') next.add('catalog')
  }
  draft.value = [...next]
  saved.value = failed.value = false
}
function clearFeedback() {
  saved.value = failed.value = false
}
function restore() {
  editor.value = false
  draft.value = [...defaults.value]
  saved.value = failed.value = false
}
async function save() {
  if (!member.value || busy.value) return
  busy.value = true
  saved.value = failed.value = false
  try {
    const value = !isClerk.value && defaults.value.every((k) => draft.value.includes(k)) ? null : draft.value
    const { error } = await supabase
      .from('users')
      .update({ edit_staff: editor.value, staff_permissions: value } as never)
      .eq('id', selected.value)
      .eq('role', guest.value ? 'guest' : 'admin')
      .eq('is_clerk', isClerk.value)
      .eq('is_super_admin', false)
      .eq('staff_disabled', false)
      .select('id')
      .single()
    if (error) throw error
    editors.value[selected.value] = editor.value
    stored.value[selected.value] = value
    saved.value = true
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}

onPageRefresh(
  async () => {
    await load()
    return !error.value
  },
  { busy: () => loading.value || busy.value, when: () => !member.value || !dirty.value },
)
</script>
<template>
  <StaffPermissionsSkeleton v-if="loading" />
  <p v-else-if="error" class="form-error" role="alert">{{ error }}</p>
  <p v-else-if="!member" class="p-4 text-muted-foreground">{{ t('staff.empty') }}</p>
  <section v-else class="rounded-xl border bg-card shadow-sm">
    <header class="flex flex-wrap items-center justify-between gap-3 border-b p-4">
      <div class="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-3">
        <label for="permission-member" class="shrink-0 text-sm font-semibold">{{ t('staff.directory') }}</label>
        <Select
          id="permission-member"
          class="w-full sm:w-72"
          :aria-label="t('staff.directory')"
          :model-value="selected"
          :options="options"
          :disabled="busy"
          @update:model-value="$event && choose($event)"
        />
      </div>
      <span class="min-w-0 break-all text-sm text-muted-foreground">{{ member.email }}</span>
    </header>
    <div class="space-y-4 p-4">
      <p class="text-sm text-muted-foreground">{{ t(guest ? 'staff.guestHint' : 'staff.roleReset') }}</p>
      <fieldset v-for="group in visibleGroups" :key="group.title">
        <legend class="mb-2 text-sm font-semibold">
          {{ t(group.title) }} · {{ group.keys.filter((k) => draft.includes(k)).length }}/{{ group.keys.length }}
        </legend>
        <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          <label
            v-for="key in group.keys"
            :key="key"
            class="flex items-center gap-3 rounded-lg border p-3 text-sm has-[:checked]:border-primary/40 has-[:checked]:bg-primary/5 has-[:disabled]:opacity-50"
          >
            <input
              type="checkbox"
              class="size-4 accent-primary"
              :checked="draft.includes(key)"
              :disabled="busy"
              @change="toggle(key)"
            />
            {{ t(labels[key]) }}
          </label>
        </div>
      </fieldset>
      <label
        v-if="member.role === 'admin'"
        class="flex items-center gap-3 rounded-lg border p-3 text-sm has-[:checked]:bg-primary/5"
      >
        <input
          type="checkbox"
          class="size-4 accent-primary"
          v-model="editor"
          @change="clearFeedback"
          :disabled="busy"
        />
        {{ t('staff.editProfile') }}
      </label>
    </div>
    <footer class="flex flex-wrap items-center justify-end gap-3 border-t p-4">
      <span class="mr-auto text-sm" role="status">
        {{
          failed
            ? t('feedback.failed')
            : saved
              ? t('feedback.saved')
              : draft.length + Number(editor) + ' / ' + (scope.length + Number(member.role === 'admin'))
        }}
      </span>
      <Button variant="outline" :disabled="busy" @click="restore">
        {{ t('staff.defaults') }}
      </Button>
      <Button :disabled="busy || !dirty || (guest && !draft.length)" @click="save">
        {{ t('staff.savePermissions') }}
      </Button>
    </footer>
  </section>
</template>
