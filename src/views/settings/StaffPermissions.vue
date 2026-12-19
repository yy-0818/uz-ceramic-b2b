<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import { grants, visitor, labels, type Grant } from '@/lib/staffPermissions'
import Button from '@/components/ui/Button.vue'
import { useStaffManagement } from '@/composables/useStaffManagement'
const { t } = useI18n()
const route = useRoute()
const { members, fetchMembers, error, loading } = useStaffManagement()
const staff = computed(() => members.value.filter((m) => m.role === 'admin' || m.role === 'guest'))
const selected = ref('')
const member = computed(() => staff.value.find((m) => m.id === selected.value))
const guest = computed(() => member.value?.role === 'guest')
const defaults = computed(() => (guest.value ? visitor : grants))
const draft = ref<Grant[]>([])
const stored = ref<Record<string, Grant[] | null>>({})
const busy = ref(false)
const saved = ref(false)
const failed = ref(false)
const dirty = computed(() =>
  grants.some((k) => draft.value.includes(k) !== (stored.value[selected.value] ?? defaults.value).includes(k)),
)
function choose(id: string) {
  selected.value = id
  draft.value = [...(stored.value[id] ?? defaults.value)]
  saved.value = failed.value = false
}
onMounted(async () => {
  await fetchMembers()
  if (error.value || !staff.value.length) return
  const result = await supabase
    .from('users')
    .select('id,staff_permissions')
    .in(
      'id',
      staff.value.map((m) => m.id),
    )
  if (result.error || result.data.length !== staff.value.length) {
    error.value = t('feedback.failed')
    return
  }
  stored.value = Object.fromEntries(
    (result.data as unknown as { id: string; staff_permissions: Grant[] | null }[]).map((row) => [
      row.id,
      row.staff_permissions,
    ]),
  )
  choose(staff.value.find((m) => m.id === route.query.user)?.id ?? staff.value[0]!.id)
})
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
function restore() {
  draft.value = [...defaults.value]
  saved.value = failed.value = false
}
async function save() {
  if (!member.value || busy.value) return
  busy.value = true
  saved.value = failed.value = false
  try {
    const value = defaults.value.every((k) => draft.value.includes(k)) ? null : draft.value
    const { error } = await supabase
      .from('users')
      .update({ staff_permissions: value } as never)
      .eq('id', selected.value)
      .eq('role', member.value.role as 'guest' | 'admin')
      .eq('is_super_admin', false)
      .eq('staff_disabled', false)
      .select('id')
      .single()
    if (error) throw error
    stored.value[selected.value] = value
    saved.value = true
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <p v-if="error" class="form-error" role="alert">{{ error }}</p>
  <p v-else-if="loading || !member" class="p-4 text-muted-foreground">
    {{ t(loading || staff.length ? 'common.loading' : 'staff.empty') }}
  </p>
  <section v-else class="rounded-xl border bg-card shadow-sm">
    <header class="flex flex-wrap items-center justify-between gap-3 border-b p-4">
      <label class="flex min-w-0 flex-wrap items-center gap-3 text-sm font-semibold">
        {{ t('staff.directory') }}
        <select
          class="min-h-10 max-w-full rounded-lg border bg-background px-3"
          :value="selected"
          :disabled="busy"
          @change="choose(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="m in staff" :key="m.id" :value="m.id">
            {{ m.full_name || m.email }} · {{ t('staff.role.' + m.role) }}
          </option>
        </select>
      </label>
      <span class="text-sm text-muted-foreground">{{ member.email }}</span>
    </header>
    <div class="space-y-4 p-4">
      <p class="text-sm text-muted-foreground">{{ t(guest ? 'staff.guestHint' : 'staff.roleReset') }}</p>
      <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        <label
          v-for="key in grants"
          :key="key"
          class="flex items-center gap-3 rounded-lg border p-3 text-sm has-[:checked]:border-primary/40 has-[:checked]:bg-primary/5 has-[:disabled]:opacity-50"
        >
          <input
            type="checkbox"
            class="size-4 accent-primary"
            :checked="draft.includes(key)"
            :disabled="busy || !defaults.includes(key)"
            @change="toggle(key)"
          />
          {{ t(labels[key]) }}
        </label>
      </div>
    </div>
    <footer class="flex flex-wrap items-center justify-end gap-3 border-t p-4">
      <span class="mr-auto text-sm" role="status">
        {{ failed ? t('feedback.failed') : saved ? t('feedback.saved') : draft.length + ' / ' + defaults.length }}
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
