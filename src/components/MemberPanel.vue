<script setup lang="ts">
import { onPageRefresh } from '@/composables/usePageRefresh'
import { ref, onMounted, onUnmounted } from 'vue'
import { memberControl } from '@/lib/members'
import { useCustomerAuth } from '@/composables/useCustomerAuth'
import { confirmAction, notify } from '@/composables/useFeedback'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
const eventKeys = new Map(
  Object.entries({
    enable: 'members.enable',
    disable: 'members.disable',
    password: 'members.password',
    reset: 'child.reset',
    permission: 'members.permission',
    save: 'members.preferences',
    submitted: 'orders.submitted',
    edit: 'dispatch.edit',
    replace_items: 'dispatch.edit',
    cancel: 'dispatch.cancel',
    approved: 'child.approved',
    approve: 'child.approved',
    rejected: 'child.rejected',
    pending: 'child.pending',
    accounted: 'orders.status.accounted',
    shipped: 'orders.status.shipped',
    cancelled: 'orders.status.cancelled',
    update: 'common.edit',
  }),
)
const props = defineProps<{ target?: string }>()
const { t, locale } = useI18n()
const auth = useCustomerAuth()
type Member = { id: string; name: string; email: string; disabled: boolean; online: boolean; seen: string }
const members = ref<Member[]>([])
const events = ref<
  {
    at: string
    label: string
    event: string
    subject: string
    actor: string | null
    details: { number?: string } | null
  }[]
>([])
const name = ref('')
const muted = ref<string[]>([])
const busy = ref(false)
const secret = ref('')
const failed = ref(false)
const open = ref(false)
const groups = ['chat', 'review', 'order_status', 'stock_receipt']
async function load() {
  try {
    if (props.target) {
      members.value = (await memberControl<Member[]>('list', props.target)) ?? []
      events.value = (await memberControl<typeof events.value>('audit', props.target)) ?? []
    } else {
      const prefs = await memberControl<{ name?: string; muted?: string[] }>('get')
      name.value = prefs?.name ?? ''
      muted.value = prefs?.muted ?? []
    }
    failed.value = false
  } catch {
    failed.value = true
  }
}
async function act(op: string, m?: Member) {
  if (busy.value) return
  busy.value = true
  secret.value = ''
  try {
    if (m && !(await confirmAction({ title: t('members.' + op), description: m.email, destructive: true }))) return
    if (m && op === 'password' && props.target)
      secret.value = m.email + ' · ' + (await auth.resetPassword(props.target, m.id))
    else await memberControl(op, props.target, m?.id, { name: name.value, muted: muted.value })
    await load()
    notify.success(t('members.done'))
  } catch (e) {
    notify.error(e instanceof Error ? e.message : t('feedback.failed'))
  } finally {
    busy.value = false
  }
}
function toggle(e: Event) {
  open.value = (e.target as HTMLDetailsElement).open
  if (!open.value) secret.value = ''
}
let timer: number
onMounted(() => {
  void load()
  if (props.target)
    timer = window.setInterval(() => {
      if (open.value && !document.hidden && !busy.value) void load()
    }, 30000)
})
onUnmounted(() => clearInterval(timer))
const pullEnabled = onPageRefresh(
  async () => {
    await load()
    return !failed.value
  },
  { section: true, when: () => !props.target && failed.value, busy: () => busy.value },
)
</script>
<template>
  <details class="mb-3 rounded-xl border bg-background p-3 text-sm" @toggle="toggle">
    <summary class="cursor-pointer font-semibold">
      {{ target ? t('members.title') + ' · ' + members.length : t('members.preferences') }}
    </summary>
    <p v-if="failed && pullEnabled" role="alert" class="mt-2 text-destructive">{{ t('feedback.failed') }}</p>
    <button v-else-if="failed" class="mt-2 text-destructive" @click="load">{{ t('feedback.failed') }} ↻</button>
    <template v-else-if="target">
      <div v-for="m in members" :key="m.id" class="mt-2 flex flex-wrap items-center gap-2 border-t pt-2">
        <div class="mr-auto min-w-0 break-all">
          <strong>{{ m.name || m.email }}</strong>
          · #{{ m.id.slice(0, 8) }}
          <div v-if="m.name !== m.email">{{ m.email }}</div>
          <small :class="m.online ? 'text-primary' : 'text-muted-foreground'">
            {{ t('members.' + (m.disabled ? 'disabled' : m.online ? 'online' : 'offline')) }} ·
            {{ m.seen ? new Date(m.seen).toLocaleString(locale) : '—' }}
          </small>
        </div>
        <Button variant="outline" :disabled="busy" @click="act(m.disabled ? 'enable' : 'disable', m)">
          {{ t('members.' + (m.disabled ? 'enable' : 'disable')) }}
        </Button>
        <Button v-if="!m.disabled" variant="outline" :disabled="busy" @click="act('password', m)">
          {{ t('members.password') }}
        </Button>
      </div>
      <button v-if="secret" class="select-text break-all rounded bg-muted p-2" @click="secret = ''">
        {{ secret }} ×
      </button>
      <details v-if="events.length" class="mt-3">
        <summary>{{ t('members.audit') }}</summary>
        <div v-for="(e, i) in events" :key="i" class="break-all border-t py-1 text-xs">
          {{ new Date(e.at).toLocaleString(locale) }} · {{ e.label || '—' }} ·
          {{ e.actor ? '#' + e.actor.slice(0, 8) : '' }} · {{ t(eventKeys.get(e.event) ?? 'members.audit') }} ·
          {{ e.details?.number || members.find((m) => m.id === e.subject)?.email || e.subject }}
        </div>
      </details>
    </template>
    <form v-else class="mt-3 flex flex-wrap items-center gap-3" @submit.prevent="act('save')">
      <label class="w-full">
        {{ t('members.name') }}
        <input v-model.trim="name" required maxlength="50" class="rounded-lg border bg-background p-2" />
      </label>
      <span>{{ t('members.mute') }}</span>
      <label v-for="g in groups" :key="g">
        <input v-model="muted" type="checkbox" :value="g" />
        {{ t('members.' + g) }}
      </label>
      <Button type="submit" :disabled="busy || !name">{{ t('members.save') }}</Button>
    </form>
  </details>
</template>
